import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createServers } from '../../server/api';
import { isHomeHost, isPrivateIp, Throttle } from '../../server/auth';
import { ServerDb } from '../../server/db';
import { loadFonts, renderSnapshot } from '../../server/snapshot';
import { DEFAULT_LAYERS, type Block, type Layer } from '../../src/core/types';
import { at, span } from './helpers';

let db: ServerDb, servers: ReturnType<typeof createServers>, lan: string, ingress: string, dir: string;
const start = async (passcode = 'open sesame') => {
  servers = createServers({ db, webDir: join(dir, 'web'), filesDir: join(dir, 'files'), passcode, tz: 'America/New_York', weekStart: 1, ingressPeer: '127.0.0.1' });
  const listen = (s: any) => new Promise<string>((ok) => s.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
  lan = await listen(servers.lan);
  ingress = await listen(servers.ingress);
};
const stop = async () => { for (const s of [servers.lan, servers.ingress]) { s.closeAllConnections(); await new Promise((r) => s.close(r)); } };
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bigcal-'));
  mkdirSync(join(dir, 'web'));
  writeFileSync(join(dir, 'web/index.html'), 'app');
  writeFileSync(join(dir, 'secret'), 'secret');
  db = new ServerDb(join(dir, 'db.sqlite'));
  await start();
});
afterEach(stop);

const call = async (url: string, o: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
  const res = await fetch(url, { method: o.method ?? (o.body ? 'POST' : 'GET'), headers: { 'x-bigcal': '1', ...o.headers }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  return { status: res.status, body: await res.json().catch(() => null) as any };
};
const unlock = async (): Promise<Record<string, string>> => ({ 'x-bigcal-token': (await call(`${lan}/api/unlock`, { body: { passcode: 'open sesame', name: 'Laptop' } })).body.token });
const add = (...docs: (Block | Layer)[]) => ({ changes: docs.map((d) => ({ store: 'when' in d ? 'blocks' : 'layers', id: d.id, fields: d, base: null })) });
const change = (l: Layer, k: string, v: unknown) => ({ changes: [{ store: 'layers', id: l.id, fields: { [k]: v }, base: { [k]: (l as any)[k] } }] });
const raw = (path: string, headers: Record<string, string>) => new Promise<number>((ok) => {
  const u = new URL(lan);
  request({ host: u.hostname, port: u.port, path, headers }, (r) => { r.resume(); ok(r.statusCode!); }).end();
});

describe('access', () => {
  it('lets anyone view and only unlocked devices edit', async () => {
    expect((await call(`${lan}/api/changes`)).body.role).toBe('viewer');
    expect((await call(`${lan}/api/changes`, { body: add(span(1, 2)) })).status).toBe(403);
    expect((await call(`${lan}/api/files/abc`, { method: 'PUT', body: 'x' })).status).toBe(403);
    expect((await call(`${lan}/api/conflicts`)).status).toBe(403);
    const headers = await unlock();
    expect((await call(`${lan}/api/changes`, { body: add(span(1, 2)), headers })).status).toBe(200);
  });
  it('ignores Home Assistant identity headers on the network port, and trusts them behind the sidebar', async () => {
    const headers = { 'x-remote-user-id': 'admin' };
    expect((await call(`${lan}/api/hello`, { headers })).body.role).toBe('viewer');
    expect((await call(`${ingress}/api/hello`, { headers })).body.role).toBe('editor');
    expect((await call(`${ingress}/api/hello`)).body.role).toBe('viewer');
  });
  it('the sidebar port refuses everyone but the proxy', async () => {
    await stop();
    servers = createServers({ db, webDir: dir, filesDir: join(dir, 'files'), passcode: '', tz: 'UTC', weekStart: 1 });
    await new Promise<void>((r) => servers.ingress.listen(0, '127.0.0.1', () => r()));
    await new Promise<void>((r) => servers.lan.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(servers.ingress.address() as AddressInfo).port}/api/hello`;
    expect((await call(url, { headers: { 'x-remote-user-id': 'admin' } })).status).toBe(403);
  });
  it('slows down guessing', async () => {
    const guess = () => call(`${lan}/api/unlock`, { body: { passcode: 'nope' } });
    const seen = [];
    for (let i = 0; i < 6; i++) seen.push((await guess()).status);
    expect(seen).toEqual([401, 401, 401, 401, 401, 429]);
    expect((await call(`${lan}/api/unlock`, { body: { passcode: 'open sesame' } })).status).toBe(429);
    let now = 0;
    const t = new Throttle(() => now);
    for (let i = 0; i < 40; i++) t.fail('a');
    expect(t.wait('a')).toBe(900);
    now = 900000;
    expect(t.wait('a')).toBe(0);
    expect(t.wait('b')).toBe(0);
  });
  it('is view-only without a passcode, and changing the passcode signs devices out', async () => {
    const headers = await unlock();
    await stop(); await start('');
    expect((await call(`${lan}/api/unlock`, { body: { passcode: '' } })).status).toBe(409);
    expect((await call(`${lan}/api/hello`, { headers })).body.role).toBe('viewer');
    await stop(); await start('new one');
    expect((await call(`${lan}/api/hello`, { headers })).body.role).toBe('viewer');
  });
  it('revokes one device', async () => {
    const headers = await unlock();
    const [me] = (await call(`${lan}/api/devices`, { headers })).body;
    expect(me).toMatchObject({ name: 'Laptop', current: true });
    expect(me.token).toBeUndefined();
    await call(`${lan}/api/devices/${me.id}`, { method: 'DELETE', headers });
    expect((await call(`${lan}/api/hello`, { headers })).body.role).toBe('viewer');
  });
  it('refuses writes without the custom header, foreign host names and path tricks', async () => {
    const headers = await unlock();
    expect((await fetch(`${lan}/api/changes`, { method: 'POST', headers, body: '{}' })).status).toBe(403);
    expect(await raw('/', { host: 'evil.example.com' })).toBe(403);
    expect(await raw('/', { host: 'homeassistant.local:8377' })).toBe(200);
    for (const p of ['/../secret', '/%2e%2e/secret', '/..%2fsecret', '/api/files/..%2fdb.sqlite']) expect([403, 404]).toContain(await raw(p, { host: 'localhost' }));
  });
  it('knows home addresses and names', () => {
    for (const ip of ['192.168.1.2', '10.0.0.1', '172.30.32.1', '::ffff:192.168.0.9', 'fd00::1', 'fe80::1', '::1']) expect(isPrivateIp(ip)).toBe(true);
    for (const ip of ['8.8.8.8', '172.32.0.1', '2600:1700::1', undefined, 'x']) expect(isPrivateIp(ip)).toBe(false);
    for (const h of ['192.168.1.2:8377', 'homeassistant:8377', 'x.local', '[fd00::1]:8377']) expect(isHomeHost(h)).toBe(true);
    for (const h of ['evil.com', '', undefined, 'local.evil.com']) expect(isHomeHost(h)).toBe(false);
  });
});

describe('private layers', () => {
  const rent = span(10, 11, { layerId: 'bills', title: 'Rent secret', attachments: [{ id: 'filea', name: 'a.pdf', type: '', size: 1 }] });
  const trip = span(10, 12, { layerId: 'travel', title: 'Trip', attachments: [{ id: 'fileb', name: 'b.pdf', type: '', size: 1 }] });
  it('never leave the server for a viewer', async () => {
    const headers = await unlock();
    await call(`${lan}/api/changes`, { body: add(...DEFAULT_LAYERS, rent, trip, span(1, 2, { layerId: 'gone', title: 'orphan secret' })), headers });
    for (const id of ['filea', 'fileb']) await call(`${lan}/api/files/${id}`, { method: 'PUT', body: 'x', headers });
    const all = await fetch(`${lan}/api/changes`).then((r) => r.text());
    expect(all).toContain('Trip');
    expect(all).not.toMatch(/secret|Bills/);
    expect((await call(`${lan}/api/files/filea`)).status).toBe(404);
    expect((await call(`${lan}/api/files/fileb`)).status).toBe(200);
    expect((await call(`${lan}/api/files/filea`, { headers })).status).toBe(200);
  });
  it('are withdrawn when a layer becomes private, and come back', async () => {
    const headers = await unlock();
    const travel = DEFAULT_LAYERS[0];
    await call(`${lan}/api/changes`, { body: add(...DEFAULT_LAYERS, trip), headers });
    const a = (await call(`${lan}/api/changes`)).body;
    const since = (r: any) => `${lan}/api/changes?epoch=${r.epoch}&since=${r.rev}&role=viewer`;
    await call(`${lan}/api/changes`, { body: change(travel, 'private', true), headers });
    const b = (await call(since(a))).body;
    expect(b.full).toBe(false);
    expect(b.docs).toEqual(expect.arrayContaining([{ store: 'layers', id: 'travel', doc: null }, { store: 'blocks', id: trip.id, doc: null }]));
    await call(`${lan}/api/changes`, { body: change({ ...travel, private: true }, 'private', false), headers });
    expect((await call(since(b))).body.docs.find((d: any) => d.id === trip.id).doc.title).toBe('Trip');
  });
  it('a change of role forces a full answer', async () => {
    const headers = await unlock();
    const a = (await call(`${lan}/api/changes`)).body;
    expect((await call(`${lan}/api/changes?epoch=${a.epoch}&since=${a.rev}&role=viewer`, { headers })).body.full).toBe(true);
  });
  it('are left out of snapshots', () => {
    loadFonts('node_modules/@fontsource/barlow-condensed/files');
    const req = { view: 'month', device: 'og', tz: 'UTC', weekStart: 1, now: 10 * 86400000 } as const;
    const bare = renderSnapshot({ blocks: [], layers: DEFAULT_LAYERS, frames: [] }, req);
    expect(renderSnapshot({ blocks: [rent], layers: DEFAULT_LAYERS, frames: [] }, req).equals(bare)).toBe(true);
    expect(renderSnapshot({ blocks: [trip], layers: DEFAULT_LAYERS, frames: [] }, req).equals(bare)).toBe(false);
  });
});

describe('storage and live updates', () => {
  it('stores clashes with what was lost, and rejects a bad batch whole', async () => {
    const headers = await unlock();
    const b = span(1, 2, { title: 'Server' });
    await call(`${lan}/api/changes`, { body: add(b), headers });
    const edit = (title: string, base: string) => ({ changes: [{ store: 'blocks', id: b.id, fields: { title }, base: { title: base } }] });
    await call(`${lan}/api/changes`, { body: edit('First', 'Server'), headers });
    const r = await call(`${lan}/api/changes`, { body: edit('Second', 'Server'), headers });
    expect(r.body).toMatchObject({ conflicts: 1, docs: [{ doc: { title: 'First' } }] });
    const [c] = (await call(`${lan}/api/conflicts`, { headers })).body;
    expect(c).toMatchObject({ title: 'First', lost: { title: 'Second' } });
    await call(`${lan}/api/conflicts/${c.id}`, { method: 'DELETE', headers });
    expect((await call(`${lan}/api/conflicts`, { headers })).body).toEqual([]);

    const rev = db.rev;
    const bad = add(span(5, 6), { ...span(1, 2), when: { type: 'days', start: 5, end: 1 } } as Block);
    expect((await call(`${lan}/api/changes`, { body: bad, headers })).status).toBe(400);
    expect(db.rev).toBe(rev);
    expect((await call(`${lan}/api/changes`)).body.rev).toBe(rev);
  });
  it('tells listeners when something changed', async () => {
    const headers = await unlock();
    const ws = new WebSocket(`${lan.replace('http', 'ws')}/api/live`);
    const seen: string[] = [];
    await new Promise<void>((ok) => ws.on('message', (m) => { seen.push(String(m)); if (seen.length === 1) void call(`${lan}/api/changes`, { body: add(span(1, 2)), headers }); else ok(); }));
    expect(seen).toEqual(['0', '1']);
    ws.close();
  });
});

describe('snapshots', () => {
  const png = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20), depth: b[24], color: b[25] });
  it.each([['', 800, 480, 1, 90000], ['?bits=2', 800, 480, 2, 90000], ['?device=x', 1872, 1404, 4, 750000]])('%s matches the display', async (q, w, h, depth, limit) => {
    loadFonts('node_modules/@fontsource/barlow-condensed/files');
    const headers = await unlock();
    const today = Math.floor(Date.now() / 86400000);
    const blocks = Array.from({ length: 150 }, (_, i) => span(today - 60 + i, today - 57 + i, { layerId: DEFAULT_LAYERS[i % 3].id, title: `Block number ${i}` }));
    await call(`${lan}/api/changes`, { body: add(...DEFAULT_LAYERS, ...blocks, at('2027-01-01T09:00', '2027-01-01T10:00')), headers });
    for (const view of ['year', 'month', 'week']) {
      const res = await fetch(`${lan}/snapshot/${view}.png${q}`);
      const data = Buffer.from(await res.arrayBuffer());
      expect(png(data)).toEqual({ w, h, depth, color: 0 });
      expect(data.length).toBeLessThan(limit);
      expect(Number(res.headers.get('content-length'))).toBe(data.length);
      const length = data.readUInt32BE(33);
      expect(inflateSync(data.subarray(41, 41 + length)).length).toBe((Math.ceil((w * depth) / 8) + 1) * h);
    }
  });
});
