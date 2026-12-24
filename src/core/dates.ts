import { Temporal } from 'temporal-polyfill';
import type { DayIndex, When } from './types';

export const MIN_PER_DAY = 1440;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const div = (a: number, b: number) => Math.floor(a / b);
export const mod = (a: number, b: number) => ((a % b) + b) % b;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Civil date to day index. Pure integer arithmetic: no Date, no timezone. `m` is 1-12. */
export function dayFromCivil(y: number, m: number, d: number): DayIndex {
  const yy = m <= 2 ? y - 1 : y;
  const era = div(yy, 400);
  const yoe = yy - era * 400;
  const doy = div(153 * (m + (m > 2 ? -3 : 9)) + 2, 5) + d - 1;
  return era * 146097 + yoe * 365 + div(yoe, 4) - div(yoe, 100) + doy - 719468;
}

export function civilFromDay(day: DayIndex): { y: number; m: number; d: number } {
  const z = day + 719468;
  const era = div(z, 146097);
  const doe = z - era * 146097;
  const yoe = div(doe - div(doe, 1460) + div(doe, 36524) - div(doe, 146096), 365);
  const doy = doe - (365 * yoe + div(yoe, 4) - div(yoe, 100));
  const mp = div(5 * doy + 2, 153);
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d: doy - div(153 * mp + 2, 5) + 1 };
}

/** 0 = Sunday. */
export const weekday = (day: DayIndex) => mod(day + 4, 7);

/** Months counted from year 0, so January 2026 is 2026 * 12. */
export type MonthIndex = number;
export const monthIndex = (y: number, m: number): MonthIndex => y * 12 + m - 1;
export const monthOfDay = (day: DayIndex): MonthIndex => {
  const c = civilFromDay(day);
  return monthIndex(c.y, c.m);
};
export const monthStart = (mi: MonthIndex): DayIndex => dayFromCivil(div(mi, 12), mod(mi, 12) + 1, 1);
export const daysInMonth = (mi: MonthIndex) => monthStart(mi + 1) - monthStart(mi);
export const weekStartOf = (day: DayIndex, weekStart: number) => day - mod(weekday(day) - weekStart, 7);

export function isoWeek(day: DayIndex): number {
  const thursday = weekStartOf(day, 1) + 3;
  return 1 + div(thursday - dayFromCivil(civilFromDay(thursday).y, 1, 1), 7);
}

export function formatDay(day: DayIndex): string {
  const { y, m, d } = civilFromDay(day);
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** Parses "YYYY-MM-DD", rejecting dates that do not exist. */
export function parseDay(text: string): DayIndex | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const day = dayFromCivil(+m[1], +m[2], +m[3]);
  return formatDay(day) === text ? day : null;
}

export interface LocalTime { day: DayIndex; min: number }

export function parseLocal(text: string): LocalTime | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(text);
  const day = m && parseDay(m[1]);
  return m && day !== null ? { day: day as number, min: +m[2] * 60 + +m[3] } : null;
}

/** Accepts minutes outside 0-1439 and carries them into the day. */
export function formatLocal(day: DayIndex, min: number): string {
  const d = day + div(min, MIN_PER_DAY);
  const mm = mod(min, MIN_PER_DAY);
  return `${formatDay(d)}T${pad(div(mm, 60))}:${pad(mm % 60)}`;
}

/** Skipped times move forward; repeated times take the first pass. */
export function localToUtc(local: string, tz: string): number {
  return Temporal.PlainDateTime.from(local).toZonedDateTime(tz).epochMilliseconds;
}

export function utcToLocal(ms: number, tz: string): LocalTime {
  const z = Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(tz);
  return { day: dayFromCivil(z.year, z.month, z.day), min: z.hour * 60 + z.minute };
}

export function isTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const systemZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export function timed(startLocal: string, endLocal: string, tz: string): When {
  const startUtc = localToUtc(startLocal, tz);
  return { type: 'timed', startLocal, endLocal, tz, startUtc, endUtc: Math.max(startUtc, localToUtc(endLocal, tz)) };
}

export const days = (start: DayIndex, end: DayIndex): When => ({ type: 'days', start, end: Math.max(end, start + 1) });

export interface Transition { kind: 'skipped' | 'repeated'; startMin: number; endMin: number }

const transitions = new Map<string, Transition | null>();

/** The daylight saving change on a given day, as the wall-clock minutes that are skipped or repeated. */
export function transitionOn(day: DayIndex, tz: string): Transition | null {
  const key = `${tz}|${day}`;
  let hit = transitions.get(key);
  if (hit === undefined) {
    hit = findTransition(day, tz);
    if (transitions.size > 5000) transitions.clear();
    transitions.set(key, hit);
  }
  return hit;
}

function findTransition(day: DayIndex, tz: string): Transition | null {
  const a = Temporal.PlainDate.from(formatDay(day)).toZonedDateTime(tz);
  const b = Temporal.PlainDate.from(formatDay(day + 1)).toZonedDateTime(tz);
  const shift = Math.round((b.offsetNanoseconds - a.offsetNanoseconds) / 6e10);
  if (shift === 0) return null;
  // Binary search for the instant the offset changes.
  let lo = a.epochMilliseconds;
  let hi = b.epochMilliseconds;
  const offsetAt = (ms: number) => Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(tz).offsetNanoseconds;
  while (hi - lo > 60000) {
    const midpoint = lo + Math.floor((hi - lo) / 120000) * 60000;
    if (midpoint === lo) break;
    if (offsetAt(midpoint) === a.offsetNanoseconds) lo = midpoint;
    else hi = midpoint;
  }
  const after = utcToLocal(hi, tz);
  const at = (after.day - day) * MIN_PER_DAY + after.min;
  return shift > 0
    ? { kind: 'skipped', startMin: at - shift, endMin: at }
    : { kind: 'repeated', startMin: at, endMin: at - shift };
}

export function formatTime(min: number): string {
  const m = mod(min, MIN_PER_DAY);
  const h = div(m, 60);
  const suffix = h < 12 ? 'am' : 'pm';
  return `${h % 12 || 12}${m % 60 ? `:${pad(m % 60)}` : ''}${suffix}`;
}

export function describeWhen(w: When): string {
  const one = (day: DayIndex) => {
    const c = civilFromDay(day);
    return `${WEEKDAYS[weekday(day)].slice(0, 3)} ${c.d} ${MONTHS[c.m - 1].slice(0, 3)} ${c.y}`;
  };
  if (w.type === 'days') return w.end - w.start <= 1 ? one(w.start) : `${one(w.start)} to ${one(w.end - 1)}`;
  const s = parseLocal(w.startLocal)!;
  const e = parseLocal(w.endLocal)!;
  const range = s.day === e.day
    ? `${one(s.day)}, ${formatTime(s.min)} to ${formatTime(e.min)}`
    : `${one(s.day)} ${formatTime(s.min)} to ${one(e.day)} ${formatTime(e.min)}`;
  return range;
}
