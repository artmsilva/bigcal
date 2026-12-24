import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AnyDoc, Block, Frame, Layer, StoreName } from '../core/types';

/** `tried` holds versions sent to the server that it has not confirmed, oldest first, with null for a deletion. */
export interface OutboxRow { key: string; store: StoreName; id: string; seq: number; tried?: (AnyDoc | null)[] }
/** The copy the server last confirmed, used to work out what changed here. */
export interface BaseRow { key: string; doc: AnyDoc }
export interface FileRow { id: string; blockId: string; blob: Blob; uploaded: boolean }
export interface Cursor { epoch: string; rev: number; role: 'viewer' | 'editor' }
export interface ViewState {
  id: 'main'; panX: number; panY: number; zoom: number;
  hiddenLayers: string[]; tz: string | null; weekStart: number; theme: 'auto' | 'light' | 'dark';
}

interface Schema extends DBSchema {
  blocks: { key: string; value: Block; indexes: { layerId: string; source: [string, string] } };
  layers: { key: string; value: Layer };
  frames: { key: string; value: Frame };
  attachments: { key: string; value: FileRow; indexes: { blockId: string } };
  views: { key: string; value: ViewState };
  outbox: { key: string; value: OutboxRow };
  bases: { key: string; value: BaseRow };
  syncState: { key: string; value: { id: string; cursor: Cursor } };
}

export interface Change { store: StoreName; id: string; doc: AnyDoc | null }
export interface WriteBatch {
  docs: Change[];
  outbox?: OutboxRow[];
  /** Outbox keys to clear. */
  sent?: string[];
  bases?: { key: string; doc: AnyDoc | null }[];
}
export const docKey = (store: StoreName, id: string) => `${store}:${id}`;

/** What the store needs from durable storage. Tests swap in failing versions. */
export interface Persistence {
  load(): Promise<{ blocks: Block[]; layers: Layer[]; frames: Frame[]; outbox: OutboxRow[]; bases: BaseRow[] }>;
  write(batch: WriteBatch): Promise<void>;
}

export class Db implements Persistence {
  private constructor(private db: IDBPDatabase<Schema>) {}

  static async open(name = 'bigcal'): Promise<Db> {
    const db = await openDB<Schema>(name, 1, {
      upgrade(db) {
        const blocks = db.createObjectStore('blocks', { keyPath: 'id' });
        blocks.createIndex('layerId', 'layerId');
        blocks.createIndex('source', ['source.accountId', 'source.remoteId'] as any);
        db.createObjectStore('layers', { keyPath: 'id' });
        db.createObjectStore('frames', { keyPath: 'id' });
        db.createObjectStore('attachments', { keyPath: 'id' }).createIndex('blockId', 'blockId');
        db.createObjectStore('views', { keyPath: 'id' });
        db.createObjectStore('outbox', { keyPath: 'key' });
        db.createObjectStore('bases', { keyPath: 'key' });
        db.createObjectStore('syncState', { keyPath: 'id' });
      },
    });
    return new Db(db);
  }

  static destroy = (name = 'bigcal') => deleteDB(name);
  close() { this.db.close(); }
  async clear() {
    const tx = this.db.transaction(this.db.objectStoreNames, 'readwrite');
    await Promise.all([...[...this.db.objectStoreNames].map((n) => tx.objectStore(n).clear()), tx.done]);
  }

  async load() {
    const tx = this.db.transaction(['blocks', 'layers', 'frames', 'outbox', 'bases']);
    const [blocks, layers, frames, outbox, bases] = await Promise.all([
      tx.objectStore('blocks').getAll(), tx.objectStore('layers').getAll(), tx.objectStore('frames').getAll(),
      tx.objectStore('outbox').getAll(), tx.objectStore('bases').getAll(),
    ]);
    return { blocks, layers, frames, outbox, bases };
  }

  /** One transaction: either all of it lands or none of it does. */
  async write(batch: WriteBatch) {
    const tx = this.db.transaction(['blocks', 'layers', 'frames', 'outbox', 'bases'], 'readwrite');
    const ops: Promise<unknown>[] = [];
    for (const c of batch.docs) {
      const store = tx.objectStore(c.store) as any;
      ops.push(c.doc ? store.put(c.doc) : store.delete(c.id));
    }
    for (const row of batch.outbox ?? []) ops.push(tx.objectStore('outbox').put(row));
    for (const key of batch.sent ?? []) ops.push(tx.objectStore('outbox').delete(key));
    for (const b of batch.bases ?? []) ops.push(b.doc ? tx.objectStore('bases').put({ key: b.key, doc: b.doc }) : tx.objectStore('bases').delete(b.key));
    // Asks to finish now, instead of after each request has been answered.
    tx.commit();
    await Promise.all([...ops, tx.done]);
  }

  view = () => this.db.get('views', 'main');
  saveView = (v: ViewState) => this.db.put('views', v);
  cursor = async (id: string) => (await this.db.get('syncState', id))?.cursor ?? null;
  saveCursor = (id: string, cursor: Cursor) => this.db.put('syncState', { id, cursor });
  file = (id: string) => this.db.get('attachments', id);
  saveFile = (f: FileRow) => this.db.put('attachments', f);
  unsentFiles = async () => (await this.db.getAll('attachments')).filter((f) => !f.uploaded);
}
