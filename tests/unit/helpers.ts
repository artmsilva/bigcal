import { timed } from '../../src/core/dates';
import { DEFAULT_LAYERS, type Block, type Frame } from '../../src/core/types';
import { OccIndex } from '../../src/layout/occurrences';
import type { Env } from '../../src/layout/scene';

let n = 0;
export const span = (start: number, end: number, extra: Partial<Block> = {}): Block =>
  ({ id: `b${n++}`, kind: 'span', layerId: 'work', title: 'x', when: { type: 'days', start, end }, updatedAt: 0, ...extra });
export const at = (s: string, e: string, tz = 'America/New_York', extra: Partial<Block> = {}): Block =>
  ({ id: `b${n++}`, kind: 'event', layerId: 'work', title: 'x', when: timed(s, e, tz), updatedAt: 0, ...extra });

export function env(blocks: Block[], o: { tz?: string; frames?: Frame[]; hide?: string[]; weekStart?: number } = {}): Env {
  const visible = (id: string) => !o.hide?.includes(id);
  return {
    index: new OccIndex(blocks, o.frames ?? [], o.tz ?? 'America/New_York', visible),
    layers: DEFAULT_LAYERS.filter((l) => visible(l.id)),
    frames: o.frames ?? [], weekStart: o.weekStart ?? 1, today: 0, nowMin: 0, packs: new Map(),
  };
}
