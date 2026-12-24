import { daysInMonth, MIN_PER_DAY, mod, monthOfDay, monthStart, weekStartOf, weekday, type MonthIndex } from '../core/dates';
import { layoutFor, lodFor, type Lod } from '../core/lod';
import { clamp, toScreen, visibleWorld, type Camera, type Rect, type Size } from '../core/viewport';
import type { DayIndex, Frame, Layer } from '../core/types';
import { CELL_H, CELL_W, leadingBlanks, macroLimit, MONTH_HEAD, monthRect, monthsIn, STRIP_COLS, STRIP_LABEL, YEAR_HEAD, YEAR_W, yearAt, yearTop } from './geometry';
import { isBand, type Occ, type OccIndex } from './occurrences';
import { packColumns, packLanes, packLimited, type Packed, type Span } from './pack';

export type ItemKind = 'band' | 'chip' | 'hour';

export interface Item extends Rect {
  kind: ItemKind;
  occ: Occ;
  /** The block carries on past this edge, so the edge is drawn open and has no resize handle. */
  openStart: boolean;
  openEnd: boolean;
  /** The day this piece starts on, and for hour pieces its start minute. */
  day: DayIndex;
  /** How far a point's title may run past its own day before it meets something. */
  labelRight?: number;
}
export interface DayCell extends Rect { day: DayIndex; headH: number; hours: { y: number; h: number; gutter: number; labels: number | null } | null }
export interface StripRow extends Rect { mi: MonthIndex; labelW: number; dayW: number; x0: number; headH: number; lanes: { layerId: string; y: number; h: number }[] }
export interface MonthBox extends Rect { mi: MonthIndex; headH: number }
export interface Badge extends Rect { day: DayIndex; hidden: Occ[] }
export interface Tint extends Rect { frame: Frame; tab: Rect | null }
export interface Mark { x: number; y: number; r: number; layerId: string }

export interface Scene {
  size: Size;
  lod: Lod;
  /** Laid out to fill a kiosk or snapshot. */
  fixed?: boolean;
  years: { year: number; x: number; y: number; w: number; h: number }[];
  months: MonthBox[];
  rows: StripRow[];
  cells: DayCell[];
  items: Item[];
  badges: Badge[];
  tints: Tint[];
  marks: Mark[];
}

export interface Env {
  index: OccIndex;
  /** Visible layers in order. */
  layers: Layer[];
  frames: Frame[];
  weekStart: number;
  today: DayIndex;
  nowMin: number;
  /** Lane packing per row. Drop it whenever data, layers or week start change. */
  packs: Map<string, RowPack>;
}

interface RowPack { occs: Occ[]; spans: Span[]; packed: Packed }

export const emptyScene = (size: Size, lod: Lod): Scene =>
  ({ size, lod, years: [], months: [], rows: [], cells: [], items: [], badges: [], tints: [], marks: [] });

const priorityOf = (o: Occ) => (o.frame ? 2 : o.recurring ? 0 : 1);

/** Everything on screen for a camera, in screen pixels. `overscan` is in screens per side. */
export function buildScene(c: Camera, size: Size, env: Env, overscan = 0): Scene {
  const lod = lodFor(c.zoom, macroLimit(size));
  const kind = layoutFor(c.zoom, macroLimit(size));
  const scene = emptyScene(size, lod);
  const view = visibleWorld(c, size, overscan);
  const margin = { x: size.w * overscan, y: size.h * overscan };
  const onScreen = (r: Rect) =>
    r.x < size.w + margin.x && r.x + r.w > -margin.x && r.y < size.h + margin.y && r.y + r.h > -margin.y;

  for (let y = yearAt(view.y); y <= yearAt(view.y + view.h); y++) {
    const p = toScreen(c, 0, yearTop(y));
    scene.years.push({ year: y, x: p.x, y: p.y, w: YEAR_W * c.zoom, h: YEAR_HEAD * c.zoom });
  }
  for (const mi of monthsIn(kind, view)) {
    const r = monthRect(kind, mi);
    const p = toScreen(c, r.x, r.y);
    if (kind === 'strips') {
      stripRow(scene, env, mi, { ...p, w: r.w * c.zoom, h: r.h * c.zoom }, STRIP_LABEL * c.zoom);
      continue;
    }
    const headH = MONTH_HEAD * c.zoom;
    scene.months.push({ mi, ...p, w: r.w * c.zoom, h: r.h * c.zoom, headH });
    const first = monthStart(mi) - leadingBlanks(mi, env.weekStart);
    const cellH = CELL_H * c.zoom;
    const hints = new Map<string, number>();
    for (let row = 0; first + row * 7 < monthStart(mi + 1); row++) {
      const box = { x: p.x, y: p.y + headH + row * cellH, w: r.w * c.zoom, h: cellH };
      // Off-screen rows are still packed (from cache) so lanes do not change as rows scroll into view.
      gridRow(scene, env, {
        first: first + row * 7, from: monthStart(mi), to: monthStart(mi + 1), box, cellW: CELL_W * c.zoom,
        micro: lod === 'micro', hints, emit: onScreen(box),
      });
    }
  }
  return scene;
}

interface GridRow {
  first: DayIndex; from: DayIndex; to: DayIndex; box: Rect; cellW: number; micro: boolean;
  hints?: Map<string, number>; emit?: boolean;
  /** Fixed screens read from a distance: larger lines, and no more all-day space than needed. */
  fixed?: boolean;
}

export function gridRow(scene: Scene, env: Env, row: GridRow) {
  const { first, box, cellW, micro, hints } = row;
  const start = Math.max(first, row.from);
  const end = Math.min(first + 7, row.to);
  const cellH = box.h;
  const headH = micro ? 24 : clamp(cellH * 0.2, 12, 24);
  const laneH = micro ? 20 : row.fixed ? clamp(cellH * 0.19, 14, 34) : clamp(cellH * 0.15, 12, 20);
  let cap = micro
    ? clamp(Math.floor((cellH * 0.36 - headH) / laneH), 1, 5)
    : Math.max(0, Math.floor((cellH - headH - 1) / laneH));

  if (micro && row.fixed) {
    const bands = rowOccs(env, start, end).filter(isBand).map((o) => ({ key: o.key, start: Math.max(o.start, start), end: Math.min(o.end, end) }));
    cap = Math.min(cap, Math.max(1, packLanes(bands).lanes));
  }

  const key = `g${first}|${start}|${end}|${cap}|${micro ? 1 : 0}`;
  let pack = env.packs.get(key);
  if (!pack) {
    const occs: Occ[] = [];
    const spans: Span[] = [];
    for (const o of rowOccs(env, start, end)) {
      const band = isBand(o);
      if (micro && !band) continue;
      const s = band ? Math.max(o.start, start) : o.start;
      const e = band ? Math.min(o.end, end) : o.start + 1;
      if (s < start || s >= e || s >= end) continue;
      occs.push(o);
      spans.push({ key: o.key, start: s, end: e, order: band ? -1 : o.startMin, priority: priorityOf(o) });
    }
    pack = { occs, spans, packed: packLimited(spans, cap, hints) };
    env.packs.set(key, pack);
  }
  const { occs, spans, packed } = pack;
  if (hints) {
    hints.clear();
    occs.forEach((o, i) => o.end > end && packed.lane[i] >= 0 && hints.set(o.key, packed.lane[i]));
  }
  if (row.emit === false) return;

  const x = (day: DayIndex) => box.x + (day - first) * cellW;
  const hoursTop = headH + cap * laneH + 4;
  // Fixed screens label the hours once, left of the week. In the app any day may be the only one in view.
  const gutter = row.fixed ? 0 : 38;
  for (let d = start; d < end; d++) {
    scene.cells.push({
      day: d, x: x(d), y: box.y, w: cellW, h: cellH, headH,
      hours: micro ? { y: box.y + hoursTop, h: cellH - hoursTop - 2, gutter, labels: gutter || (d === start ? 0 : null) } : null,
    });
  }
  tints(scene, env, start, end, x, box.y, cellH, headH);

  const hidden = new Map<DayIndex, Occ[]>();
  occs.forEach((o, i) => {
    const s = spans[i];
    const l = packed.lane[i];
    if (l < 0) {
      for (let d = s.start; d < s.end; d++) hidden.set(d, [...(hidden.get(d) ?? []), o]);
      return;
    }
    const band = isBand(o);
    const openStart = band && o.start < s.start;
    const openEnd = band && o.end > s.end;
    const inset = cellW > 80 ? 3 : 1;
    const left = x(s.start) + (openStart ? 0 : inset);
    const right = x(s.end) - (openEnd ? 0 : inset);
    scene.items.push({
      kind: band ? 'band' : 'chip', occ: o, day: s.start, openStart, openEnd,
      x: left, y: box.y + headH + l * laneH, w: right - left, h: laneH - 2,
    });
  });
  for (const [d, list] of hidden) {
    const w = 24;
    scene.badges.push({ day: d, hidden: list, x: x(d) + cellW - w - 2, y: box.y + 1, w, h: Math.max(12, headH - 3) });
  }
  if (micro) hourItems(scene, env, start, end, x, cellW, box.y + hoursTop, cellH - hoursTop - 2, gutter);
}

function hourItems(scene: Scene, env: Env, start: DayIndex, end: DayIndex, x: (d: DayIndex) => number, cellW: number, top: number, h: number, gutter: number) {
  const perMin = h / MIN_PER_DAY;
  const minLength = 13 / perMin;
  const byDay = new Map<DayIndex, { o: Occ; s: number; e: number }[]>();
  for (const o of rowOccs(env, start, end)) {
    if (isBand(o)) continue;
    for (let d = Math.max(start, o.start); d < Math.min(end, o.end); d++) {
      const offset = (d - o.start) * MIN_PER_DAY;
      const piece = { o, s: Math.max(0, o.startMin - offset), e: Math.min(MIN_PER_DAY, o.endMin - offset) };
      byDay.set(d, [...(byDay.get(d) ?? []), piece]);
    }
  }
  for (const [d, pieces] of byDay) {
    // Short blocks are drawn tall enough to read, so they are packed at that height too.
    const spans = pieces.map((p) => {
      const s = Math.min(p.s, MIN_PER_DAY - minLength);
      return { key: p.o.key, start: s, end: Math.max(p.e, s + minLength) };
    });
    const columns = packColumns(spans);
    const left = x(d) + gutter + 2;
    const width = cellW - gutter - 6;
    pieces.forEach((p, i) => {
      const { col, cols } = columns[i];
      scene.items.push({
        kind: 'hour', occ: p.o, day: d,
        openStart: d > p.o.start, openEnd: p.o.endMin - (d - p.o.start) * MIN_PER_DAY > MIN_PER_DAY,
        x: left + (width * col) / cols, y: top + spans[i].start * perMin,
        w: width / cols - 2, h: (spans[i].end - spans[i].start) * perMin - 1,
      });
    });
  }
}

export function stripRow(scene: Scene, env: Env, mi: MonthIndex, box: Rect, labelW: number, fixed = false) {
  const first = monthStart(mi);
  const end = first + daysInMonth(mi);
  const dayW = (box.w - labelW) / STRIP_COLS;
  const x0 = box.x + labelW + leadingBlanks(mi, env.weekStart) * dayW;
  const x = (d: DayIndex) => x0 + (d - first) * dayW;
  const headH = dayW >= 13 && box.h >= 34 ? (fixed && box.h < 44 ? 11 : 13) : 0;
  const occs = rowOccs(env, first, end);
  const markH = box.h >= (fixed ? 44 : 26) ? 5 : 0;
  const avail = box.h - headH - markH - 2;

  const frameBands = occs.some((o) => o.frame);
  const groups = [...(frameBands ? [''] : []), ...env.layers.map((l) => l.id)].map((layerId) => {
    const key = `s${mi}|${layerId}`;
    let pack = env.packs.get(key);
    if (!pack) {
      const mine = occs.filter((o) => o.block.layerId === layerId && isBand(o));
      const spans = mine.map((o) => ({ key: o.key, start: Math.max(o.start, first), end: Math.min(o.end, end), priority: priorityOf(o) }));
      env.packs.set(key, (pack = { occs: mine, spans, packed: packLanes(spans) }));
    }
    return { layerId, pack, lanes: Math.max(1, pack.packed.lanes), weight: pack.occs.length ? 1 : 0.5 };
    // In the app an empty lane is somewhere to drop things. On a fixed screen it is wasted space.
  }).filter((g) => !fixed || g.pack.occs.length);

  // Show everything while lanes stay visible; only then start hiding, taking from the busiest layer.
  const minLane = box.h < 40 ? 1.5 : 4;
  let total = groups.reduce((n, g) => n + g.lanes, 0);
  while (total * minLane > avail) {
    const busiest = groups.reduce((a, b) => (b.lanes > a.lanes ? b : a));
    if (!busiest || busiest.lanes <= 1) break;
    busiest.lanes--;
    total--;
  }

  // An empty lane only has to be big enough to drop something on.
  const units = groups.reduce((n, g) => n + g.lanes * g.weight, 0);
  const row: StripRow = { mi, ...box, labelW, dayW, x0, headH, lanes: [] };
  scene.rows.push(row);
  tints(scene, env, first, end, x, box.y, box.h, headH);
  const hidden: Occ[] = [];
  let y = box.y + headH + 1;
  for (const g of groups) {
    const h = (avail * g.lanes * g.weight) / Math.max(1, units);
    const laneH = Math.min(22, h / g.lanes);
    if (g.layerId) row.lanes.push({ layerId: g.layerId, y, h });
    let packed = g.pack.packed;
    if (packed.lanes > g.lanes) {
      const key = `s${mi}|${g.layerId}|${g.lanes}`;
      let limited = env.packs.get(key);
      if (!limited) env.packs.set(key, (limited = { ...g.pack, packed: packLimited(g.pack.spans, g.lanes) }));
      packed = limited.packed;
    }
    const nextX = (lane: number, after: number) => {
      let to = end;
      packed.lane.forEach((l, j) => { if (l === lane && g.pack.spans[j].start >= after) to = Math.min(to, g.pack.spans[j].start); });
      return x(to) - 2;
    };
    g.pack.occs.forEach((o, i) => {
      const s = g.pack.spans[i];
      if (packed.lane[i] < 0) {
        hidden.push(o);
        return;
      }
      const openStart = o.start < s.start;
      const openEnd = o.end > s.end;
      const inset = dayW > 10 ? 1 : 0;
      const left = x(s.start) + (openStart ? 0 : inset);
      const right = x(s.end) - (openEnd ? 0 : inset);
      scene.items.push({
        kind: 'band', occ: o, day: s.start, openStart, openEnd,
        x: left, y: y + packed.lane[i] * laneH, w: Math.max(1.5, right - left), h: Math.max(1, laneH - (laneH > 5 ? 1.5 : 0.4)),
        ...(o.block.kind === 'milestone' || o.block.kind === 'task' ? { labelRight: nextX(packed.lane[i], s.end) } : {}),
      });
    });
    y += h;
  }
  if (hidden.length) scene.badges.push({ day: first, hidden, x: box.x + labelW - 32, y: box.y + box.h / 2 - 8, w: 28, h: 16 });

  if (markH) {
    const perDay = new Map<DayIndex, Set<string>>();
    for (const o of occs) {
      if (isBand(o) || o.start < first || o.start >= end) continue;
      perDay.set(o.start, (perDay.get(o.start) ?? new Set()).add(o.block.layerId));
    }
    const r = clamp(dayW / 12, 1, 2);
    for (const [d, ids] of perDay) {
      const list = env.layers.filter((l) => ids.has(l.id)).slice(0, 4);
      list.forEach((l, i) => scene.marks.push({ layerId: l.id, r, x: x(d) + dayW / 2 + (i - (list.length - 1) / 2) * r * 2.8, y: box.y + box.h - markH / 2 - 1 }));
    }
  }
}

function tints(scene: Scene, env: Env, start: DayIndex, end: DayIndex, x: (d: DayIndex) => number, y: number, h: number, headH: number) {
  for (const frame of env.frames) {
    if (frame.collapsed || frame.startDay >= end || frame.endDay <= start) continue;
    const s = Math.max(start, frame.startDay);
    const left = x(s);
    const w = x(Math.min(end, frame.endDay)) - left;
    const tab = s === frame.startDay && headH && w > 70 ? { x: left + 26, y, w: Math.min(w - 54, 180), h: headH } : null;
    scene.tints.push({ frame, x: left, y, w, h, tab: tab && tab.w > 24 ? tab : null });
  }
}

/** Occurrences touching [start, end), each once. */
function rowOccs(env: Env, start: DayIndex, end: DayIndex): Occ[] {
  const a = monthOfDay(start);
  const b = monthOfDay(end - 1);
  const list = env.index.inMonth(a).filter((o) => o.start < end && o.end > start);
  if (a === b) return list;
  const seen = new Set(list.map((o) => o.key));
  return list.concat(env.index.inMonth(b).filter((o) => o.start < end && o.end > start && !seen.has(o.key)));
}

export type FixedView = 'year' | 'month' | 'week';

/** Layouts that fill a fixed screen exactly, for the kiosk and snapshots. */
export function fixedScene(view: FixedView, day: DayIndex, size: Size, env: Env): Scene {
  return { ...layoutFixed(view, day, size, env), fixed: true };
}

const WEEK_HOURS = 30;

function layoutFixed(view: FixedView, day: DayIndex, size: Size, env: Env): Scene {
  const pad = Math.round(Math.min(size.w, size.h) * 0.02);
  const head = Math.round(clamp(size.h * 0.1, 40, 130));
  const w = size.w - pad * 2;
  if (view === 'year') {
    const scene = emptyScene(size, 'macro');
    const year = Math.floor(monthOfDay(day) / 12);
    const top = Math.round(clamp(size.h * 0.065, 28, 90));
    scene.years.push({ year, x: pad, y: 0, w, h: top });
    const h = (size.h - top - pad / 2) / 12;
    for (let m = 0; m < 12; m++) stripRow(scene, env, year * 12 + m, { x: pad, y: top + m * h, w, h }, clamp(w * 0.055, 40, 110), true);
    return scene;
  }
  const scene = emptyScene(size, view === 'week' ? 'micro' : 'mid');
  const mi = monthOfDay(day);
  scene.months.push({ mi, x: pad, y: 0, w, h: size.h - pad, headH: head });
  if (view === 'week') {
    const first = weekStartOf(day, env.weekStart);
    gridRow(scene, env, { first, from: first, to: first + 7, box: { x: pad + WEEK_HOURS, y: head, w: w - WEEK_HOURS, h: size.h - head - pad }, cellW: (w - WEEK_HOURS) / 7, micro: true, fixed: true });
    return scene;
  }
  const first = monthStart(mi) - leadingBlanks(mi, env.weekStart);
  const weeks = Math.ceil((monthStart(mi + 1) - first) / 7);
  const h = (size.h - head - pad) / weeks;
  const hints = new Map<string, number>();
  for (let r = 0; r < weeks; r++) {
    gridRow(scene, env, { first: first + r * 7, from: monthStart(mi), to: monthStart(mi + 1), box: { x: pad, y: head + r * h, w, h }, cellW: w / 7, micro: false, hints, fixed: true });
  }
  return scene;
}

export const isWeekend = (d: DayIndex) => mod(weekday(d) + 1, 7) < 2;
