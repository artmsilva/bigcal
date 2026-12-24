import { civilFromDay, dayFromCivil, days, formatLocal, mod, MONTHS, parseDay, timed, WEEKDAYS, weekday } from '../core/dates';
import type { BlockKind, DayIndex, Layer, When } from '../core/types';

export interface ParseContext { today: DayIndex; tz: string; layers: Layer[]; defaultLayer: string }
export type Parsed =
  | { type: 'goto'; day: DayIndex; scale: 'day' | 'month' | 'quarter' | 'year' }
  | { type: 'create'; title: string; when: When; layerId: string; kind: BlockKind };

const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DOW = '(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)';
const DD = '(\\d{1,2})(?:st|nd|rd|th)?';
const YR = '(?:,?\\s+(\\d{4}))?';
const TO = '\\s*(?:-|–|to|until)\\s*';
const CLOCK = '(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?';

const monthNo = (s: string) => MONTHS.findIndex((m) => m.toLowerCase().startsWith(s.slice(0, 3).toLowerCase())) + 1;
const real = (y: number, m: number, d: number) => {
  const day = dayFromCivil(y, m, d);
  return d >= 1 && civilFromDay(day).m === m ? day : null;
};

/** Without a year, dates up to two months back stay in this year; older ones mean next year. */
function dated(m: number, d: number, year: string | undefined, today: DayIndex): DayIndex | null {
  if (year) return real(+year, m, d);
  const y = civilFromDay(today).y;
  const day = real(y, m, d);
  return day !== null && day >= today - 60 ? day : real(y + 1, m, d) ?? day;
}

interface Found { start: DayIndex; end: DayIndex; scale?: 'month' | 'quarter' | 'year' }
type Rule = [RegExp, (m: RegExpExecArray, today: DayIndex) => Found | null];

const range = (a: DayIndex | null, b: DayIndex | null): Found | null => (a === null || b === null || b < a ? null : { start: a, end: b + 1 });
const one = (a: DayIndex | null) => range(a, a);
const word = (body: string) => new RegExp(`(?<![\\w#])${body}(?![\\w])`, 'i');

const DATE_RULES: Rule[] = [
  [word(`(\\d{4}-\\d{2}-\\d{2})${TO}(\\d{4}-\\d{2}-\\d{2})`), (m) => range(parseDay(m[1]), parseDay(m[2]))],
  [word('(\\d{4}-\\d{2}-\\d{2})'), (m) => one(parseDay(m[1]))],
  // 28 Mar - 3 Apr
  [word(`${DD}\\s+${MON}${YR}${TO}${DD}\\s+${MON}${YR}`), (m, t) => {
    const a = dated(monthNo(m[2]), +m[1], m[3] ?? m[6], t);
    return a === null ? null : range(a, after(a, monthNo(m[5]), +m[4]));
  }],
  // Mar 28 - Apr 3
  [word(`${MON}\\s+${DD}${TO}${MON}\\s+${DD}${YR}`), (m, t) => {
    const a = dated(monthNo(m[1]), +m[2], m[5], t);
    return a === null ? null : range(a, after(a, monthNo(m[3]), +m[4]));
  }],
  // 12-19 Mar
  [word(`${DD}${TO}${DD}\\s+${MON}${YR}`), (m, t) => {
    const a = dated(monthNo(m[3]), +m[1], m[4], t);
    return a === null ? null : range(a, real(civilFromDay(a).y, monthNo(m[3]), +m[2]));
  }],
  // Mar 12-19
  [word(`${MON}\\s+${DD}${TO}${DD}${YR}`), (m, t) => {
    const a = dated(monthNo(m[1]), +m[2], m[4], t);
    return a === null ? null : range(a, real(civilFromDay(a).y, monthNo(m[1]), +m[3]));
  }],
  [word(`${DD}\\s+${MON}${YR}`), (m, t) => one(dated(monthNo(m[2]), +m[1], m[3], t))],
  [word(`${MON}\\s+(\\d{4})`), (m) => ({ start: dayFromCivil(+m[2], monthNo(m[1]), 1), end: dayFromCivil(+m[2] + (monthNo(m[1]) === 12 ? 1 : 0), (monthNo(m[1]) % 12) + 1, 1), scale: 'month' })],
  [word(`${MON}\\s+${DD}${YR}`), (m, t) => one(dated(monthNo(m[1]), +m[2], m[3], t))],
  [word('q([1-4])(?:\\s+(\\d{4}))?'), (m, t) => {
    const y = m[2] ? +m[2] : civilFromDay(t).y;
    return { start: dayFromCivil(y, +m[1] * 3 - 2, 1), end: +m[1] === 4 ? dayFromCivil(y + 1, 1, 1) : dayFromCivil(y, +m[1] * 3 + 1, 1), scale: 'quarter' };
  }],
  [word('(?:the\\s+)?(today|tomorrow|yesterday)'), (m, t) => one(t + { today: 0, tomorrow: 1, yesterday: -1 }[m[1].toLowerCase() as 'today'])],
  [word('in\\s+(\\d{1,3})\\s+(day|week)s?'), (m, t) => one(t + +m[1] * (m[2].toLowerCase() === 'week' ? 7 : 1))],
  [word(`${DOW}${TO}${DOW}`), (m, t) => {
    const a = nextDow(m[1], t);
    return range(a, a + mod(dow(m[2]) - weekday(a), 7));
  }],
  [word(`(next\\s+)?${DOW}`), (m, t) => one(nextDow(m[2], t) + (m[1] && nextDow(m[2], t) - t < 7 - mod(weekday(t) - 1, 7) ? 7 : 0))],
];
/** Bare months and years only count when nothing else is typed: "May" is also a name. */
const ALONE: Rule[] = [
  [new RegExp(`^${MON}$`, 'i'), (m, t) => {
    const d = dated(monthNo(m[1]), 28, undefined, t)!;
    const c = civilFromDay(d);
    return { start: dayFromCivil(c.y, c.m, 1), end: d + 1, scale: 'month' };
  }],
  [/^(\d{4})$/, (m) => ({ start: dayFromCivil(+m[1], 1, 1), end: dayFromCivil(+m[1] + 1, 1, 1), scale: 'year' })],
];

const dow = (s: string) => WEEKDAYS.findIndex((d) => d.toLowerCase().startsWith(s.slice(0, 3).toLowerCase()));
const nextDow = (s: string, today: DayIndex) => today + mod(dow(s) - weekday(today), 7);
/** The first given month and day at or after `a`. */
const after = (a: DayIndex, m: number, d: number) => {
  const y = civilFromDay(a).y;
  const same = real(y, m, d);
  return same !== null && same >= a ? same : real(y + 1, m, d);
};

function clock(h: string, min: string | undefined, half: string | undefined): number | null {
  let hh = +h;
  if (half) {
    if (hh < 1 || hh > 12) return null;
    hh = (hh % 12) + (half.toLowerCase() === 'pm' ? 12 : 0);
  }
  return hh > 24 || +(min ?? 0) > 59 ? null : hh * 60 + +(min ?? 0);
}

/** Pulls dates, times, length and #layer out of a line; what is left is the title. */
export function parseQuick(input: string, ctx: ParseContext): Parsed | null {
  let text = input.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const take = (re: RegExp) => {
    const m = re.exec(text);
    if (m) text = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    return m;
  };

  let found: Found | null = null;
  for (const [re, fn] of ALONE) {
    const m = re.exec(text);
    if (m) return { type: 'goto', day: fn(m, ctx.today)!.start, scale: fn(m, ctx.today)!.scale! };
  }

  let layerId = ctx.defaultLayer;
  const tag = /#([\w/-]+)/.exec(text);
  if (tag) {
    const key = tag[1].toLowerCase();
    const layer = ctx.layers.find((l) => l.id.toLowerCase() === key || l.name.toLowerCase().split(/[^\w]+/).some((w) => w.startsWith(key)));
    if (layer) { layerId = layer.id; take(/#[\w/-]+/); }
  }

  for (const [re, fn] of DATE_RULES) {
    const m = re.exec(text);
    const hit = m && fn(m, ctx.today);
    if (hit) { found = hit; take(re); break; }
  }

  let from: number | null = null;
  let to: number | null = null;
  const span = new RegExp(`(?<![\\w:])(?:at\\s+|from\\s+)?${CLOCK}${TO}${CLOCK}(?![\\w:])`, 'i').exec(text);
  if (span && (span[2] || span[3] || span[5] || span[6])) {
    to = clock(span[4], span[5], span[6]);
    // "3-4:30pm" means both are pm, unless that would run backwards, as in "11-1pm".
    from = clock(span[1], span[2], span[3] ?? span[6]);
    if (from !== null && to !== null && !span[3] && from >= to) from = clock(span[1], span[2], span[6] ? 'am' : undefined);
    if (from !== null && to !== null) text = text.replace(span[0], ' ').replace(/\s+/g, ' ').trim();
  }
  if (from === null || to === null) {
    from = to = null;
    const m = take(/(?<![\w:])(?:at\s+)?(?:(\d{1,2})(?::(\d{2}))?\s*(am|pm)|(\d{1,2}):(\d{2})|(noon|midday))(?![\w:])/i);
    if (m) from = m[6] ? 720 : m[3] ? clock(m[1], m[2], m[3]) : clock(m[4], m[5], undefined);
  }
  let length: number | null = null;
  const l = take(/(?<!\w)(?:for\s+)?(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\s*(\d{1,2})?m?|(\d+)\s*m(?:in(?:ute)?s?)?)(?!\w)/i);
  if (l) length = l[3] ? +l[3] : Math.round(+l[1] * 60) + +(l[2] ?? 0);
  const nDays = take(/(?<!\w)for\s+(\d{1,3})\s+(day|night|week)s?(?!\w)/i);

  let kind: BlockKind | null = null;
  if (take(/^(?:todo|task)[:\s]\s*/i)) kind = 'task';
  else if (take(/^milestone[:\s]\s*/i)) kind = 'milestone';

  const title = text.replace(/^(?:on|at|from)\b\s*|\s*\b(?:on|at|from)$/gi, '').trim();
  if (!title) {
    if (!found || from !== null || tag) return null;
    return { type: 'goto', day: found.start, scale: found.scale ?? 'day' };
  }
  if (!found && from === null) return null;
  const start = found?.start ?? ctx.today;
  let end = found?.end ?? start + 1;
  if (nDays) end = start + +nDays[1] * (nDays[2].toLowerCase() === 'week' ? 7 : 1) + (nDays[2].toLowerCase() === 'night' ? 1 : 0);
  let when: When;
  if (from !== null) {
    let finish = to ?? from + (length ?? 60);
    if (finish <= from) finish += 1440;
    when = timed(formatLocal(start, from), formatLocal(end - 1, finish), ctx.tz);
  } else when = days(start, kind === 'milestone' ? start + 1 : end);
  return { type: 'create', title, when, layerId, kind: kind ?? (when.type === 'timed' ? 'event' : 'span') };
}
