import { describe, expect, it } from 'vitest';
import { createWhen, moveBlock, resizeBlock, shiftRule, snapMinute } from '../../src/interact/drag';
import { occFrom } from '../../src/layout/occurrences';
import { at, span } from './helpers';

const NY = 'America/New_York';
const when = (e: any) => { if (e.refused) return e.refused; const w = e.block.when; return w.type === 'days' ? [w.start, w.end] : [w.startLocal, w.endLocal]; };

describe('moving', () => {
  it('moves by days and changes layer', () => {
    const r = moveBlock(span(10, 13), -4, 0, 'travel') as any;
    expect(when(r)).toEqual([6, 9]);
    expect(r.block.layerId).toBe('travel');
  });
  it('keeps the wall time when moved across a clock change', () => {
    expect(when(moveBlock(at('2026-03-07T09:00', '2026-03-07T10:00'), 1, 0))).toEqual(['2026-03-08T09:00', '2026-03-08T10:00']);
  });
  it('takes weekday rules along and refuses fixed dates', () => {
    expect(shiftRule('FREQ=WEEKLY;BYDAY=MO,SA', 2)).toBe('FREQ=WEEKLY;BYDAY=WE,MO');
    expect(shiftRule('FREQ=WEEKLY', 2)).toBe('FREQ=WEEKLY');
    expect(shiftRule('FREQ=MONTHLY;BYDAY=2TU', 1)).toBeNull();
    expect(when(moveBlock(span(1, 2, { rrule: 'FREQ=MONTHLY;BYMONTHDAY=1' }), 1, 0))).toContain('cannot be dragged');
    const r = moveBlock(at('2026-05-04T09:00', '2026-05-04T10:00', NY, { rrule: 'FREQ=WEEKLY;BYDAY=MO', exdates: ['2026-05-11T09:00'] }), 1, 30) as any;
    expect([r.block.rrule, r.block.exdates]).toEqual(['FREQ=WEEKLY;BYDAY=TU', ['2026-05-12T09:30']]);
  });
});

describe('resizing', () => {
  it('stops at one day and at 15 minutes', () => {
    const b = span(10, 13);
    const o = occFrom(b, NY);
    const to = (edge: 'start' | 'end', day: number) => when(resizeBlock(b, o, edge, { day, min: null, layerId: null }));
    expect(to('end', 20)).toEqual([10, 21]);
    expect(to('end', 2)).toEqual([10, 11]);
    expect(to('start', 30)).toEqual([12, 13]);
    const t = at('2026-05-04T09:00', '2026-05-04T10:00');
    const occ = occFrom(t, NY);
    expect(when(resizeBlock(t, occ, 'end', { day: occ.start, min: 60, layerId: null }))).toEqual(['2026-05-04T09:00', '2026-05-04T09:15']);
    expect(when(resizeBlock(t, occ, 'end', { day: occ.start + 1, min: 60, layerId: null }))).toEqual(['2026-05-04T09:00', '2026-05-05T01:00']);
  });
  it('resizes a later occurrence by changing the series length', () => {
    const b = span(10, 12, { rrule: 'FREQ=WEEKLY' });
    const later = { ...occFrom(b, NY), start: 17, end: 19 };
    expect(when(resizeBlock(b, later, 'end', { day: 20, min: null, layerId: null }))).toEqual([10, 14]);
  });
});

it('creates in either direction', () => {
  const s = (day: number, min: number | null) => ({ day, min, layerId: null });
  expect(createWhen(s(9, null), s(5, null), NY)).toMatchObject({ start: 5, end: 10 });
  expect(createWhen(s(0, 600), s(0, 540), NY)).toMatchObject({ startLocal: '1970-01-01T09:00', endLocal: '1970-01-01T10:00' });
  expect(createWhen(s(0, 600), s(1, 540), NY)).toMatchObject({ type: 'days', start: 0, end: 2 });
});

it('snaps to quarter hours and to nearby edges', () => {
  expect(snapMinute(548, [], 10)).toEqual({ min: 555, edge: false });
  expect(snapMinute(548, [550], 10)).toEqual({ min: 550, edge: true });
  expect(snapMinute(1439, [], 5).min).toBe(1440);
});
