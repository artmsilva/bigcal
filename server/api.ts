import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import type { Role } from '../src/sync/adapter';
import { isHomeHost, isPrivateIp, plainIp, samePasscode, Throttle } from './auth';
import { BadRequest, validateChange, type ServerDb } from './db';
import { DEVICES, renderSnapshot, type SnapshotData } from './snapshot';

export interface ServerOptions {
  db: ServerDb;
  /** The built web app. */
  webDir: string;
  filesDir: string;
  passcode: string;
  tz: string;
  weekStart: number;
  allowedHosts?: string[];
  /** The only address the sidebar port answers: Home Assistant's own proxy. */
  ingressPeer?: string;
}

const MAX_JSON = 8 * 1024 * 1024;
const MAX_FILE = 25 * 1024 * 1024;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' ws: wss:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";

/**
 * `lan` is the port on the home network. `ingress` is the port behind the Home Assistant sidebar.
 * They are separate so a device on the network cannot pose as a signed-in Home Assistant user.
 */
export function createServers(o: ServerOptions): { lan: Server; ingress: Server } {
  mkdirSync(o.filesDir, { recursive: true });
  const throttle = new Throttle();
  const live = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const announce = () => { for (const c of live.clients) if (c.readyState === 1) c.send(String(o.db.rev)); };
  const snapshots = new Map<string, Buffer>();

  const make = (ingress: boolean) => {
    const allowed = (req: IncomingMessage) => (ingress
      ? plainIp(req.socket.remoteAddress) === (o.ingressPeer ?? '172.30.32.2')
      : isPrivateIp(req.socket.remoteAddress) && isHomeHost(req.headers.host, o.allowedHosts));
    const roleOf = (req: IncomingMessage): Role => {
      if (ingress && req.headers['x-remote-user-id']) return 'editor';
      const token = req.headers['x-bigcal-token'];
      return o.passcode && typeof token === 'string' && token && o.db.checkDevice(token, o.passcode) ? 'editor' : 'viewer';
    };

    const server = createServer((req, res) => {
      handle(req, res).catch((e) => {
        if (res.headersSent) return res.destroy();
        if (e instanceof BadRequest) return json(res, 400, { error: e.message });
        console.error(e);
        json(res, 500, { error: 'The calendar server had a problem. Its log has the details.' });
      });
    });

    async function handle(req: IncomingMessage, res: ServerResponse) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      if (!allowed(req)) return json(res, 403, { error: 'This calendar is only available on the home network.' });
      const url = new URL(req.url ?? '/', 'http://x');
      const path = url.pathname.replace(/^\/{2,}/, '/');
      const m = req.method ?? 'GET';
      if (path.startsWith('/api/')) {
        // Browsers only send a custom header across sites after asking, and this server never agrees.
        if (m !== 'GET' && req.headers['x-bigcal'] !== '1') return json(res, 403, { error: 'Missing header' });
        res.setHeader('Cache-Control', 'no-store');
        return api(req, res, m, path.slice(5), url.searchParams);
      }
      if (m !== 'GET' && m !== 'HEAD') return json(res, 405, { error: 'Not allowed' });
      const snap = /^\/snapshot\/(year|month|week)\.png$/.exec(path);
      if (snap) return snapshot(req, res, snap[1] as 'year', url.searchParams);
      return asset(res, path);
    }

    async function api(req: IncomingMessage, res: ServerResponse, m: string, path: string, q: URLSearchParams) {
      const role = roleOf(req);
      const route = `${m} ${path}`;
      if (route === 'GET hello') return json(res, 200, { app: 'bigcal', role, passcodeSet: !!o.passcode, viaHomeAssistant: ingress });
      if (route === 'GET changes') {
        const since = Number(q.get('since'));
        const incremental = q.get('epoch') === o.db.epoch && q.get('role') === role && Number.isInteger(since) && since >= 0 && since <= o.db.rev && q.has('since');
        return json(res, 200, o.db.pull(role, incremental ? since : null));
      }
      if (route === 'POST unlock') {
        const who = ingress ? 'ingress' : plainIp(req.socket.remoteAddress);
        const wait = throttle.wait(who);
        if (wait) return json(res, 429, { error: `Too many wrong tries. Wait ${wait} seconds.`, wait });
        const body = await readJson(req);
        if (!o.passcode) return json(res, 409, { error: 'No passcode is set yet. Set one in the app settings in Home Assistant.' });
        if (typeof body?.passcode !== 'string' || !samePasscode(body.passcode, o.passcode)) {
          throttle.fail(who);
          return json(res, 401, { error: 'That passcode is not right.' });
        }
        throttle.clear(who);
        const token = randomBytes(32).toString('base64url');
        o.db.addDevice(token, o.passcode, String(body.name ?? 'Device'));
        return json(res, 200, { token });
      }
      const file = /^files\/([a-z0-9]{1,64})$/.exec(path);
      if (file && m === 'GET') {
        const at = join(o.filesDir, file[1]);
        if ((role !== 'editor' && !o.db.attachmentIsPublic(file[1])) || !existsSync(at)) return json(res, 404, { error: 'Not found' });
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'Content-Length': statSync(at).size, 'Content-Security-Policy': 'sandbox' });
        return void createReadStream(at).pipe(res);
      }

      if (role !== 'editor') return json(res, 403, { error: 'This device can only view. Enter the passcode to edit.' });
      if (route === 'POST changes') {
        const body = await readJson(req);
        if (!Array.isArray(body?.changes) || body.changes.length > 1000) throw new BadRequest('Invalid changes');
        body.changes.forEach(validateChange);
        const before = o.db.rev;
        const result = o.db.push(body.changes);
        json(res, 200, result);
        if (o.db.rev !== before) announce();
        return;
      }
      if (file && m === 'PUT') {
        const data = await readBody(req, MAX_FILE);
        const at = join(o.filesDir, file[1]);
        await writeFile(`${at}.part`, data);
        await rename(`${at}.part`, at);
        return json(res, 200, { ok: true });
      }
      if (route === 'GET devices') return json(res, 200, o.db.devices(o.passcode, String(req.headers['x-bigcal-token'] ?? '')));
      if (route === 'GET conflicts') return json(res, 200, o.db.conflicts());
      const del = m === 'DELETE' && /^(devices|conflicts)\/(\w+)$/.exec(path);
      if (del) {
        if (del[1] === 'devices') o.db.removeDevice(del[2]);
        else o.db.dismissConflict(Number(del[2]));
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Not found' });
    }

    function snapshot(req: IncomingMessage, res: ServerResponse, view: 'year' | 'month' | 'week', q: URLSearchParams) {
      const device = q.get('device') === 'x' ? 'x' : 'og';
      const asked = Number(q.get('bits'));
      const bits = asked === 1 || asked === 2 || asked === 4 ? asked : DEVICES[device].bits;
      // Refreshed on every data change, and every 15 minutes for the "now" line.
      const key = `${view}|${device}|${bits}|${o.db.rev}|${Math.floor(Date.now() / 900000)}`;
      let png = snapshots.get(key);
      if (!png) {
        const data: SnapshotData = { blocks: [], layers: [], frames: [] };
        for (const d of o.db.pull('viewer', null).docs) (data[d.store] as unknown[]).push(d.doc);
        png = renderSnapshot(data, { view, device, bits, tz: o.tz, weekStart: o.weekStart });
        if (snapshots.size > 12) snapshots.clear();
        snapshots.set(key, png);
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : png);
    }

    async function asset(res: ServerResponse, path: string) {
      const name = path === '/' ? 'index.html' : path === '/kiosk' ? 'kiosk.html' : decode(path);
      const at = normalize(join(o.webDir, name));
      if (!at.startsWith(normalize(o.webDir) + sep) || !existsSync(at) || !statSync(at).isFile()) return json(res, 404, { error: 'Not found' });
      const data = await readFile(at);
      const type = TYPES[extname(at)] ?? 'application/octet-stream';
      const headers: Record<string, string | number> = { 'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': name.startsWith('assets/') || name.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
      if (type.startsWith('text/html')) headers['Content-Security-Policy'] = CSP;
      res.writeHead(200, headers);
      res.end(data);
    }

    server.on('upgrade', (req, socket, head) => {
      if (!allowed(req) || new URL(req.url ?? '/', 'http://x').pathname !== '/api/live') return socket.destroy();
      // Only a revision number is ever sent, so this needs no passcode.
      live.handleUpgrade(req, socket, head, (ws) => {
        ws.on('error', () => {});
        ws.send(String(o.db.rev));
      });
    });
    server.on('close', () => live.clients.forEach((c) => c.terminate()));
    return server;
  };
  return { lan: make(false), ingress: make(true) };
}

function json(res: ServerResponse, status: number, body: unknown) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': data.length });
  res.end(data);
}

const decode = (p: string) => { try { return decodeURIComponent(p); } catch { return ''; } };

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > limit) throw new BadRequest(`Too large. The limit is ${limit / 1048576} MB.`);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function readJson(req: IncomingMessage): Promise<any> {
  try {
    return JSON.parse((await readBody(req, MAX_JSON)).toString('utf8'));
  } catch (e) {
    throw e instanceof BadRequest ? e : new BadRequest('Invalid JSON');
  }
}
