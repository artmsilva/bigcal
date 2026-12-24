import { STORES, type AnyDoc } from '../core/types';
import type { Cursor, FileRow } from '../store/db';
import { docKey } from '../store/db';
import type { RemoteDoc, Store } from '../store/store';
import type { Role, SyncAdapter } from './adapter';
import { diffChange, type PushChange } from './merge';

export type SyncStatus = 'connecting' | 'synced' | 'syncing' | 'offline';

export interface SyncStorage {
  cursor(id: string): Promise<Cursor | null>;
  saveCursor(id: string, c: Cursor): Promise<unknown>;
  unsentFiles(): Promise<FileRow[]>;
  saveFile(f: FileRow): Promise<unknown>;
}

const MAX_DELAY = 60000;
const BATCH = 200;

/** Keeps a store and one adapter in step. Events: "status", and "conflict" (CustomEvent<number>). */
export class SyncEngine extends EventTarget {
  status: SyncStatus = 'connecting';
  role: Role | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopListening: (() => void) | undefined;
  private onDirty = () => this.schedule(150);

  constructor(private store: Store, readonly adapter: SyncAdapter, private db: SyncStorage) { super(); }

  start() {
    this.store.addEventListener('dirty', this.onDirty);
    this.stopListening = this.adapter.subscribe?.(() => void this.sync());
    void this.sync();
  }

  stop() {
    this.store.removeEventListener('dirty', this.onDirty);
    this.stopListening?.();
    clearTimeout(this.timer);
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), ms);
  }

  /** Runs one full exchange. A call during a run queues exactly one more. */
  sync(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    clearTimeout(this.timer);
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again) { this.again = false; void this.sync(); }
    });
    return this.running;
  }

  private async run() {
    this.set(this.role ? 'syncing' : 'connecting');
    try {
      await this.pull();
      if (this.role === 'editor') await this.push();
      this.failures = 0;
      this.set('synced');
    } catch {
      this.set('offline');
      this.schedule(Math.min(MAX_DELAY, 1000 * 2 ** this.failures++));
    }
  }

  private async pull() {
    const cursor = await this.db.cursor(this.adapter.id);
    const r = await this.adapter.pull(cursor);
    this.role = r.role;
    // A new server takes its first data from here. One that lost its data must not wipe the devices that still have it.
    if (r.empty && r.role === 'editor') await this.store.markAllUnsent();
    const docs: RemoteDoc[] = [...r.docs];
    if (r.full && !r.empty) {
      const present = new Set(r.docs.map((d) => docKey(d.store, d.id)));
      for (const store of STORES) for (const id of this.store.map(store).keys()) {
        const key = docKey(store, id);
        if (!present.has(key) && !this.store.outbox.has(key)) docs.push({ store, id, doc: null });
      }
    }
    if (docs.length) await this.store.applyRemote(docs);
    await this.db.saveCursor(this.adapter.id, { epoch: r.epoch, rev: r.rev, role: r.role });
  }

  private async push() {
    for (const f of this.adapter.putFile ? await this.db.unsentFiles() : []) {
      await this.adapter.putFile!(f.id, f.blob);
      await this.db.saveFile({ ...f, uploaded: true });
    }
    while (this.store.outbox.size) {
      const rows = [...this.store.outbox.values()].sort((a, b) => a.seq - b.seq).slice(0, BATCH);
      const sent = new Map(rows.map((r) => [r.key, r.seq]));
      const changes: PushChange[] = [];
      const settled: RemoteDoc[] = [];
      const sending: { key: string; doc: AnyDoc | null }[] = [];
      for (const r of rows) {
        const local = this.store.map(r.store).get(r.id) ?? null;
        const base = this.store.bases.get(r.key) ?? null;
        const change = diffChange(r.store, r.id, local, base, r.tried);
        if (change) { changes.push(change); sending.push({ key: r.key, doc: local }); }
        else settled.push({ store: r.store, id: r.id, doc: base });
      }
      await this.store.markTried(sending);
      const result = changes.length ? await this.adapter.push(changes) : { docs: [], conflicts: 0 };
      await this.store.applyRemote([...settled, ...result.docs], sent);
      if (result.conflicts) this.dispatchEvent(new CustomEvent('conflict', { detail: result.conflicts }));
    }
  }

  private set(status: SyncStatus) {
    this.status = status;
    this.dispatchEvent(new Event('status'));
  }
}
