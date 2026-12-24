import { deepEqual, DEFAULT_LAYERS, STORES, type AnyDoc, type Block, type Docs, type Frame, type Layer, type StoreName } from '../core/types';
import { docKey, type Change, type OutboxRow, type Persistence, type WriteBatch } from './db';

interface Patch { store: StoreName; id: string; before: AnyDoc | null; after: AnyDoc | null }
interface Entry { label: string; patches: Patch[] }
export interface RemoteDoc { store: StoreName; id: string; doc: AnyDoc | null }

const HISTORY_LIMIT = 200;
export const MAX_TRIED = 8;

/**
 * In-memory truth for the UI, written through to durable storage.
 * Events: "change" after any edit, "error" (CustomEvent<string>) when a save failed and was undone,
 * "dirty" when there is something new to sync.
 */
export class Store extends EventTarget {
  readonly blocks = new Map<string, Block>();
  readonly layers = new Map<string, Layer>();
  readonly frames = new Map<string, Frame>();
  readonly outbox = new Map<string, OutboxRow>();
  readonly bases = new Map<string, AnyDoc>();
  /** Increases with every change; used to invalidate layout caches. */
  version = 0;
  private undos: Entry[] = [];
  private redos: Entry[] = [];
  private seq = 0;
  private saving: Promise<void> = Promise.resolve();

  constructor(private db: Persistence | null) { super(); }

  static async open(db: Persistence | null): Promise<Store> {
    const store = new Store(db);
    await store.reload();
    return store;
  }

  /** Re-reads storage, for start-up and when another tab has written. */
  async reload() {
    const data = await this.db?.load();
    for (const name of STORES) {
      this.map(name).clear();
      for (const doc of data?.[name] ?? []) this.map(name).set(doc.id, doc);
    }
    this.outbox.clear();
    this.bases.clear();
    for (const row of data?.outbox ?? []) this.outbox.set(row.key, row);
    for (const row of data?.bases ?? []) this.bases.set(row.key, row.doc);
    this.seq = Math.max(this.seq, 0, ...[...this.outbox.values()].map((r) => r.seq));
    if (!this.layers.size) for (const l of DEFAULT_LAYERS) this.layers.set(l.id, l);
    this.changed();
  }

  map<S extends StoreName>(name: S): Map<string, Docs[S]> { return this[name] as any; }
  sortedLayers = () => [...this.layers.values()].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));

  /** Applies edits at once and saves them behind the scenes. All changes in one call undo together. */
  commit(label: string, changes: Change[]): Promise<void> {
    const patches = this.apply(changes.map((c) => ({ ...c, doc: c.doc && 'updatedAt' in c.doc ? { ...c.doc, updatedAt: Date.now() } : c.doc })));
    if (!patches.length) return Promise.resolve();
    const entry = { label, patches };
    this.undos.push(entry);
    if (this.undos.length > HISTORY_LIMIT) this.undos.shift();
    this.redos = [];
    return this.save(patches, entry);
  }

  get undoLabel() { return this.undos.at(-1)?.label ?? null; }
  get redoLabel() { return this.redos.at(-1)?.label ?? null; }

  undo(): string | null { return this.step(this.undos, this.redos, true); }
  redo(): string | null { return this.step(this.redos, this.undos, false); }

  private step(from: Entry[], to: Entry[], back: boolean): string | null {
    const entry = from.pop();
    if (!entry) return null;
    to.push(entry);
    const changes: Change[] = [];
    for (const p of back ? [...entry.patches].reverse() : entry.patches) {
      const [was, next] = back ? [p.after, p.before] : [p.before, p.after];
      const now = this.map(p.store).get(p.id) ?? null;
      let doc: AnyDoc | null = next;
      if (was && next) {
        // Only the fields this entry touched move, so newer changes from elsewhere survive.
        if (!now) continue;
        doc = { ...now };
        for (const k of new Set([...Object.keys(was), ...Object.keys(next)])) {
          if (deepEqual((was as any)[k], (next as any)[k])) continue;
          if ((next as any)[k] === undefined) delete (doc as any)[k];
          else (doc as any)[k] = (next as any)[k];
        }
      }
      changes.push({ store: p.store, id: p.id, doc });
    }
    const patches = this.apply(changes);
    if (patches.length) void this.save(patches, entry);
    return entry.label;
  }

  private apply(changes: Change[]): Patch[] {
    const patches: Patch[] = [];
    for (const c of changes) {
      const map = this.map(c.store) as Map<string, AnyDoc>;
      const before = map.get(c.id) ?? null;
      if (before === c.doc || (before && c.doc && deepEqual(before, c.doc))) continue;
      if (c.doc) map.set(c.id, c.doc);
      else map.delete(c.id);
      patches.push({ store: c.store, id: c.id, before, after: c.doc });
    }
    if (patches.length) this.changed();
    return patches;
  }

  private save(patches: Patch[], entry: Entry): Promise<void> {
    const rows: OutboxRow[] = patches.map((p) => {
      const key = docKey(p.store, p.id);
      const tried = this.outbox.get(key)?.tried;
      return { key, store: p.store, id: p.id, seq: ++this.seq, ...(tried && { tried }) };
    });
    const previous = rows.map((r) => this.outbox.get(r.key));
    for (const r of rows) this.outbox.set(r.key, r);
    this.dispatchEvent(new Event('dirty'));
    const write = this.write({ docs: patches.map((p) => ({ store: p.store, id: p.id, doc: p.after })), outbox: rows });
    return this.track(write.then(() => this.announce(), () => {
      const undo: Change[] = [];
      patches.forEach((p, i) => {
        if (this.outbox.get(rows[i].key) === rows[i]) {
          if (previous[i]) this.outbox.set(rows[i].key, previous[i]!);
          else this.outbox.delete(rows[i].key);
        }
        if ((this.map(p.store).get(p.id) ?? null) === p.after) undo.push({ store: p.store, id: p.id, doc: p.before });
      });
      this.undos = this.undos.filter((e) => e !== entry);
      this.redos = this.redos.filter((e) => e !== entry);
      this.apply(undo);
      this.dispatchEvent(new CustomEvent('error', { detail: `Could not save "${entry.label}", so it was undone. This device may be out of storage space.` }));
    }));
  }

  /**
   * Starts at once rather than waiting for the save before it, so closing the page right after a burst
   * of edits loses none of them. The database itself runs overlapping writes in the order they were made.
   */
  private async write(batch: WriteBatch) { await this.db?.write(batch); }
  private track(done: Promise<void>): Promise<void> {
    this.saving = Promise.allSettled([this.saving, done]).then(() => {});
    return done;
  }

  /** Resolves when everything so far has been written. */
  idle = () => this.saving;

  /**
   * Takes confirmed documents from the server. Documents edited here since `sentSeq` keep the
   * local version; the next push merges them.
   */
  async applyRemote(docs: RemoteDoc[], sentSeq?: Map<string, number>) {
    const changes: Change[] = [];
    const sent: string[] = [];
    const kept: OutboxRow[] = [];
    const bases: { key: string; doc: AnyDoc | null }[] = [];
    for (const r of docs) {
      const key = docKey(r.store, r.id);
      const row = this.outbox.get(key);
      const confirmed = sentSeq?.has(key) ?? false;
      if (row && !(confirmed && sentSeq!.get(key) === row.seq)) {
        // For a pushed document that changed again meanwhile, the base moves but the local copy stays.
        if (!confirmed) continue;
        if (row.tried) { delete row.tried; kept.push(row); }
      } else {
        changes.push({ store: r.store, id: r.id, doc: r.doc });
        if (row) { this.outbox.delete(key); sent.push(key); }
      }
      if (r.doc) this.bases.set(key, r.doc);
      else this.bases.delete(key);
      bases.push({ key, doc: r.doc });
    }
    this.apply(changes);
    await this.track(this.write({ docs: changes, outbox: kept, sent, bases }).then(() => this.announce(), () => {
      this.dispatchEvent(new CustomEvent('error', { detail: 'Could not store the latest changes on this device. They will be fetched again next time.' }));
    }));
  }

  /**
   * Notes what is about to be sent, before it is sent. If the reply never comes, the next attempt can tell the
   * server which version may already be there.
   */
  async markTried(sending: { key: string; doc: AnyDoc | null }[]) {
    const rows: OutboxRow[] = [];
    for (const { key, doc } of sending) {
      const row = this.outbox.get(key);
      if (!row || (row.tried && deepEqual(row.tried.at(-1), doc))) continue;
      row.tried = [...(row.tried ?? []), doc].slice(-MAX_TRIED);
      rows.push(row);
    }
    if (rows.length) await this.track(this.write({ docs: [], outbox: rows }));
  }

  /** Queues every document for upload, for when the home server has lost its data. */
  async markAllUnsent() {
    const rows: OutboxRow[] = [];
    for (const store of STORES) for (const id of this.map(store).keys()) {
      const key = docKey(store, id);
      const tried = this.outbox.get(key)?.tried;
      rows.push({ key, store, id, seq: ++this.seq, ...(tried && { tried }) });
    }
    for (const r of rows) this.outbox.set(r.key, r);
    const bases = [...this.bases.keys()].map((key) => ({ key, doc: null }));
    this.bases.clear();
    await this.track(this.write({ docs: [], outbox: rows, bases }));
  }

  private changed() {
    this.version++;
    this.dispatchEvent(new Event('change'));
  }

  /** Set by the app to tell other tabs. */
  announce: () => void = () => {};
}
