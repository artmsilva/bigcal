import { describe, expect, it } from 'vitest';
import { formatDay, monthIndex, parseDay } from '../../src/core/dates';
import { cameraAt, toWorld, zoomAt, type Camera } from '../../src/core/viewport';
import { anchorAt, anchorPoint, dayRect, monthRect, switchLayout } from '../../src/layout/geometry';
import { hitTest } from '../../src/layout/hit';
import { expandYear, OccIndex } from '../../src/layout/occurrences';
import { buildScene, fixedScene } from '../../src/layout/scene';
import type { Frame } from '../../src/core/types';
import { at, env, span } from './helpers';

const d = (s: string) => parseDay(s)!;
const size = { w: 1440, h: 900 };
/** A camera centred on a day. */
const look = (kind: 'grid' | 'strips', day: string, zoom: number): Camera => {
  const r = dayRect(kind, d(day), 1);
  return cameraAt(r.x + r.w / 2, r.y + r.h / 2, 720, 450, zoom);
};

describe('geometry', () => {
  it('finds every day at its own cell centre in both layouts', () => {
    for (const kind of ['grid', 'strips'] as const) for (const ws of [0, 1, 6]) {
      for (let day = d('2027-12-01'); day < d('2029-01-31'); day++) {
        const p = anchorPoint(kind, { day, fx: 0.5, fy: 0.5 }, ws);
        expect(anchorAt(kind, p.x, p.y, ws).day).toBe(day);
      }
    }
  });
  it('keeps the same date under every point of the screen when crossing 0.25', () => {
    const c = look('grid', '2027-03-14', 0.25);
    for (let x = 0; x <= 1440; x += 45) for (let y = 0; y <= 900; y += 45) {
      const strips = switchLayout(c, 'grid', 'strips', x, y, 1);
      const before = toWorld(c, x, y);
      const after = toWorld(strips, x, y);
      const day = anchorAt('grid', before.x, before.y, 1).day;
      expect(anchorAt('strips', after.x, after.y, 1).day).toBe(day);
      const back = toWorld(switchLayout(strips, 'strips', 'grid', x, y, 1), x, y);
      expect(anchorAt('grid', back.x, back.y, 1).day).toBe(day);
    }
  });
  it('returns to exactly the same camera when the cursor is on a day', () => {
    const c = look('grid', '2027-03-14', 0.25);
    const back = switchLayout(switchLayout(c, 'grid', 'strips', 725, 460, 1), 'strips', 'grid', 725, 460, 1);
    expect(back.panX).toBeCloseTo(c.panX, 6);
    expect(back.panY).toBeCloseTo(c.panY, 6);
  });
  it('keeps the point under the cursor when zooming', () => {
    const c = look('grid', '2027-06-10', 0.5);
    const a = toWorld(c, 200, 700);
    const b = toWorld(zoomAt(c, 200, 700, 3), 200, 700);
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.y).toBeCloseTo(a.y, 6);
  });
});

describe('scene', () => {
  const pieces = (z: number, day: string, blocks: any[], opt = {}) =>
    buildScene(look(z < 0.25 ? 'strips' : 'grid', day, z), size, env(blocks, opt)).items;

  it('splits a span at week ends and at the month end', () => {
    const got = pieces(0.4, '2027-05-31', [span(d('2027-05-27'), d('2027-06-03'))]).map((i) => [formatDay(i.day), i.openStart, i.openEnd]);
    expect(got).toEqual([['2027-05-27', false, true], ['2027-05-31', true, true], ['2027-06-01', true, false]]);
  });
  it('splits strips at the year end only by month', () => {
    const got = pieces(0.1, '2027-12-31', [span(d('2027-12-20'), d('2028-01-05'))]).map((i) => formatDay(i.day));
    expect(got).toEqual(['2027-12-20', '2028-01-01']);
  });
  it('draws a span that starts long before the visible range', () => {
    const items = pieces(0.9, '2027-08-11', [span(d('2020-01-01'), d('2030-01-01'))]);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.openStart && i.openEnd)).toBe(true);
  });
  it('covers the leap day', () => {
    const [i] = pieces(0.4, '2028-02-29', [span(d('2028-02-29'), d('2028-03-01'))]);
    expect(formatDay(i.day)).toBe('2028-02-29');
  });
  it('keeps a wrapped span on the same lane', () => {
    const a = span(d('2027-05-03'), d('2027-05-08'), { id: 'a' });
    const b = span(d('2027-05-04'), d('2027-05-19'), { id: 'b' });
    const c = look('grid', '2027-05-10', 0.7);
    const items = buildScene(c, size, env([a, b])).items.filter((i) => i.occ.block.id === 'b');
    const top = (i: (typeof items)[0]) => i.y - (dayRect('grid', i.day, 1).y * c.zoom + c.panY);
    expect(items).toHaveLength(3);
    expect(top(items[1])).toBeCloseTo(top(items[0]), 6);
  });
  it('counts what does not fit on each day it covers', () => {
    const many = Array.from({ length: 12 }, () => span(d('2027-05-11'), d('2027-05-13')));
    const e = env([...many, span(d('2027-05-11'), d('2027-05-13'), { rrule: 'FREQ=YEARLY' })]);
    const scene = buildScene(look('grid', '2027-05-11', 0.5), size, e);
    const shown = scene.items.length;
    expect(scene.badges.map((b) => [formatDay(b.day), b.hidden.length])).toEqual([['2027-05-11', 13 - shown], ['2027-05-12', 13 - shown]]);
    expect(scene.items.some((i) => i.occ.recurring)).toBe(false);
  });
  it('frees lanes when a layer is hidden', () => {
    const a = span(d('2027-05-11'), d('2027-05-13'), { layerId: 'travel', id: 'a' });
    const b = span(d('2027-05-11'), d('2027-05-13'), { layerId: 'work', id: 'b' });
    const [withBoth] = pieces(0.5, '2027-05-11', [a, b]).filter((i) => i.occ.block.id === 'b');
    const [alone] = pieces(0.5, '2027-05-11', [a, b], { hide: ['travel'] });
    expect(alone.y).toBeLessThan(withBoth.y);
  });
  it('folds a collapsed frame into one band and leaves overlapping blocks out', () => {
    const f: Frame = { id: 'f', title: 'Trip', kind: 'trip', startDay: d('2027-05-10'), endDay: d('2027-05-15'), collapsed: true };
    const blocks = [span(d('2027-05-10'), d('2027-05-12')), at('2027-05-14T09:00', '2027-05-14T10:00'), span(d('2027-05-14'), d('2027-05-16'), { id: 'sticks-out' })];
    const items = pieces(0.5, '2027-05-11', blocks, { frames: [f] });
    expect(items.find((i) => i.occ.frame)?.occ.frame?.count).toBe(2);
    expect(items.filter((i) => !i.occ.frame).every((i) => i.occ.block.id === 'sticks-out')).toBe(true);
  });
  it('shows timed blocks as marks in strips, chips in months and columns in hours', () => {
    const b = [at('2027-05-11T09:00', '2027-05-11T10:00')];
    const macro = buildScene(look('strips', '2027-05-11', 0.2), size, env(b));
    expect(macro.items).toHaveLength(0);
    expect(macro.marks).toHaveLength(1);
    expect(pieces(0.5, '2027-05-11', b)[0].kind).toBe('chip');
    expect(pieces(2, '2027-05-11', b)[0].kind).toBe('hour');
  });
  it('splits a block that crosses midnight, and not one that ends at midnight', () => {
    expect(pieces(2, '2027-05-11', [at('2027-05-11T22:00', '2027-05-12T02:00')]).map((i) => [i.openStart, i.openEnd])).toEqual([[false, true], [true, false]]);
    expect(pieces(2, '2027-05-11', [at('2027-05-11T22:00', '2027-05-12T00:00')])).toHaveLength(1);
  });
  it('keeps hour columns the same height on daylight saving days', () => {
    const cells = buildScene(look('grid', '2026-03-08', 1.2), size, env([])).cells;
    expect(new Set(cells.map((c) => c.hours!.h.toFixed(6))).size).toBe(1);
  });
  it('shows a block in the display timezone', () => {
    const b = at('2027-05-11T23:00', '2027-05-11T23:30', 'America/New_York');
    const [i] = pieces(2, '2027-05-12', [b], { tz: 'Asia/Kathmandu' });
    expect([formatDay(i.day), i.occ.startMin]).toEqual(['2027-05-12', 8 * 60 + 45]);
  });
  it('gives strips a lane per layer and shows every band when crowded', () => {
    const many = Array.from({ length: 10 }, () => span(d('2027-05-11'), d('2027-05-20')));
    const scene = buildScene(look('strips', '2027-05-11', 0.24), size, env(many));
    expect(scene.rows[0].lanes.map((l) => l.layerId)).toEqual(['travel', 'work', 'home', 'bills']);
    expect(scene.items.length).toBe(10);
  });
  it('fills a fixed screen for each kiosk view', () => {
    for (const view of ['year', 'month', 'week'] as const) {
      const s = fixedScene(view, d('2027-05-11'), { w: 800, h: 480 }, env([]));
      const boxes = view === 'year' ? s.rows : s.cells;
      expect(Math.max(...boxes.map((b) => b.y + b.h))).toBeLessThanOrEqual(480);
      expect(Math.max(...boxes.map((b) => b.y + b.h))).toBeGreaterThan(455);
    }
  });
});

describe('hit testing', () => {
  it('finds edges, bodies and empty time', () => {
    const c = look('grid', '2027-05-11', 0.6);
    const scene = buildScene(c, size, env([span(d('2027-05-11'), d('2027-05-13'))]));
    const i = scene.items[0];
    expect(hitTest(scene, i.x + 2, i.y + 4)).toMatchObject({ type: 'item', edge: 'start' });
    expect(hitTest(scene, i.x + i.w - 2, i.y + 4)).toMatchObject({ type: 'item', edge: 'end' });
    expect(hitTest(scene, i.x + i.w / 2, i.y + 4)).toMatchObject({ type: 'item', edge: null });
    const micro = buildScene(look('grid', '2027-05-11', 3), size, env([]));
    const cell = micro.cells.find((x) => x.day === d('2027-05-11'))!;
    const hit = hitTest(micro, cell.x + 200, cell.hours!.y + cell.hours!.h / 2);
    expect(hit).toMatchObject({ type: 'spot', spot: { day: d('2027-05-11') } });
    expect((hit as any).spot.min).toBeCloseTo(720, 3);
  });
  it('knows the swimlane under the pointer', () => {
    const scene = buildScene(look('strips', '2027-05-11', 0.2), size, env([]));
    const row = scene.rows.find((r) => r.mi === monthIndex(2027, 5))!;
    const lane = row.lanes[2];
    expect(hitTest(scene, row.x0 + row.dayW * 10.5, lane.y + lane.h / 2)).toMatchObject({ spot: { day: d('2027-05-11'), layerId: 'home' } });
  });
});

describe('repeating blocks', () => {
  it('keeps the local time across daylight saving and honours exclusions', () => {
    const b = at('2027-03-01T09:00', '2027-03-01T10:00', 'America/New_York', { rrule: 'FREQ=WEEKLY;COUNT=5', exdates: ['2027-03-08T09:00'] });
    const occs = expandYear(b, 2027, 'America/New_York');
    expect(occs.map((o) => formatDay(o.start))).toEqual(['2027-03-01', '2027-03-15', '2027-03-22', '2027-03-29']);
    expect(occs.every((o) => o.startMin === 540)).toBe(true);
  });
  it('carries an all-day repeat over New Year once per month', () => {
    const b = span(d('2025-12-30'), d('2026-01-03'), { rrule: 'FREQ=YEARLY' });
    const index = new OccIndex([b], [], 'UTC', () => true);
    expect(index.inMonth(monthIndex(2028, 1)).map((o) => formatDay(o.start))).toEqual(['2027-12-30']);
    expect(index.inMonth(monthIndex(2025, 1))).toHaveLength(0);
  });
  it('still shows a block whose rule cannot be read', () => {
    expect(expandYear(span(d('2027-01-05'), d('2027-01-06'), { rrule: 'FREQ=NEVER' }), 2027, 'UTC')).toHaveLength(1);
  });
});

it('month blocks and strips cover the same year footprint', () => {
  const grid = monthRect('grid', monthIndex(2027, 12));
  const strip = monthRect('strips', monthIndex(2027, 12));
  expect(strip.x + strip.w).toBe(grid.x + grid.w);
  expect(strip.y + strip.h - (grid.y + grid.h)).toBeLessThanOrEqual(60);
});
