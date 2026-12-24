import type { AnyDoc } from '../core/types';
import type { Cursor } from '../store/db';
import type { RemoteDoc } from '../store/store';
import type { PullResult, Role, SyncAdapter } from './adapter';
import { mergeChange, type PushChange } from './merge';

/** An in-memory server for tests, using the same merge rules as the real one. */
export class FakeAdapter implements SyncAdapter {
  readonly id = 'fake';
  docs = new Map<string, RemoteDoc & { rev: number }>();
  rev = 0;
  epoch = 'e1';
  role: Role = 'editor';
  online = true;
  pushes = 0;
  /** Takes the next push but loses the reply. */
  loseReply = false;
  /** Runs while a push is in flight. */
  duringPush: (() => void) | null = null;

  set(store: RemoteDoc['store'], id: string, doc: AnyDoc | null) {
    this.docs.set(`${store}:${id}`, { store, id, doc, rev: ++this.rev });
  }
  async pull(c: Cursor | null): Promise<PullResult> {
    this.check();
    const full = !c || c.epoch !== this.epoch || c.role !== this.role;
    const docs = [...this.docs.values()].filter((d) => (full ? d.doc : d.rev > c!.rev));
    return { epoch: this.epoch, rev: this.rev, role: this.role, full, empty: !this.docs.size, docs };
  }
  async push(changes: PushChange[]) {
    this.check();
    this.pushes++;
    let conflicts = 0;
    const docs = changes.map((c) => {
      const r = mergeChange(this.docs.get(`${c.store}:${c.id}`)?.doc ?? null, c);
      if (r.lost) conflicts++;
      if (r.changed) this.set(c.store, c.id, r.doc);
      return { store: c.store, id: c.id, doc: r.doc };
    });
    this.duringPush?.();
    if (this.loseReply) { this.loseReply = false; throw new Error('reply lost'); }
    return { docs, conflicts };
  }
  private check() { if (!this.online) throw new Error('offline'); }
}
