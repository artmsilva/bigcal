/** A half-open interval [start, end) to place in a lane. */
export interface Span {
  key: string;
  start: number;
  end: number;
  /** Tie-breaker among spans with the same start and length, such as time of day. */
  order?: number;
  /** Higher wins a lane when there is not room for everything. */
  priority?: number;
}

export interface Packed {
  /** Lane per input index, or -1 when it did not fit. */
  lane: number[];
  lanes: number;
}

const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const compareSpans = (a: Span, b: Span) =>
  a.start - b.start || (b.end - b.start) - (a.end - a.start) || (a.order ?? 0) - (b.order ?? 0) || byKey(a.key, b.key);

/**
 * Greedy interval colouring. Spans that only touch share a lane. Without hints the
 * lane count equals the maximum overlap, which is the minimum possible.
 * `hints` maps a key to the lane it had in the previous row, so a span that wraps stays level.
 */
export function packLanes(spans: readonly Span[], hints?: ReadonlyMap<string, number>): Packed {
  const lane = new Array<number>(spans.length).fill(-1);
  const ends: number[] = [];
  for (const i of sorted(spans, compareSpans)) {
    const s = spans[i];
    const free = (l: number) => l >= ends.length || ends[l] <= s.start;
    let l = hints?.get(s.key) ?? -1;
    if (l < 0 || !free(l)) {
      l = 0;
      while (!free(l)) l++;
    }
    while (ends.length <= l) ends.push(-Infinity);
    ends[l] = s.end;
    lane[i] = l;
  }
  return { lane, lanes: ends.length };
}

/** Packs into at most `cap` lanes. When that is too few, higher-priority and then longer spans win. */
export function packLimited(spans: readonly Span[], cap: number, hints?: ReadonlyMap<string, number>): Packed {
  const full = packLanes(spans, hints);
  if (full.lanes <= cap) return full;
  if (hints?.size) {
    const plain = packLanes(spans);
    if (plain.lanes <= cap) return plain;
  }
  const lane = new Array<number>(spans.length).fill(-1);
  const taken: Span[][] = Array.from({ length: Math.max(0, cap) }, () => []);
  const wins = (a: Span, b: Span) =>
    (b.priority ?? 0) - (a.priority ?? 0) || (b.end - b.start) - (a.end - a.start) || compareSpans(a, b);
  for (const i of sorted(spans, wins)) {
    const s = spans[i];
    const l = taken.findIndex((row) => row.every((t) => t.end <= s.start || t.start >= s.end));
    if (l >= 0) {
      taken[l].push(s);
      lane[i] = l;
    }
  }
  return { lane, lanes: taken.length };
}

export interface Column { col: number; cols: number }

/** Side-by-side columns for timed blocks. Each cluster of overlapping blocks shares one column width. */
export function packColumns(spans: readonly Span[]): Column[] {
  const out: Column[] = spans.map(() => ({ col: 0, cols: 1 }));
  let cluster: number[] = [];
  let end = -Infinity;
  const flush = () => {
    const packed = packLanes(cluster.map((i) => spans[i]));
    cluster.forEach((i, n) => (out[i] = { col: packed.lane[n], cols: packed.lanes }));
    cluster = [];
  };
  for (const i of sorted(spans, compareSpans)) {
    if (cluster.length && spans[i].start >= end) flush();
    if (!cluster.length) end = -Infinity;
    cluster.push(i);
    end = Math.max(end, spans[i].end);
  }
  if (cluster.length) flush();
  return out;
}

const sorted = (spans: readonly Span[], cmp: (a: Span, b: Span) => number) =>
  spans.map((_, i) => i).sort((a, b) => cmp(spans[a], spans[b]));
