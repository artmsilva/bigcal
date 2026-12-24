import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';

export { expect };
export const PASSCODE = 'open sesame';
export const PREFIX = '/api/hassio_ingress/abc123';

const freePort = () => new Promise<number>((ok) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => ok(port)); });
});

export class Home {
  private child: ChildProcess | null = null;
  private proxy: Server | null = null;
  private dir = mkdtempSync(join(tmpdir(), 'bigcal-e2e-'));
  port = 0;
  private inner = 0;
  get url() { return `http://localhost:${this.port}/`; }

  async start() {
    this.port ||= await freePort();
    this.inner ||= await freePort();
    const child = this.child = spawn('node', ['dist-server/main.js'], {
      env: { ...process.env, BIGCAL_DATA: this.dir, BIGCAL_PASSCODE: PASSCODE, BIGCAL_PORT: String(this.port), BIGCAL_INGRESS_PORT: String(this.inner), BIGCAL_INGRESS_PEER: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    await new Promise<void>((ok, no) => { child.stdout!.on('data', (d) => String(d).includes('ready') && ok()); child.once('exit', () => no(new Error('server stopped'))); });
  }
  async stop() {
    const c = this.child;
    this.child = null;
    if (c) await new Promise((ok) => { c.removeAllListeners('exit'); c.once('exit', ok); c.kill(); });
  }
  /** Stands in for Home Assistant's sidebar: a path prefix and a signed-in user. */
  async sidebar(): Promise<string> {
    const target = (req: any) => ({ host: '127.0.0.1', port: this.inner, method: req.method, path: req.url.slice(PREFIX.length) || '/', headers: { ...req.headers, 'x-remote-user-id': 'someone' } });
    this.proxy = createServer((req, res) => {
      if (!req.url!.startsWith(`${PREFIX}/`)) return void res.writeHead(404).end();
      req.pipe(request(target(req), (r) => { res.writeHead(r.statusCode!, r.headers); r.pipe(res); }));
    });
    this.proxy.on('upgrade', (req, socket) => {
      const up = connect(this.inner, '127.0.0.1', () => {
        up.write(`GET ${req.url!.slice(PREFIX.length)} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
        up.pipe(socket).pipe(up);
      });
      up.on('error', () => socket.destroy());
      socket.on('error', () => up.destroy());
    });
    await new Promise<void>((ok) => this.proxy!.listen(0, '127.0.0.1', ok));
    return `http://localhost:${(this.proxy.address() as AddressInfo).port}${PREFIX}/`;
  }
  async end() {
    await this.stop();
    this.proxy?.closeAllConnections();
    this.proxy?.close();
    rmSync(this.dir, { recursive: true, force: true });
  }
}

export const test = base.extend<{ home: Home }>({
  home: async ({}, use) => {
    const home = new Home();
    await home.start();
    await use(home);
    await home.end();
  },
});

/** The board, driven with a real mouse and keyboard, and asked where things are drawn. */
export class Board {
  readonly problems: string[] = [];
  constructor(readonly page: Page) { page.on('pageerror', (e) => this.problems.push(e.message)); }

  async open(url: string, unlock = true) {
    await this.page.goto(url);
    await this.page.waitForFunction(() => (globalThis as any).bigcal?.app.where === 'synced');
    if (unlock) {
      await this.page.getByRole('button', { name: 'View only' }).click();
      await this.page.getByLabel('Passcode').fill(PASSCODE);
      await this.page.getByRole('button', { name: 'Unlock editing' }).click();
      await expect(this.page.getByRole('button', { name: 'Undo' }).first()).toBeAttached();
    }
    return this;
  }
  /** Adds a block straight to the store, for tests about something else. */
  add(title: string, start: string, daysLong: number, layer = 'Travel', extra: object = {}): Promise<string> {
    return this.page.evaluate(([title, start, n, layer, extra]) => {
      const { app } = (globalThis as any).bigcal;
      const day = Date.parse(`${start}T00:00Z`) / 864e5;
      const id = Math.random().toString(36).slice(2);
      const layerId = [...app.store.layers.values()].find((l: any) => l.name === layer).id;
      return app.store.commit('add', [{ store: 'blocks', id, doc: { id, title, kind: 'span', layerId, when: { type: 'days', start: day, end: day + n }, updatedAt: 0, ...extra } }]).then(() => id);
    }, [title, start, daysLong, layer, extra] as const);
  }
  /** Shows a date at a zoom and waits for the glide to finish. */
  async show(date: string, zoom: number) {
    await this.page.evaluate(([d, z]) => (globalThis as any).bigcal.app.board.goTo(Date.parse(`${d}T00:00Z`) / 864e5, z), [date, zoom] as const);
    await this.page.waitForFunction((z) => { const b = (globalThis as any).bigcal.app.board; return b.camera.zoom === z && !b.frame; }, zoom);
    await this.page.waitForTimeout(60);
  }
  /** A point on the page inside a day, given as fractions of the day's box. In hours, `min` picks a time. */
  spot(date: string, fx = 0.5, fy = 0.5, min: number | null = null) {
    return this.page.evaluate(([date, fx, fy, min]) => {
      const { el } = (globalThis as any).bigcal;
      const box = el.viewport.getBoundingClientRect();
      const day = Date.parse(`${date}T00:00Z`) / 864e5;
      const c = el.viewport.scene.cells.find((c: any) => c.day === day);
      if (c) return { x: box.x + c.x + c.w * fx, y: box.y + (min === null ? c.y + c.h * fy : c.hours.y + (c.hours.h * min) / 1440) };
      const d = new Date(day * 864e5);
      const r = el.viewport.scene.rows.find((r: any) => r.mi === d.getUTCFullYear() * 12 + d.getUTCMonth());
      return { x: box.x + r.x0 + (d.getUTCDate() - 1 + fx) * r.dayW, y: box.y + r.y + r.h * fy };
    }, [date, fx, fy, min] as const);
  }
  async rect(id: string) {
    const r = await this.page.evaluate((id) => { const { el } = (globalThis as any).bigcal; const b = el.viewport.getBoundingClientRect(); const r = el.viewport.rectOf(id); return r && { x: r.x + b.x, y: r.y + b.y, w: r.w, h: r.h }; }, id);
    if (!r) throw new Error('not on screen');
    return r;
  }
  async drag(from: { x: number; y: number }, to: { x: number; y: number }) {
    const { mouse } = this.page;
    await mouse.move(from.x, from.y);
    await mouse.down();
    await mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
    await mouse.move(to.x, to.y, { steps: 3 });
    await mouse.up();
  }
  /** Every block as "title: first day to last day" or "title: start to end". */
  blocks(): Promise<string[]> {
    return this.page.evaluate(() => [...(globalThis as any).bigcal.app.store.blocks.values()].map((b: any) => {
      const iso = (d: number) => new Date(d * 864e5).toISOString().slice(0, 10);
      return `${b.title}: ${b.when.type === 'days' ? `${iso(b.when.start)} to ${iso(b.when.end - 1)}` : `${b.when.startLocal} to ${b.when.endLocal}`}`;
    }).sort());
  }
  zoom() { return this.page.evaluate(() => (globalThis as any).bigcal.app.board.camera.zoom as number); }
}
