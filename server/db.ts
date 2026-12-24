import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { STORES, type AnyDoc, type Block, type Layer, type StoreName } from '../src/core/types';
import { mergeChange, type PushChange } from '../src/sync/merge';
import type { Role } from '../src/sync/adapter';
import { MAX_TRIED } from '../src/store/store';

interface Row { store: StoreName; id: string; json: string | null; rev: number }
export interface Conflict { id: number; store: StoreName; docId: string; title: string; lost: Record<string, unknown>; at: number }

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** The shared copy. Every write gets the next revision number, which devices use to ask for what is new. */
export class ServerDb {
  private db: DatabaseSync;
  /** Changes on every start, so devices do a full comparison after a restore from backup. */
  readonly epoch = randomBytes(8).toString('hex');
  rev: number;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS docs (store TEXT NOT NULL, id TEXT NOT NULL, json TEXT, rev INTEGER NOT NULL, PRIMARY KEY (store, id));
      CREATE INDEX IF NOT EXISTS docs_rev ON docs (rev);
      CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, pass TEXT NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS conflicts (id INTEGER PRIMARY KEY AUTOINCREMENT, store TEXT NOT NULL, docId TEXT NOT NULL, title TEXT NOT NULL, lost TEXT NOT NULL, at INTEGER NOT NULL);
    `);
    this.rev = (this.db.prepare('SELECT COALESCE(MAX(rev), 0) AS r FROM docs').get() as any).r;
  }

  close() { this.db.close(); }

  private get(store: StoreName, id: string): AnyDoc | null {
    const row = this.db.prepare('SELECT json FROM docs WHERE store = ? AND id = ?').get(store, id) as any;
    return row?.json ? JSON.parse(row.json) : null;
  }

  private put(store: StoreName, id: string, doc: AnyDoc | null) {
    this.db.prepare('INSERT INTO docs VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET json = excluded.json, rev = excluded.rev').run(store, id, doc && JSON.stringify(doc), ++this.rev);
  }

  /** Layers a viewer may see. A block on an unknown layer counts as private. */
  private publicLayers(): Set<string> {
    const rows = this.db.prepare("SELECT json FROM docs WHERE store = 'layers' AND json IS NOT NULL").all() as any[];
    return new Set(rows.map((r) => JSON.parse(r.json) as Layer).filter((l) => l.private === false).map((l) => l.id));
  }

  pull(role: Role, since: number | null) {
    const open = role === 'viewer' ? this.publicLayers() : null;
    const rows = this.db.prepare(since === null ? 'SELECT * FROM docs WHERE json IS NOT NULL' : 'SELECT * FROM docs WHERE rev > ?').all(...(since === null ? [] : [since])) as unknown as Row[];
    const docs = [];
    for (const r of rows) {
      let doc: AnyDoc | null = r.json ? JSON.parse(r.json) : null;
      if (doc && open && !visible(r.store, doc, open)) doc = null;
      if (doc || since !== null) docs.push({ store: r.store, id: r.id, doc });
    }
    const order = (s: StoreName) => STORES.indexOf(s);
    docs.sort((a, b) => order(a.store) - order(b.store));
    return { epoch: this.epoch, rev: this.rev, role, full: since === null, empty: this.rev === 0, docs };
  }

  push(changes: PushChange[]) {
    let conflicts = 0;
    const before = this.rev;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const docs = changes.map((c) => {
        const current = this.get(c.store, c.id);
        const r = mergeChange(current, c);
        if (r.changed) {
          if (r.doc) validateDoc(c.store, r.doc);
          this.put(c.store, c.id, r.doc);
          if (c.store === 'layers' && (current as Layer | null)?.private !== (r.doc as Layer | null)?.private) this.touchLayer(c.id);
        }
        if (r.lost) {
          conflicts++;
          const title = (r.doc as any)?.title ?? (r.doc as any)?.name ?? (c.fields as any)?.title ?? (c.base as any)?.title ?? 'Untitled';
          this.db.prepare('INSERT INTO conflicts (store, docId, title, lost, at) VALUES (?, ?, ?, ?, ?)').run(c.store, c.id, String(title), JSON.stringify(r.lost), Date.now());
        }
        return { store: c.store, id: c.id, doc: r.doc };
      });
      this.db.exec('COMMIT');
      return { docs, conflicts };
    } catch (e) {
      this.db.exec('ROLLBACK');
      this.rev = before;
      throw e;
    }
  }

  /** Viewers must hear about every block on a layer whose privacy changed. */
  private touchLayer(layerId: string) {
    this.db.prepare("UPDATE docs SET rev = ? WHERE store = 'blocks' AND json IS NOT NULL AND json_extract(json, '$.layerId') = ?").run(++this.rev, layerId);
  }

  conflicts = (): Conflict[] => (this.db.prepare('SELECT * FROM conflicts ORDER BY id DESC LIMIT 200').all() as any[]).map((r) => ({ ...r, lost: JSON.parse(r.lost) }));
  dismissConflict = (id: number) => this.db.prepare('DELETE FROM conflicts WHERE id = ?').run(id);

  /** Whether a viewer may read an attachment: some visible block has to carry it. */
  attachmentIsPublic(fileId: string): boolean {
    const open = this.publicLayers();
    const rows = this.db.prepare("SELECT json FROM docs WHERE store = 'blocks' AND json LIKE ?").all(`%"${fileId}"%`) as any[];
    return rows.map((r) => JSON.parse(r.json) as Block).some((b) => open.has(b.layerId) && !!b.attachments?.some((a) => a.id === fileId));
  }

  addDevice(token: string, passcode: string, name: string) {
    const now = Date.now();
    this.db.prepare('INSERT INTO devices VALUES (?, ?, ?, ?, ?, ?)').run(randomBytes(6).toString('hex'), sha(token), sha(passcode), name.slice(0, 60), now, now);
  }
  /** Tokens stop working when the passcode changes. */
  checkDevice(token: string, passcode: string): boolean {
    const r = this.db.prepare('UPDATE devices SET seen = ? WHERE token = ? AND pass = ?').run(Date.now(), sha(token), sha(passcode));
    return r.changes === 1;
  }
  devices = (passcode: string, token: string) => (this.db.prepare('SELECT id, name, created, seen, token FROM devices WHERE pass = ? ORDER BY seen DESC').all(sha(passcode)) as any[])
    .map(({ token: t, ...d }) => ({ ...d, current: t === sha(token) }));
  removeDevice = (id: string) => this.db.prepare('DELETE FROM devices WHERE id = ?').run(id);
}

function visible(store: StoreName, doc: AnyDoc, open: Set<string>): boolean {
  if (store === 'blocks') return open.has((doc as Block).layerId);
  if (store === 'layers') return (doc as Layer).private === false;
  return true;
}

export class BadRequest extends Error {}
const need = (ok: unknown, what: string) => { if (!ok) throw new BadRequest(`Invalid ${what}`); };

export function validateChange(c: any): asserts c is PushChange {
  need(c && STORES.includes(c.store), 'store');
  need(typeof c.id === 'string' && /^[\w-]{1,64}$/.test(c.id), 'id');
  need(c.fields === null || (typeof c.fields === 'object' && !Array.isArray(c.fields)), 'fields');
  need(c.base === null || (typeof c.base === 'object' && !Array.isArray(c.base)), 'base');
  need(c.tried === undefined || (Array.isArray(c.tried) && c.tried.length <= MAX_TRIED && c.tried.every((t: unknown) => typeof t === 'object' && !Array.isArray(t))), 'earlier versions');
}

function validateDoc(store: StoreName, doc: any) {
  if (store === 'layers') {
    need(typeof doc.name === 'string' && /^#[0-9a-f]{6}$/i.test(doc.color) && typeof doc.order === 'number' && typeof doc.private === 'boolean', 'layer');
  } else if (store === 'frames') {
    need(typeof doc.title === 'string' && Number.isInteger(doc.startDay) && Number.isInteger(doc.endDay) && doc.endDay > doc.startDay, 'frame');
  } else {
    const w = doc.when;
    need(typeof doc.title === 'string' && typeof doc.layerId === 'string', 'block');
    need(w?.type === 'days' ? Number.isInteger(w.start) && Number.isInteger(w.end) && w.end > w.start
      : w?.type === 'timed' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(w.startLocal) && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(w.endLocal) && typeof w.tz === 'string', 'date');
  }
}
