import { MIN_PER_DAY, monthStart, daysInMonth } from '../core/dates';
import { clamp, type Rect } from '../core/viewport';
import type { DayIndex, Frame } from '../core/types';
import type { Badge, Item, Scene } from './scene';

/** A place on the board: always a day, plus a minute or a layer where the zoom level has them. */
export interface Spot { day: DayIndex; min: number | null; layerId: string | null }

export type Hit =
  | { type: 'item'; item: Item; edge: 'start' | 'end' | null }
  | { type: 'badge'; badge: Badge }
  | { type: 'frame'; frame: Frame }
  | { type: 'spot'; spot: Spot }
  | null;

const inside = (r: Rect, x: number, y: number, pad = 0) =>
  x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;

export function hitTest(scene: Scene, x: number, y: number): Hit {
  for (const badge of scene.badges) if (inside(badge, x, y)) return { type: 'badge', badge };
  // An exact hit wins. Failing that, a near miss still counts, so edges are easy to catch.
  for (const pad of [0, 3]) for (let i = scene.items.length - 1; i >= 0; i--) {
    const item = scene.items[i];
    if (inside(item, x, y, pad)) return { type: 'item', item, edge: edgeAt(item, x, y) };
  }
  for (const t of scene.tints) if (t.tab && inside(t.tab, x, y)) return { type: 'frame', frame: t.frame };
  const spot = spotAt(scene, x, y);
  return spot && { type: 'spot', spot };
}

function edgeAt(item: Item, x: number, y: number): 'start' | 'end' | null {
  if (item.occ.frame || item.kind === 'chip' || item.occ.block.kind === 'milestone') return null;
  const hour = item.kind === 'hour';
  const length = hour ? item.h : item.w;
  const at = hour ? y - item.y : x - item.x;
  const grip = Math.min(7, length / 4);
  if (at <= grip && !item.openStart) return 'start';
  if (at >= length - grip && !item.openEnd) return 'end';
  return null;
}

export function spotAt(scene: Scene, x: number, y: number): Spot | null {
  for (const row of scene.rows) {
    if (y < row.y || y >= row.y + row.h) continue;
    const day = monthStart(row.mi) + Math.floor((x - row.x0) / row.dayW);
    if (day < monthStart(row.mi) || day >= monthStart(row.mi) + daysInMonth(row.mi)) return null;
    const lane = row.lanes.find((l) => y >= l.y && y < l.y + l.h);
    return { day, min: null, layerId: lane?.layerId ?? null };
  }
  for (const c of scene.cells) {
    if (x < c.x || x >= c.x + c.w || y < c.y || y >= c.y + c.h) continue;
    const min = c.hours && y >= c.hours.y ? clamp(((y - c.hours.y) / c.hours.h) * MIN_PER_DAY, 0, MIN_PER_DAY) : null;
    return { day: c.day, min, layerId: null };
  }
  return null;
}
