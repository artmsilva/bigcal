import { describe, expect, it } from 'vitest';
import { packColumns, packLanes, packLimited, type Span } from '../../src/layout/pack';

const s = (key: string, start: number, end: number, extra: Partial<Span> = {}): Span => ({ key, start, end, ...extra });

function maxOverlap(spans: Span[]) {
  return Math.max(0, ...spans.map((a) => spans.filter((b) => b.start <= a.start && b.end > a.start).length));
}
function random(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}

describe('packLanes', () => {
  it('shares a lane between spans that touch', () => {
    expect(packLanes([s('a', 0, 3), s('b', 3, 5)])).toEqual({ lane: [0, 0], lanes: 1 });
  });
  it('orders identical spans by key whatever the input order', () => {
    expect(packLanes([s('b', 0, 2), s('a', 0, 2)]).lane).toEqual([1, 0]);
    expect(packLanes([s('a', 0, 2), s('b', 0, 2)]).lane).toEqual([0, 1]);
  });
  it('puts the longest first among equal starts', () => {
    expect(packLanes([s('a', 0, 1), s('b', 0, 9)]).lane).toEqual([1, 0]);
  });
  it('keeps the previous lane when free and ignores the hint when not', () => {
    expect(packLanes([s('a', 0, 2)], new Map([['a', 2]])).lane).toEqual([2]);
    expect(packLanes([s('a', 0, 2), s('b', 0, 2)], new Map([['a', 0], ['b', 0]])).lane).toEqual([0, 1]);
  });
  it('handles nothing', () => expect(packLanes([])).toEqual({ lane: [], lanes: 0 }));
  it('never overlaps and is minimal on random input', () => {
    const r = random(7);
    for (let round = 0; round < 300; round++) {
      const spans = Array.from({ length: 1 + Math.floor(r() * 40) }, (_, i) => {
        const start = Math.floor(r() * 30);
        return s(`k${i}`, start, start + 1 + Math.floor(r() * 10));
      });
      const { lane, lanes } = packLanes(spans);
      expect(lanes).toBe(maxOverlap(spans));
      for (const p of [lane, packLimited(spans, 3).lane, packLanes(spans, new Map(spans.map((x, i) => [x.key, i % 5]))).lane]) {
        spans.forEach((a, i) => spans.forEach((b, j) => {
          if (i < j && p[i] >= 0 && p[i] === p[j]) expect(a.end <= b.start || b.end <= a.start).toBe(true);
        }));
      }
    }
  });
});

describe('packLimited', () => {
  it('hides repeats before one-offs, and short before long', () => {
    const spans = [s('gym', 0, 7, { priority: 0 }), s('dentist', 2, 3, { priority: 1 }), s('trip', 1, 6, { priority: 1 })];
    expect(packLimited(spans, 1).lane).toEqual([-1, -1, 0]);
    expect(packLimited(spans, 2).lane).toEqual([-1, 1, 0]);
    expect(packLimited(spans, 3).lane.includes(-1)).toBe(false);
  });
  it('hides everything at zero capacity', () => expect(packLimited([s('a', 0, 1)], 0).lane).toEqual([-1]));
  it('drops hints rather than hiding something that would fit', () => {
    expect(packLimited([s('a', 0, 1)], 1, new Map([['a', 3]])).lane).toEqual([0]);
  });
});

describe('packColumns', () => {
  it('shares width only within a cluster', () => {
    const c = packColumns([s('a', 0, 60), s('b', 30, 90), s('c', 90, 120)]);
    expect(c).toEqual([{ col: 0, cols: 2 }, { col: 1, cols: 2 }, { col: 0, cols: 1 }]);
  });
  it('reuses a column inside a chain', () => {
    expect(packColumns([s('a', 0, 60), s('b', 30, 120), s('c', 60, 90)]).map((x) => x.col)).toEqual([0, 1, 0]);
  });
});
