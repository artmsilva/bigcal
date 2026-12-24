import { STORES, type Block, type Frame, type Layer } from '../core/types';
import type { Change } from './db';
import type { Store } from './store';

export interface Backup { app: 'bigcal'; version: 1; savedAt: string; layers: Layer[]; frames: Frame[]; blocks: Block[] }

export const makeBackup = (s: Store): Backup => ({
  app: 'bigcal', version: 1, savedAt: new Date().toISOString(),
  layers: s.sortedLayers(), frames: [...s.frames.values()], blocks: [...s.blocks.values()],
});

export function readBackup(text: string): Backup {
  let data: any;
  try { data = JSON.parse(text); } catch { throw new Error('This file is not a calendar backup.'); }
  if (data?.app !== 'bigcal' || data.version !== 1 || !STORES.every((n) => Array.isArray(data[n]))) throw new Error('This file is not a calendar backup.');
  for (const b of data.blocks) if (!b?.id || !b.when?.type || typeof b.title !== 'string') throw new Error('This backup is damaged: one of its blocks cannot be read.');
  return data;
}

/** Adds and overwrites; blocks that are not in the backup stay. */
export const restoreChanges = (b: Backup): Change[] => STORES.flatMap((store) => b[store].map((doc) => ({ store, id: doc.id, doc })));
