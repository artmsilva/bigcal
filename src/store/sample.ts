import { civilFromDay, dayFromCivil, days, formatLocal, timed, weekStartOf } from '../core/dates';
import { newId, type Block, type BlockKind, type DayIndex, type Frame } from '../core/types';
import type { Change } from './db';

/** A year of plausible plans around `today`, for trying the board out. */
export function sampleChanges(today: DayIndex, tz: string): Change[] {
  const { y } = civilFromDay(today);
  const out: Change[] = [];
  const add = (layerId: string, title: string, when: Block['when'], kind: BlockKind = when.type === 'days' ? 'span' : 'event', extra: Partial<Block> = {}) => {
    const id = newId();
    out.push({ store: 'blocks', id, doc: { id, layerId, title, when, kind, updatedAt: 0, ...extra } });
  };
  const d = (m: number, day: number) => dayFromCivil(y, m, day);
  const at = (day: DayIndex, from: number, to: number) => timed(formatLocal(day, from * 60), formatLocal(day, to * 60), tz);

  add('travel', 'Ski week, Vermont', days(d(2, 14), d(2, 21)));
  add('travel', 'Lisbon and Porto', days(d(5, 7), d(5, 19)), 'span', { notes: 'Train between cities on the 13th.', links: [{ url: 'https://www.cp.pt', label: 'Train times' }] });
  add('travel', 'Lake cabin', days(d(7, 24), d(8, 9)));
  add('travel', "Nana's 80th, Chicago", days(d(10, 9), d(10, 13)));
  add('travel', 'Home for the holidays', days(d(12, 22), dayFromCivil(y + 1, 1, 2)));

  let sprint = weekStartOf(d(1, 5), 1);
  for (let n = 1; sprint < d(12, 14); n++, sprint += 14) add('work', `Sprint ${n}`, days(sprint, sprint + 12));
  for (const [m, day, name] of [[3, 20, 'Beta opens'], [6, 16, 'Launch'], [9, 22, 'Version 2'], [12, 4, 'Code freeze']] as const) add('work', name, days(d(m, day), d(m, day) + 1), 'milestone');

  add('home', 'Repaint kitchen', days(d(3, 6), d(3, 16)));
  add('home', 'Garden beds', days(d(4, 11), d(4, 27)));
  add('home', 'Roof repair', days(d(9, 1), d(9, 11)));
  add('home', 'Clean gutters', days(d(11, 7), d(11, 8)), 'task', { checklist: [{ id: 'a', text: 'Borrow ladder', done: true }, { id: 'b', text: 'Check downspouts', done: false }] });
  add('home', 'Furnace filter', days(d(1, 3), d(1, 4)), 'task', { rrule: 'FREQ=MONTHLY;INTERVAL=3' });

  add('bills', 'Rent', days(d(1, 1), d(1, 2)), 'event', { rrule: 'FREQ=MONTHLY;BYMONTHDAY=1' });
  add('bills', 'Taxes due', days(d(4, 15), d(4, 16)), 'milestone');
  add('bills', 'Car insurance', days(d(8, 20), d(8, 21)), 'milestone');

  const monday = weekStartOf(today, 1);
  add('work', 'Standup', at(monday - 70, 9.5, 9.75), 'event', { rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' });
  add('work', 'Planning', at(monday, 10, 11.5), 'event', { checklist: [{ id: 'a', text: 'Review last sprint', done: true }, { id: 'b', text: 'Agree the goal', done: false }], notes: 'Room 4' });
  add('work', 'Design review', at(monday + 1, 14, 15));
  add('work', 'One to one', at(monday + 1, 14.5, 15));
  add('home', 'Dentist', at(monday + 2, 15, 15.75));
  add('home', 'Plumber', at(monday + 3, 8, 10), 'event', { notes: 'Leave the side gate open.' });
  add('travel', 'Overnight train', at(monday + 4, 22, 30.5));

  const frame = (title: string, kind: Frame['kind'], startDay: DayIndex, endDay: DayIndex) => {
    const id = newId();
    out.push({ store: 'frames', id, doc: { id, title, kind, startDay, endDay, collapsed: false } });
  };
  frame('Portugal', 'trip', d(5, 7), d(5, 19));
  return out;
}
