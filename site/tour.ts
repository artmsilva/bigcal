import '../src/fonts';
import { civilFromDay, dayFromCivil, formatLocal, monthOfDay, timed, weekStartOf } from '../src/core/dates';
import { layoutFor } from '../src/core/lod';
import type { Block } from '../src/core/types';
import { cameraAt, clamp, type Camera } from '../src/core/viewport';
import { Board } from '../src/interact/board';
import { CELL_W, dayRect, fitRect, macroLimit, monthRect, yearRect } from '../src/layout/geometry';
import { THEMES } from '../src/render/theme';
import { sampleChanges } from '../src/store/sample';
import { Store } from '../src/store/store';
import type { AppState } from '../src/ui/app-state';
import { CalViewport } from '../src/ui/cal-viewport';

/** The front page's board: the real calendar, with the page's scrolling in place of the mouse wheel. */
const stage = document.querySelector<HTMLElement>('.stage')!;
const steps = [...document.querySelectorAll<HTMLElement>('.step')];
const header = document.querySelector<HTMLElement>('header')!;
const dark = matchMedia('(prefers-color-scheme: dark)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 860px)');

const store = await Store.open(null);
const board = new Board(store, undefined);
// Always a Wednesday in May, so the year has as much ahead of it as behind.
const day = weekStartOf(dayFromCivil(civilFromDay(board.now.day).y, 5, 13), 1) + 2;
board.now = { day, min: 10 * 60 + 40 };
// The dentist gives way to a train, so the closest view has a card with something written on it.
const plans = sampleChanges(day, board.tz).filter((c) => !(c.doc && 'title' in c.doc && c.doc.title === 'Dentist'));
const train: Block = {
  id: 'train', layerId: 'travel', kind: 'event', title: 'Train to Porto', updatedAt: 0, notes: 'Coach 5, seats 41 and 42',
  when: timed(formatLocal(day, 12 * 60), formatLocal(day, 17 * 60), board.tz),
  checklist: [{ id: 'a', text: 'Print the tickets', done: true }, { id: 'b', text: 'Buy lunch', done: false }],
};
await store.applyRemote([...plans, { store: 'blocks', id: train.id, doc: train }]);

const viewport = new CalViewport();
viewport.app = { board, store } as unknown as AppState;
viewport.theme = THEMES[dark.matches ? 'dark' : 'light'];
dark.addEventListener('change', () => { viewport.theme = THEMES[dark.matches ? 'dark' : 'light']; });

interface Spot { x: number; y: number }
const middle = (r: { x: number; y: number; w: number; h: number }): Spot => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Zooms from one view towards another so that everything heads straight for the target. */
function between(a: Spot, za: number, b: Spot, zb: number, z: number): Camera {
  const k = Math.abs(zb - za) < 1e-6 ? 1 : (1 / za - 1 / z) / (1 / za - 1 / zb);
  return cameraAt(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, board.size.w / 2, board.size.h / 2, z);
}

/** 0 is the year, 1 the month, 2 the hours. */
function cameraFor(t: number): Camera {
  const { size } = board;
  const limit = macroLimit(size);
  const pad = Math.min(28, size.w * 0.03);
  const mi = monthOfDay(day);
  const year = yearRect(Math.floor(mi / 12));
  const month = monthRect('grid', mi);
  const zYear = fitRect(year, size, pad, limit * 0.96).zoom;
  const zMonth = Math.max(limit, fitRect(month, size, pad, 0.95).zoom);
  const zHours = clamp(size.w / (CELL_W + 14), 3, 4);
  const strip = middle(dayRect('strips', day, 1));
  const cell = middle(dayRect('grid', day, 1));
  // Around noon, and from the day's left edge where the whole day is wider than the screen.
  const box = dayRect('grid', day, 1);
  const noon = { x: box.x + Math.min(box.w / 2, (size.w / 2 - 8) / zHours), y: box.y + box.h * 0.62 };
  if (t >= 1) return between(middle(month), zMonth, noon, zHours, zMonth * (zHours / zMonth) ** (t - 1));
  const z = zYear * (zMonth / zYear) ** t;
  // The layouts swap with today in the middle of both.
  return z < limit ? between(middle(year), zYear, strip, limit, z) : between(cell, limit, middle(month), zMonth, z);
}

/** The scroll positions at which each step has the board to itself. */
function stops(): number[] {
  const top = header.offsetHeight;
  const from = narrow.matches ? top + stage.offsetHeight : top;
  const line = (from + innerHeight) / 2;
  return steps.map((s, i) => {
    const r = s.getBoundingClientRect();
    return scrollY + (narrow.matches && i === 0 ? r.bottom - top : r.top + r.height / 2 - line);
  });
}

function progress(): number {
  const [a, b, c] = stops();
  const t = scrollY < b ? clamp((scrollY - a) / (b - a), 0, 1) : 1 + clamp((scrollY - b) / (c - b), 0, 1);
  if (calm.matches) return Math.round(t);
  const i = Math.floor(t), f = t - i;
  // Lingers at each step.
  return i + f * f * (3 - 2 * f);
}

let last = '';
let waiting = 0;
function follow() {
  waiting = 0;
  if (board.size.w <= 1) return;
  const t = progress();
  const key = `${t}|${board.size.w}|${board.size.h}`;
  if (key === last) return;
  last = key;
  const c = cameraFor(t);
  if (layoutFor(c.zoom, macroLimit(board.size)) !== board.layout) board.dispatchEvent(new Event('before-layout'));
  board.setCamera(c);
}
const soon = () => { waiting ||= requestAnimationFrame(follow); };

// The opening view is set before anything is drawn, or a phone would show the month for a moment.
board.resize({ w: stage.clientWidth, h: stage.clientHeight });
follow();
stage.append(viewport);
await viewport.updateComplete;
new ResizeObserver(soon).observe(stage);
addEventListener('scroll', soon, { passive: true });
addEventListener('resize', soon);
calm.addEventListener('change', soon);
Object.assign(globalThis, { bigcalTour: board });
