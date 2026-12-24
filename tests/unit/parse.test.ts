import { describe, expect, it } from 'vitest';
import { parseQuick } from '../../src/command/parse';
import { formatDay, parseDay } from '../../src/core/dates';
import { DEFAULT_LAYERS } from '../../src/core/types';

const ctx = { today: parseDay('2026-12-24')!, tz: 'America/New_York', layers: DEFAULT_LAYERS, defaultLayer: 'home' }; // a Thursday
const show = (s: string) => {
  const p = parseQuick(s, ctx);
  if (!p) return null;
  if (p.type === 'goto') return `go ${p.scale} ${formatDay(p.day)}`;
  const w = p.when;
  return `${p.kind} ${p.layerId} "${p.title}" ${w.type === 'days' ? `${formatDay(w.start)}..${formatDay(w.end - 1)}` : `${w.startLocal}..${w.endLocal}`}`;
};

describe('quick entry', () => {
  it.each([
    ['Lisbon trip 12-19 Mar #travel', 'span travel "Lisbon trip" 2027-03-12..2027-03-19'],
    ['Lisbon trip Mar 12-19 2028 #travel', 'span travel "Lisbon trip" 2028-03-12..2028-03-19'],
    ['Ski Dec 28 - Jan 3', 'span home "Ski" 2026-12-28..2027-01-03'],
    ['Ski 28 Dec to 3 Jan', 'span home "Ski" 2026-12-28..2027-01-03'],
    ['Dentist Tue 3pm 45m', 'event home "Dentist" 2026-12-29T15:00..2026-12-29T15:45'],
    ['Standup tomorrow 9:30-10am #work', 'event work "Standup" 2026-12-25T09:30..2026-12-25T10:00'],
    ['Lunch Friday 11-1pm', 'event home "Lunch" 2026-12-25T11:00..2026-12-25T13:00'],
    ['Review 14:00 1h30', 'event home "Review" 2026-12-24T14:00..2026-12-24T15:30'],
    ['Party 31 Dec 9pm-1am', 'event home "Party" 2026-12-31T21:00..2027-01-01T01:00'],
    ['Cabin 5 Feb for 3 nights', 'span home "Cabin" 2027-02-05..2027-02-08'],
    ['milestone: Launch 2027-04-01 #sprints', 'milestone work "Launch" 2027-04-01..2027-04-01'],
    ['todo: Gutters Sat', 'task home "Gutters" 2026-12-26..2026-12-26'],
    ['Leave 1 Dec', 'span home "Leave" 2026-12-01..2026-12-01'],
    ['Call May tomorrow', 'span home "Call May" 2026-12-25..2026-12-25'],
    ['Buy 3 lamps tomorrow', 'span home "Buy 3 lamps" 2026-12-25..2026-12-25'],
  ])('%s', (text, want) => expect(show(text)).toBe(want));

  it.each([
    ['14 March', 'go day 2027-03-14'], ['2027-07-04', 'go day 2027-07-04'], ['March 2028', 'go month 2028-03-01'],
    ['2029', 'go year 2029-01-01'], ['Q3 2027', 'go quarter 2027-07-01'], ['today', 'go day 2026-12-24'], ['feb', 'go month 2027-02-01'],
    ['in 2 weeks', 'go day 2027-01-07'],
  ])('jumps: %s', (text, want) => expect(show(text)).toBe(want));

  it.each(['', 'hello there', '31 Feb', '#travel'])('leaves %j alone', (text) => expect(show(text)).toBeNull());
});
