import { RRuleTemporal } from 'rrule-temporal';
import { Temporal } from 'temporal-polyfill';
import { civilFromDay, dayFromCivil, formatDay, formatLocal, localToUtc, MIN_PER_DAY, monthOfDay, monthStart, parseLocal, utcToLocal, type MonthIndex } from '../core/dates';
import type { Block, DayIndex, Frame } from '../core/types';

/** One appearance of a block on the board, in the display timezone's wall clock. */
export interface Occ {
  key: string;
  block: Block;
  /** Set when this stands in for the contents of a collapsed frame. */
  frame?: { frame: Frame; count: number };
  start: DayIndex;
  /** Exclusive. */
  end: DayIndex;
  timed: boolean;
  /** Minutes from midnight of `start`; endMin may pass 1440. */
  startMin: number;
  endMin: number;
  recurring: boolean;
}

/** Shown as a band across days, rather than at a time of day. */
export const isBand = (o: Occ) => !o.timed || o.endMin - o.startMin >= MIN_PER_DAY;

export function occFrom(block: Block, tz: string, shiftTo?: { local: string; day: DayIndex }): Occ {
  const w = block.when;
  const suffix = shiftTo ? `@${shiftTo.local}` : '';
  if (w.type === 'days') {
    const start = shiftTo ? shiftTo.day : w.start;
    return { key: block.id + suffix, block, start, end: start + Math.max(1, w.end - w.start), timed: false, startMin: 0, endMin: 0, recurring: !!block.rrule };
  }
  let s = parseLocal(w.startLocal)!;
  let e = parseLocal(w.endLocal)!;
  if (shiftTo) {
    const at = parseLocal(shiftTo.local)!;
    const length = (e.day - s.day) * MIN_PER_DAY + e.min - s.min;
    s = at;
    e = parseLocal(formatLocal(at.day, at.min + length))!;
  }
  if (w.tz !== tz) {
    s = utcToLocal(shiftTo ? localToUtc(formatLocal(s.day, s.min), w.tz) : w.startUtc, tz);
    e = utcToLocal(shiftTo ? localToUtc(formatLocal(e.day, e.min), w.tz) : w.endUtc, tz);
  }
  const endMin = Math.max(s.min, (e.day - s.day) * MIN_PER_DAY + e.min);
  // A block ending exactly at midnight does not occupy the next day.
  const end = s.day + Math.max(1, Math.ceil(endMin / MIN_PER_DAY));
  return { key: block.id + suffix, block, start: s.day, end, timed: true, startMin: s.min, endMin, recurring: !!block.rrule };
}

/** Occurrences starting within `year`. */
export function expandYear(block: Block, year: number, tz: string): Occ[] {
  const w = block.when;
  const zone = w.type === 'timed' ? w.tz : 'UTC';
  const startLocal = w.type === 'timed' ? w.startLocal : `${formatDay(w.start)}T00:00`;
  const from = dayFromCivil(year, 1, 1);
  const to = dayFromCivil(year + 1, 1, 1);
  if (monthStart(monthOfDay(parseLocal(startLocal)!.day)) >= to) return [];
  try {
    const rule = new RRuleTemporal({ rruleString: block.rrule!.replace(/^RRULE:/i, ''), dtstart: Temporal.PlainDateTime.from(startLocal).toZonedDateTime(zone) as any });
    const bound = (d: DayIndex) => new Date(localToUtc(`${formatDay(d)}T00:00`, zone));
    const skip = new Set(block.exdates);
    const out: Occ[] = [];
    for (const z of rule.between(bound(from), bound(to), true) as any[]) {
      const day = dayFromCivil(z.year, z.month, z.day);
      if (day < from || day >= to) continue;
      const local = formatLocal(day, z.hour * 60 + z.minute);
      if (skip.has(local) || skip.has(formatDay(day))) continue;
      out.push(occFrom(block, tz, { local, day }));
    }
    return out;
  } catch {
    // An unreadable rule still shows the first occurrence.
    return civilFromDay(parseLocal(startLocal)!.day).y === year ? [occFrom(block, tz)] : [];
  }
}

/** Finds the occurrences touching a month. Rebuilt when data changes; repeats are expanded a year at a time. */
export class OccIndex {
  private months = new Map<MonthIndex, Occ[]>();
  private repeating: Block[] = [];
  private repeatYears = new Map<number, Map<MonthIndex, Occ[]>>();
  private merged = new Map<MonthIndex, Occ[]>();
  private frames: Frame[];

  constructor(blocks: Iterable<Block>, frames: Iterable<Frame>, readonly tz: string, visible: (layerId: string) => boolean, private cache: WeakMap<Block, OccCache> = new WeakMap()) {
    this.frames = [...frames].filter((f) => f.collapsed);
    for (const b of blocks) {
      if (!visible(b.layerId)) continue;
      if (b.rrule) this.repeating.push(b);
      else bucket(this.months, this.cached(b).single ??= occFrom(b, tz));
    }
  }

  private cached(b: Block): OccCache {
    let c = this.cache.get(b);
    if (!c || c.tz !== this.tz) this.cache.set(b, (c = { tz: this.tz, years: new Map() }));
    return c;
  }

  private yearMap(year: number): Map<MonthIndex, Occ[]> {
    let map = this.repeatYears.get(year);
    if (!map) {
      map = new Map();
      for (const b of this.repeating) {
        const c = this.cached(b);
        let occs = c.years.get(year);
        if (!occs) c.years.set(year, (occs = expandYear(b, year, this.tz)));
        for (const o of occs) bucket(map, o);
      }
      this.repeatYears.set(year, map);
    }
    return map;
  }

  inMonth(mi: MonthIndex): Occ[] {
    let list = this.merged.get(mi);
    if (!list) {
      list = [...(this.months.get(mi) ?? [])];
      if (this.repeating.length) {
        const year = Math.floor(mi / 12);
        // The previous year can spill over New Year.
        for (const y of [year - 1, year]) list.push(...(this.yearMap(y).get(mi) ?? []));
      }
      list = this.fold(list, mi);
      this.merged.set(mi, list);
    }
    return list;
  }

  /** Replaces what lies wholly inside a collapsed frame with one summary band. */
  private fold(list: Occ[], mi: MonthIndex): Occ[] {
    const from = monthStart(mi);
    const to = monthStart(mi + 1);
    for (const f of this.frames) {
      if (f.startDay >= to || f.endDay <= from) continue;
      list = list.filter((o) => !insideFrame(o, f));
      list.push({
        key: `frame:${f.id}`, frame: { frame: f, count: this.countIn(f) }, start: f.startDay, end: f.endDay,
        timed: false, startMin: 0, endMin: 0, recurring: false,
        block: { id: `frame:${f.id}`, kind: 'span', layerId: '', title: f.title, when: { type: 'days', start: f.startDay, end: f.endDay }, updatedAt: 0 },
      });
    }
    return list;
  }

  private countIn(f: Frame): number {
    const keys = new Set<string>();
    for (let mi = monthOfDay(f.startDay); mi <= monthOfDay(f.endDay - 1); mi++) {
      const year = Math.floor(mi / 12);
      const all = [...(this.months.get(mi) ?? []), ...(this.repeating.length ? this.yearMap(year).get(mi) ?? [] : [])];
      for (const o of all) if (insideFrame(o, f)) keys.add(o.key);
    }
    return keys.size;
  }
}

const insideFrame = (o: Occ, f: Frame) => !o.frame && o.start >= f.startDay && o.end <= f.endDay;

interface OccCache { tz: string; single?: Occ; years: Map<number, Occ[]> }

function bucket(map: Map<MonthIndex, Occ[]>, o: Occ) {
  for (let mi = monthOfDay(o.start); mi <= monthOfDay(o.end - 1); mi++) {
    const list = map.get(mi);
    if (list) list.push(o);
    else map.set(mi, [o]);
  }
}
