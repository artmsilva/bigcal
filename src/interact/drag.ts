import { days, formatLocal, MIN_PER_DAY, mod, parseLocal, timed } from '../core/dates';
import type { Block, DayIndex, When } from '../core/types';
import type { Spot } from '../layout/hit';
import type { Occ } from '../layout/occurrences';

export const STEP = 15;

/** Rounds to 15 minutes, unless a neighbouring edge is close enough to pull harder. */
export function snapMinute(min: number, edges: readonly number[], reach: number): { min: number; edge: boolean } {
  let best = Math.round(min / STEP) * STEP;
  let edge = false;
  let distance = reach;
  for (const e of edges) {
    if (Math.abs(e - min) <= distance) { best = e; distance = Math.abs(e - min); edge = true; }
  }
  return { min: Math.min(MIN_PER_DAY, Math.max(0, best)), edge };
}

const shiftLocal = (local: string, minutes: number) => {
  const p = parseLocal(local)!;
  return formatLocal(p.day, p.min + minutes);
};

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Moves a rule's weekdays along with its start. Null when the rule is tied to fixed dates and cannot follow. */
export function shiftRule(rule: string, byDays: number): string | null {
  if (!byDays) return rule;
  if (/BYMONTHDAY|BYYEARDAY|BYWEEKNO|BYSETPOS|BYMONTH=/i.test(rule)) return null;
  const m = /BYDAY=([^;]+)/i.exec(rule);
  if (!m) return rule;
  const list = m[1].toUpperCase().split(',');
  if (!list.every((d) => DAYS.includes(d))) return null;
  // Every weekday stays every weekday: moving Monday's standup to Tuesday means nothing for the set.
  const moved = list.map((d) => DAYS[mod(DAYS.indexOf(d) + byDays, 7)]);
  return rule.replace(m[0], `BYDAY=${moved.join(',')}`);
}

export type Edit = { block: Block } | { refused: string };

const REFUSED = 'This repeats on set dates, so it cannot be dragged to another day. Open it to change how it repeats.';

/** Moves the block (the whole series, if it repeats) by days and minutes of wall-clock time. */
export function moveBlock(block: Block, byDays: number, byMinutes: number, layerId?: string | null): Edit {
  const w = block.when;
  const total = byDays * MIN_PER_DAY + byMinutes;
  const when: When = w.type === 'days'
    ? days(w.start + byDays, w.end + byDays)
    : timed(shiftLocal(w.startLocal, total), shiftLocal(w.endLocal, total), w.tz);
  const next: Block = { ...block, when, layerId: layerId ?? block.layerId };
  if (block.rrule) {
    const before = w.type === 'days' ? w.start : parseLocal(w.startLocal)!.day;
    const after = when.type === 'days' ? when.start : parseLocal(when.startLocal)!.day;
    const rule = shiftRule(block.rrule, after - before);
    if (rule === null) return { refused: REFUSED };
    next.rrule = rule;
    if (block.exdates) next.exdates = block.exdates.map((x) => (x.includes('T') ? shiftLocal(x, w.type === 'days' ? byDays * MIN_PER_DAY : total) : formatLocal(parseLocal(`${x}T00:00`)!.day + (after - before), 0).slice(0, 10)));
  }
  return { block: next };
}

/** Drags one end of a block to a spot. The other end stays, and a block never gets shorter than a day or 15 minutes. */
export function resizeBlock(block: Block, occ: Occ, edge: 'start' | 'end', spot: Spot): Edit {
  const w = block.when;
  if (w.type === 'days') {
    const start = edge === 'start' ? Math.min(spot.day, occ.end - 1) - occ.start : 0;
    const end = edge === 'end' ? Math.max(spot.day + 1, occ.start + 1) - occ.end : 0;
    const next = { ...block, when: days(w.start + start, w.end + end) };
    if (block.rrule && start) {
      const rule = shiftRule(block.rrule, start);
      if (rule === null) return { refused: REFUSED };
      next.rrule = rule;
    }
    return { block: next };
  }
  const offset = (spot.day - occ.start) * MIN_PER_DAY;
  // Without a time under the pointer (a long timed band in month view), only the day changes.
  const at = spot.min === null ? offset + mod(edge === 'start' ? occ.startMin : occ.endMin, MIN_PER_DAY) : offset + spot.min;
  if (edge === 'start') {
    const by = Math.min(at, occ.endMin - STEP) - occ.startMin;
    return { block: { ...block, when: timed(shiftLocal(w.startLocal, by), w.endLocal, w.tz) } };
  }
  const by = Math.max(at, occ.startMin + STEP) - occ.endMin;
  return { block: { ...block, when: timed(w.startLocal, shiftLocal(w.endLocal, by), w.tz) } };
}

/** The dates covered by dragging across empty board, in either direction. */
export function createWhen(a: Spot, b: Spot, tz: string): When {
  if (a.min !== null && b.min !== null && a.day === b.day) {
    const [from, to] = a.min <= b.min ? [a.min, b.min] : [b.min, a.min];
    return timed(formatLocal(a.day, from), formatLocal(a.day, Math.max(to, from + STEP)), tz);
  }
  return days(Math.min(a.day, b.day), Math.max(a.day, b.day) + 1);
}

/** Start and end minutes of the other blocks on a day, for snapping. */
export function edgesOn(day: DayIndex, occs: Iterable<Occ>, except: string): number[] {
  const out = new Set<number>();
  for (const o of occs) {
    if (!o.timed || o.block.id === except) continue;
    for (const m of [o.startMin, o.endMin]) {
      const at = m - (day - o.start) * MIN_PER_DAY;
      if (at >= 0 && at <= MIN_PER_DAY) out.add(at);
    }
  }
  return [...out];
}
