import '../../src/fonts';
import { LAYER_COLORS, type PaletteName } from '../../src/design/tokens';
import { setTheme } from '../../src/design/theme';
import { display, label, magnet, plate, swipe, vline } from '../../src/render/draw';
import { paintFor, THEMES } from '../../src/render/theme';
import type { Block, Layer } from '../../src/core/types';

const dark = matchMedia('(prefers-color-scheme: dark)');
const canvas = document.querySelector<HTMLCanvasElement>('#planned')!;
const choices = [...document.querySelectorAll<HTMLButtonElement>('[data-set]')];
let chosen: PaletteName | null = null;

const layers = new Map<string, Layer>(Object.entries(LAYER_COLORS).map(([id, color], order) => [id, { id, name: id, color, order, private: false, locked: false }]));
// Layer, title, first day, days, carries on from before, carries on after.
const PLANS: [string, string, number, number, boolean, boolean][] = [['travel', 'Lisbon and Porto', 1, 4, false, false], ['work', 'Sprint 10', 0, 7, true, true], ['home', 'Roof repair', 3, 4, false, true], ['bills', 'Rent', 0, 1, false, false]];

function draw() {
  const theme = THEMES[chosen ?? (dark.matches ? 'dark' : 'light')];
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const day = w / 7;
  ctx.fillStyle = theme.sheet;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = theme.weekend;
  ctx.fillRect(day * 5, 0, day * 2, h);
  for (let i = 1; i < 7; i++) vline(ctx, day * i, 0, h, theme.rule);
  swipe(ctx, { x: day * 2 + 4, y: 6, w: 24, h: 24 }, theme);
  for (let i = 0; i < 7; i++) label(ctx, String(11 + i), day * i + 8, 19, { font: display(19), color: i === 2 ? theme.markerInk : theme.ink, base: 'middle' });
  PLANS.forEach(([id, title, from, days, before, after], i) => {
    const paint = paintFor({ layerId: id } as Block, layers, theme);
    const r = { x: day * from + (before ? 0 : 4), y: 42 + i * 35, w: day * days - (before ? 0 : 4) - (after ? 0 : 4), h: 27 };
    magnet(ctx, r, paint, before, after);
    const font = display(16);
    plate(ctx, paint, title, font, r.x + 8, r.y, r.h);
    label(ctx, title, r.x + 8, r.y + r.h / 2 + 1, { font, color: paint.text, base: 'middle', width: r.w - 12 });
  });
}

function choose(name: PaletteName | null) {
  chosen = name;
  setTheme(name);
  for (const b of choices) b.setAttribute('aria-pressed', String((b.dataset.set || null) === name));
  draw();
}
for (const b of choices) b.addEventListener('click', () => choose((b.dataset.set || null) as PaletteName | null));
dark.addEventListener('change', draw);
new ResizeObserver(draw).observe(canvas);
for (const weight of [600, 700]) document.fonts.load(`${weight} 16px "Barlow Condensed"`).then(draw, () => {});
choose(null);
