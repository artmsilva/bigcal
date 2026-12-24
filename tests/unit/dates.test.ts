import { describe, expect, it } from 'vitest';
import { civilFromDay, dayFromCivil, formatLocal, isoWeek, localToUtc, parseDay, timed, transitionOn, utcToLocal, weekday } from '../../src/core/dates';

const d = (s: string) => parseDay(s)!;

describe('day indices', () => {
  it('matches the epoch and round-trips 400 years', () => {
    expect(dayFromCivil(1970, 1, 1)).toBe(0);
    for (let i = dayFromCivil(1800, 1, 1); i < dayFromCivil(2200, 1, 1); i += 7) {
      const c = civilFromDay(i);
      expect(dayFromCivil(c.y, c.m, c.d)).toBe(i);
      expect(new Date(i * 86400000).getUTCDay()).toBe(weekday(i));
    }
  });
  it('knows leap days and rejects impossible dates', () => {
    expect(d('2028-03-01') - d('2028-02-28')).toBe(2);
    expect(d('2100-03-01') - d('2100-02-28')).toBe(1);
    expect(parseDay('2027-02-29')).toBeNull();
    expect(parseDay('2027-13-01')).toBeNull();
  });
  it('numbers ISO weeks across New Year', () => {
    expect(isoWeek(d('2027-01-03'))).toBe(53);
    expect(isoWeek(d('2027-01-04'))).toBe(1);
  });
  it('is unaffected by daylight saving', () => {
    expect(d('2026-03-09') - d('2026-03-08')).toBe(1);
    expect(d('2026-11-02') - d('2026-11-01')).toBe(1);
  });
});

describe('timezones', () => {
  it('finds skipped and repeated hours', () => {
    expect(transitionOn(d('2026-03-08'), 'America/New_York')).toEqual({ kind: 'skipped', startMin: 120, endMin: 180 });
    expect(transitionOn(d('2026-11-01'), 'America/New_York')).toEqual({ kind: 'repeated', startMin: 60, endMin: 120 });
    expect(transitionOn(d('2026-07-01'), 'America/New_York')).toBeNull();
  });
  it('handles the 30-minute change on Lord Howe Island', () => {
    expect(transitionOn(d('2026-04-05'), 'Australia/Lord_Howe')).toEqual({ kind: 'repeated', startMin: 90, endMin: 120 });
    expect(transitionOn(d('2026-10-04'), 'Australia/Lord_Howe')).toEqual({ kind: 'skipped', startMin: 120, endMin: 150 });
  });
  it('converts 45-minute offsets', () => {
    const ms = localToUtc('2026-06-01T12:00', 'Asia/Kathmandu');
    expect(new Date(ms).toISOString()).toBe('2026-06-01T06:15:00.000Z');
    expect(utcToLocal(ms, 'Asia/Kathmandu')).toEqual({ day: d('2026-06-01'), min: 720 });
  });
  it('moves a skipped local time forward', () => {
    expect(utcToLocal(localToUtc('2026-03-08T02:30', 'America/New_York'), 'America/New_York').min).toBe(210);
  });
  it('keeps the wall clock across a change', () => {
    const w = timed('2026-03-07T20:00', '2026-03-08T08:00', 'America/New_York');
    if (w.type !== 'timed') throw new Error();
    expect((w.endUtc - w.startUtc) / 3600000).toBe(11);
  });
  it('carries minutes past midnight', () => {
    expect(formatLocal(d('2026-12-31'), 1500)).toBe('2027-01-01T01:00');
    expect(formatLocal(d('2026-01-01'), -30)).toBe('2025-12-31T23:30');
  });
});
