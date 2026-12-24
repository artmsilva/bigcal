import { describe, expect, it } from 'vitest';
import { formatDay, parseDay } from '../../src/core/dates';
import { DEFAULT_LAYERS } from '../../src/core/types';
import { exportIcs, importIcs } from '../../src/sync/ics';
import { at, span } from './helpers';

const layers = new Map(DEFAULT_LAYERS.map((l) => [l.id, l]));
const opts = { layerId: 'home', layers: DEFAULT_LAYERS, tz: 'America/New_York', existing: [] };
const ics = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:x\r\n${body.trim().split('\n').map((l) => l.trim()).join('\r\n')}\r\nEND:VCALENDAR\r\n`;

describe('.ics', () => {
  it('round-trips what the format can hold', () => {
    const blocks = [
      span(parseDay('2027-03-12')!, parseDay('2027-03-20')!, { title: 'Lisbon, trip; 2', layerId: 'travel', notes: 'Line one\nLine two', links: [{ url: 'https://example.com/a' }] }),
      at('2027-03-28T00:30', '2027-03-28T04:00', 'Europe/Lisbon', { title: 'Late train', rrule: 'FREQ=WEEKLY;BYDAY=SU', exdates: ['2027-04-04T00:30'] }),
      at('2027-05-01T12:00', '2027-05-01T13:00', 'UTC'),
      span(20000, 20001, { kind: 'milestone' }), span(20000, 20001, { kind: 'task' }),
    ];
    const back = importIcs(exportIcs(blocks, layers), opts).blocks;
    const core = (b: any) => ({ kind: b.kind, title: b.title, layerId: b.layerId, when: b.when, notes: b.notes, links: b.links, rrule: b.rrule, exdates: b.exdates });
    expect(back.map((b) => core(b))).toEqual(blocks.map((b) => core(b)));
  });
  it('reads durations, floating and foreign zones, and cancellations', () => {
    const r = importIcs(ics(`BEGIN:VEVENT
      UID:1
      SUMMARY:Floating
      DTSTART:20270510T090000
      DURATION:PT90M
      END:VEVENT
      BEGIN:VEVENT
      UID:2
      SUMMARY:Outlook
      DTSTART;TZID=Pacific Standard Time:20270510T090000
      DTEND;TZID=Pacific Standard Time:20270510T100000
      END:VEVENT
      BEGIN:VEVENT
      UID:3
      SUMMARY:Odd
      DTSTART;TZID=Middle Earth:20270510T090000
      END:VEVENT
      BEGIN:VEVENT
      UID:4
      STATUS:CANCELLED
      DTSTART:20270510T090000
      END:VEVENT`), opts);
    expect(r.blocks.map((b) => b.when.type === 'timed' && [b.when.endLocal, b.when.tz])).toEqual([
      ['2027-05-10T10:30', 'America/New_York'], ['2027-05-10T10:00', 'America/Los_Angeles'], ['2027-05-10T09:00', 'America/New_York']]);
    expect(r).toMatchObject({ skipped: 1, unknownZones: ['Middle Earth'] });
  });
  it('turns a moved occurrence into its own block and skips the original', () => {
    const r = importIcs(ics(`BEGIN:VEVENT
      UID:s
      SUMMARY:Series
      DTSTART;VALUE=DATE:20270503
      RRULE:FREQ=WEEKLY
      END:VEVENT
      BEGIN:VEVENT
      UID:s
      RECURRENCE-ID;VALUE=DATE:20270510
      SUMMARY:Moved
      DTSTART;VALUE=DATE:20270512
      END:VEVENT`), opts);
    expect(r.blocks.map((b) => [b.title, b.exdates, b.when.type === 'days' && formatDay(b.when.start)])).toEqual([
      ['Series', ['2027-05-10'], '2027-05-03'], ['Moved', undefined, '2027-05-12']]);
  });
  it('updates on a second import instead of duplicating', () => {
    const body = (t: string) => ics(`BEGIN:VEVENT\nUID:9\nSUMMARY:${t}\nDTSTART;VALUE=DATE:20270503\nEND:VEVENT`);
    const first = importIcs(body('A'), opts).blocks;
    const second = importIcs(body('B'), { ...opts, existing: first }).blocks;
    expect(second[0]).toMatchObject({ id: first[0].id, title: 'B' });
  });
  it('explains a bad file', () => expect(() => importIcs('hello', opts)).toThrow('not a calendar'));
});
