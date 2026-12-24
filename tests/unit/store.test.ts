import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Block } from '../../src/core/types';
import { makeBackup, readBackup, restoreChanges } from '../../src/store/backup';
import { Db, type Persistence } from '../../src/store/db';
import { Store } from '../../src/store/store';
import { SyncEngine } from '../../src/sync/engine';
import { FakeAdapter } from '../../src/sync/fake-adapter';
import { mergeChange } from '../../src/sync/merge';
import { span } from './helpers';

let n = 0;
const open = async (name = `t${n++}`) => { const db = await Db.open(name); return { db, store: await Store.open(db), name }; };
const put = (b: Block) => [{ store: 'blocks' as const, id: b.id, doc: b }];

describe('store', () => {
  it('survives a reload, including the outbox', async () => {
    const { store, db } = await open();
    const b = span(10, 12);
    await store.commit('Add', put(b));
    const again = await Store.open(db);
    expect(again.blocks.get(b.id)?.title).toBe('x');
    expect(again.outbox.size).toBe(1);
  });
  it('undoes and redoes whole gestures', async () => {
    const { store } = await open();
    const a = span(1, 2), b = span(3, 4);
    await store.commit('Add two', [...put(a), ...put(b)]);
    await store.commit('Rename', put({ ...a, title: 'new' }));
    expect(store.undo()).toBe('Rename');
    expect(store.blocks.get(a.id)?.title).toBe('x');
    expect(store.undo()).toBe('Add two');
    expect(store.blocks.size).toBe(0);
    store.redo(); store.redo();
    expect(store.blocks.get(a.id)?.title).toBe('new');
    expect(store.redo()).toBeNull();
  });
  it('undo leaves newer changes to other fields alone', async () => {
    const { store } = await open();
    const a = span(1, 2);
    await store.commit('Add', put(a));
    await store.commit('Rename', put({ ...store.blocks.get(a.id)!, title: 'mine' }));
    store.outbox.clear();
    await store.applyRemote([{ store: 'blocks', id: a.id, doc: { ...store.blocks.get(a.id)!, notes: 'theirs' } }]);
    store.undo();
    expect(store.blocks.get(a.id)).toMatchObject({ title: 'x', notes: 'theirs' });
  });
  it('rolls back and reports when a write fails', async () => {
    let fail = false;
    const db: Persistence = { load: async () => ({ blocks: [], layers: [], frames: [], outbox: [], bases: [] }), write: async () => { if (fail) throw new Error('full'); } };
    const store = await Store.open(db);
    const errors: string[] = [];
    store.addEventListener('error', (e) => errors.push((e as CustomEvent).detail));
    const a = span(1, 2);
    await store.commit('Add', put(a));
    fail = true;
    const done = store.commit('Rename block', put({ ...a, title: 'lost' }));
    expect(store.blocks.get(a.id)?.title).toBe('lost');
    await done;
    expect(store.blocks.get(a.id)?.title).toBe('x');
    expect(errors[0]).toContain('Rename block');
    expect(store.undoLabel).toBe('Add');
  });
  it('round-trips a backup and refuses other files', async () => {
    const { store } = await open();
    await store.commit('Add', put(span(5, 6)));
    const other = (await open()).store;
    await other.commit('Restore', restoreChanges(readBackup(JSON.stringify(makeBackup(store)))));
    expect([...other.blocks.values()].map((b) => b.id)).toEqual([...store.blocks.keys()]);
    expect(() => readBackup('{"a":1}')).toThrow('not a calendar backup');
  });
});

describe('merge', () => {
  const a = span(1, 2);
  it('combines edits to different fields', () => {
    const r = mergeChange({ ...a, title: 'server' }, { store: 'blocks', id: a.id, fields: { notes: 'mine' }, base: { notes: null } });
    expect(r).toMatchObject({ doc: { title: 'server', notes: 'mine' }, lost: null });
  });
  it('keeps the server value for the same field and returns the other', () => {
    const r = mergeChange({ ...a, title: 'server' }, { store: 'blocks', id: a.id, fields: { title: 'mine' }, base: { title: 'x' } });
    expect(r).toMatchObject({ doc: { title: 'server' }, changed: false, lost: { title: 'mine' } });
  });
  it('an edit elsewhere beats a deletion', () => {
    expect(mergeChange({ ...a, title: 'edited' }, { store: 'blocks', id: a.id, fields: null, base: a as any }).doc).toMatchObject({ title: 'edited' });
    expect(mergeChange(a, { store: 'blocks', id: a.id, fields: null, base: a as any })).toMatchObject({ doc: null, changed: true });
  });
  it('removes a field', () => {
    const r = mergeChange({ ...a, notes: 'old' }, { store: 'blocks', id: a.id, fields: { notes: null }, base: { notes: 'old' } });
    expect(r.doc).not.toHaveProperty('notes');
  });
});

describe('sync', () => {
  let server: FakeAdapter;
  beforeEach(() => { server = new FakeAdapter(); });
  const device = async () => { const d = await open(); return { ...d, engine: new SyncEngine(d.store, server, d.db) }; };

  it('carries edits and deletions between devices', async () => {
    const one = await device(), two = await device();
    const b = span(1, 3);
    await one.store.commit('Add', put(b));
    await one.engine.sync(); await two.engine.sync();
    expect(two.store.blocks.get(b.id)?.title).toBe('x');
    expect(one.store.outbox.size).toBe(0);
    await two.store.commit('Delete', [{ store: 'blocks', id: b.id, doc: null }]);
    await two.engine.sync(); await one.engine.sync();
    expect(one.store.blocks.size).toBe(0);
    one.engine.stop(); two.engine.stop();
  });
  it('merges offline edits, keeping the first to arrive on a clash', async () => {
    const one = await device(), two = await device();
    const b = span(1, 3);
    await one.store.commit('Add', put(b));
    await one.engine.sync(); await two.engine.sync();
    await one.store.commit('a', put({ ...one.store.blocks.get(b.id)!, title: 'one' }));
    await two.store.commit('b', put({ ...two.store.blocks.get(b.id)!, title: 'two', notes: 'two' }));
    let clashes = 0;
    two.engine.addEventListener('conflict', () => clashes++);
    await one.engine.sync(); await two.engine.sync(); await one.engine.sync();
    for (const d of [one, two]) expect(d.store.blocks.get(b.id)).toMatchObject({ title: 'one', notes: 'two' });
    expect(clashes).toBe(1);
  });
  it('keeps an edit made while a push is in flight', async () => {
    const one = await device();
    const b = span(1, 3);
    await one.store.commit('Add', put(b));
    server.duringPush = () => { server.duringPush = null; void one.store.commit('Rename', put({ ...one.store.blocks.get(b.id)!, title: 'late' })); };
    await one.engine.sync(); await one.engine.sync();
    expect(server.docs.get(`blocks:${b.id}`)?.doc).toMatchObject({ title: 'late' });
    expect(one.store.outbox.size).toBe(0);
  });
  it('holds edits while offline', async () => {
    const one = await device();
    server.online = false;
    await one.store.commit('Add', put(span(1, 2)));
    await one.engine.sync();
    expect(one.engine.status).toBe('offline');
    expect(one.store.outbox.size).toBe(1);
    server.online = true;
    await one.engine.sync();
    expect(one.engine.status).toBe('synced');
    expect([...server.docs.keys()].filter((k) => k.startsWith('blocks:'))).toHaveLength(1);
    one.engine.stop();
  });
  it('refills a server that lost its data instead of being wiped by it', async () => {
    const one = await device();
    const b = span(1, 3);
    await one.store.commit('Add', put(b));
    await one.engine.sync();
    server.docs.clear(); server.rev = 0; server.epoch = 'e2';
    await one.engine.sync();
    expect(one.store.blocks.has(b.id)).toBe(true);
    expect(server.docs.has(`blocks:${b.id}`)).toBe(true);
  });
  it('drops what is gone after a full resync, but not unsent work', async () => {
    const one = await device();
    const old = span(1, 3), fresh = span(4, 5);
    await one.store.commit('Add', put(old));
    await one.engine.sync();
    server.docs.delete(`blocks:${old.id}`); server.epoch = 'e2';
    await one.store.commit('Add', put(fresh));
    await one.engine.sync();
    expect([...one.store.blocks.keys()]).toEqual([fresh.id]);
  });
  it('a viewer never pushes', async () => {
    server.role = 'viewer';
    const one = await device();
    await one.store.commit('Add', put(span(1, 2)));
    await one.engine.sync();
    expect(server.pushes).toBe(0);
    expect(one.store.blocks.size).toBe(1);
  });
});
