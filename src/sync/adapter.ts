import type { Cursor } from '../store/db';
import type { RemoteDoc } from '../store/store';
import type { PushChange } from './merge';

export type Role = 'viewer' | 'editor';

export interface PullResult {
  epoch: string;
  rev: number;
  role: Role;
  /** The docs are everything there is, rather than changes since the cursor. */
  full: boolean;
  /** The other side has never held any blocks. */
  empty: boolean;
  docs: RemoteDoc[];
}

/** One place to sync with. The home server is the first; CalDAV or Google Calendar would be others. */
export interface SyncAdapter {
  readonly id: string;
  pull(cursor: Cursor | null): Promise<PullResult>;
  push(changes: PushChange[]): Promise<{ docs: RemoteDoc[]; conflicts: number }>;
  putFile?(id: string, blob: Blob): Promise<void>;
  getFile?(id: string): Promise<Blob>;
  /** Calls back when something may have changed. Returns a function that stops it. */
  subscribe?(onChange: () => void): () => void;
}
