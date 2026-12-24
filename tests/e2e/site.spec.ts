import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { PALETTES } from '../../src/design/tokens';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

/** Serves the built website under /bigcal/, the way GitHub Pages does. */
const test = base.extend<{ site: string; problems: string[] }>({
  site: async ({}, use) => {
    const server: Server = createServer((req, res) => {
      const path = new URL(req.url!, 'http://x').pathname;
      const file = join('dist-site', normalize(path.replace(/^\/bigcal\//, '/')).replace(/\/$/, '/index.html'));
      if (!path.startsWith('/bigcal/') || !existsSync(file)) return void res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    await use(`http://localhost:${(server.address() as AddressInfo).port}/bigcal/`);
    server.closeAllConnections();
    server.close();
  },
  problems: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) problems.push(`${r.status()} ${r.url()}`); });
    await use(problems);
    expect(problems).toEqual([]);
  },
});

const zoom = (page: Page) => page.evaluate(() => (globalThis as any).bigcalTour?.camera.zoom ?? 0);
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const [width, height] of [[1440, 900], [393, 730], [320, 568], [768, 1024]] as const) {
  test(`scrolling the front page zooms from the year to the hours at ${width}x${height}`, async ({ page, site, problems: _ }) => {
    await page.setViewportSize({ width, height });
    await page.goto(site);
    await expect.poll(() => zoom(page)).toBeGreaterThan(0);
    const year = await zoom(page);
    expect(year).toBeLessThan(0.25);
    await page.getByRole('heading', { name: 'Closer in, the month' }).evaluate((e) => {
      const stage = document.querySelector('.stage')!.getBoundingClientRect();
      const step = e.parentElement!.getBoundingClientRect();
      const top = innerWidth <= 860 ? 56 + stage.height : 64;
      scrollTo(0, scrollY + step.top + step.height / 2 - (top + innerHeight) / 2);
    });
    await expect.poll(() => zoom(page)).toBeGreaterThan(year * 1.5);
    expect(await zoom(page)).toBeLessThan(1);
    await page.locator('#more').scrollIntoViewIfNeeded();
    await expect.poll(() => zoom(page)).toBeGreaterThan(1.3);
    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(() => zoom(page)).toBeCloseTo(year, 5);
    expect(await noSideways(page)).toBe(true);
    for (const path of ['guide.html', 'design-system/']) {
      await page.goto(site + path);
      expect(await noSideways(page), path).toBe(true);
    }
  });
}

test('the wheel scrolls the page, even over the calendar', async ({ page, site, problems: _ }) => {
  await page.goto(site);
  await expect.poll(() => zoom(page)).toBeGreaterThan(0);
  await page.mouse.move(1000, 500);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
});

test('the demo can be edited, asks no server, and starts again on reload', async ({ page, site, problems: _ }) => {
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) asked.push(r.url()); });
  const count = () => page.evaluate(() => (globalThis as any).bigcal?.app.store.blocks.size ?? 0);
  await page.goto(`${site}demo.html`);
  await expect.poll(count).toBeGreaterThan(20);
  const before = await count();
  await page.getByRole('button', { name: 'Add or find' }).click();
  await page.keyboard.type('Lisbon trip 12-19 Mar #travel');
  await page.keyboard.press('Enter');
  await expect.poll(count).toBe(before + 1);
  const trip = await page.evaluate(() => { const b: any = [...(globalThis as any).bigcal.app.store.blocks.values()].find((b: any) => b.title === 'Lisbon trip'); return [b.layerId, b.when.end - b.when.start]; });
  expect(trip).toEqual(['travel', 8]);
  await page.reload();
  await expect.poll(count).toBe(before);
  expect(asked).toEqual([]);
});

test('every link inside the website leads somewhere', async ({ page, site, problems: _ }) => {
  const ids = new Map<string, string[]>();
  const links: string[] = [];
  for (const name of ['index.html', 'guide.html', 'design-system/index.html']) {
    await page.goto(site + name);
    ids.set(name, await page.evaluate(() => [...document.querySelectorAll('[id]')].map((e) => e.id)));
    links.push(...await page.evaluate(() => [...document.querySelectorAll('a')].map((a) => a.href)));
  }
  ids.set('demo.html', []);
  const inside = links.filter((l) => l.startsWith(site)).map((l) => l.slice(site.length).split('#'));
  expect(inside.length).toBeGreaterThan(20);
  for (const [file, id] of inside) {
    expect([...ids.keys()]).toContain(file);
    if (id) expect(ids.get(file)).toContain(id);
  }
});

test('the design system page is drawn from the tokens and can show each theme', async ({ page, site, problems: _ }) => {
  await page.goto(`${site}design-system/`);
  const board = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--board').trim());
  const paper = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('#planned')!; return [...c.getContext('2d')!.getImageData(3, c.height - 3, 1, 1).data.slice(0, 3)]; });
  for (const [name, theme] of [['Dark', PALETTES.dark], ['E-ink', PALETTES.eink], ['Light', PALETTES.light]] as const) {
    await page.getByRole('button', { name, exact: true }).click();
    expect(await board()).toBe(theme.board);
    expect(await paper()).toEqual([1, 3, 5].map((i) => parseInt(theme.sheet.slice(i, i + 2), 16)));
  }
});

test('the app follows the device until a theme is chosen', async ({ page, site, problems: _ }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`${site}demo.html`);
  const toolbar = page.locator('cal-toolbar');
  const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  await expect(toolbar).toHaveCSS('background-color', rgb(PALETTES.dark.sheet));
  const choose = async (text: string) => { await page.getByRole('button', { name: 'Add or find' }).click(); await page.keyboard.type(text); await page.keyboard.press('Enter'); };
  await choose('Light theme');
  await expect(toolbar).toHaveCSS('background-color', rgb(PALETTES.light.sheet));
  await choose('Match device');
  await expect(toolbar).toHaveCSS('background-color', rgb(PALETTES.dark.sheet));
});
