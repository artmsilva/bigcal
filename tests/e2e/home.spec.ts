import { connect } from 'node:net';
import { Board, expect, test } from './fixtures';

const DAY = '2027-03-10';

test('an edit on one device appears on another, on the wall screen, and not the private ones', async ({ browser, page, home }) => {
  const editor = await new Board(page).open(home.url);
  const other = await browser.newContext();
  const viewer = await new Board(await other.newPage()).open(home.url, false);
  const kiosk = await other.newPage();
  const errors: string[] = [];
  kiosk.on('pageerror', (e) => errors.push(e.message));
  await kiosk.goto(`${home.url}kiosk?view=year`);
  await kiosk.waitForTimeout(500);
  const before = await kiosk.screenshot();

  const today = await page.evaluate(() => new Date((globalThis as any).bigcal.app.board.now.day * 864e5).toISOString().slice(0, 10));
  await editor.add('Trip', today, 3);
  await editor.add('Rent', today, 1, 'Bills');
  await expect.poll(() => viewer.blocks()).toHaveLength(1);
  expect((await viewer.blocks())[0]).toContain('Trip');
  await expect.poll(async () => (await kiosk.screenshot()).equals(before)).toBe(false);

  const raw = await (await other.request.get(`${home.url}api/changes`)).text();
  expect(raw).toContain('Trip');
  expect(raw).not.toContain('Rent');
  expect(raw).not.toContain('Bills');
  expect(await kiosk.locator('button, input, a').count()).toBe(0);
  expect(errors).toEqual([]);
  await other.close();
});

test('a viewer cannot change anything, by mouse, keyboard or request', async ({ browser, page, home }) => {
  await (await new Board(page).open(home.url)).add('Trip', DAY, 3);
  const other = await browser.newContext();
  const v = await new Board(await other.newPage()).open(home.url, false);
  await expect.poll(() => v.blocks()).toHaveLength(1);
  const was = await v.blocks();
  await v.show(DAY, 0.6);
  await v.drag(await v.spot(DAY, 0.5, 0.25), await v.spot('2027-03-17', 0.5, 0.25));
  await v.page.keyboard.press('Delete');
  await v.page.keyboard.press('Control+z');
  expect(await v.blocks()).toEqual(was);
  const res = await other.request.post(`${home.url}api/changes`, { headers: { 'x-bigcal': '1', 'x-remote-user-id': 'admin' }, data: { changes: [] } });
  expect(res.status()).toBe(403);
  await other.close();
});

test('wrong passcodes are refused, then slowed', async ({ page, home }) => {
  await new Board(page).open(home.url, false);
  await page.getByRole('button', { name: 'View only' }).click();
  await page.getByLabel('Passcode').fill('guess');
  await page.getByRole('button', { name: 'Unlock editing' }).click();
  await expect(page.getByRole('alert')).toContainText('not right');
  const statuses = [];
  for (let i = 0; i < 8; i++) statuses.push((await page.request.post(`${home.url}api/unlock`, { headers: { 'x-bigcal': '1' }, data: { passcode: `x${i}` } })).status());
  expect(statuses).toContain(429);
});

test('work done while the server is off is sent when it returns', async ({ browser, page, home }) => {
  const a = await new Board(page).open(home.url);
  await a.add('Before', DAY, 1);
  await expect.poll(() => page.evaluate(() => (globalThis as any).bigcal.app.where)).toBe('synced');
  await page.waitForTimeout(300);
  await home.stop();
  await a.add('While off', '2027-03-12', 2);
  await expect(page.getByRole('button', { name: 'Offline' })).toBeVisible({ timeout: 15_000 });
  await home.start();
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(page.getByRole('button', { name: 'Up to date' })).toBeVisible({ timeout: 25_000 });
  const other = await browser.newContext();
  const b = await new Board(await other.newPage()).open(home.url, false);
  await expect.poll(() => b.blocks()).toEqual([`Before: ${DAY} to ${DAY}`, 'While off: 2027-03-12 to 2027-03-13']);
  await other.close();
});

test('making a layer private takes it off devices that already had it', async ({ browser, page, home }) => {
  const a = await new Board(page).open(home.url);
  await a.add('Secret', DAY, 1);
  const other = await browser.newContext();
  const v = await new Board(await other.newPage()).open(home.url, false);
  await expect.poll(() => v.blocks()).toHaveLength(1);
  await page.evaluate(() => { const { app } = (globalThis as any).bigcal; const l = [...app.store.layers.values()].find((l: any) => l.name === 'Travel'); return app.save('private', 'layers', { ...l, private: true }); });
  await expect.poll(() => v.blocks()).toEqual([]);
  await v.page.reload();
  await v.page.waitForFunction(() => (globalThis as any).bigcal?.app.where === 'synced');
  expect(await v.blocks()).toEqual([]);
  await other.close();
});

test('it works under the Home Assistant sidebar path, already able to edit, with live updates', async ({ browser, page, home }) => {
  const url = await home.sidebar();
  const a = await new Board(page).open(url, false);
  await expect(page.getByRole('button', { name: 'Undo' }).first()).toBeAttached();
  await a.add('From the sidebar', DAY, 1);
  const lan = await browser.newContext();
  const b = await new Board(await lan.newPage()).open(home.url);
  await expect.poll(() => b.blocks()).toHaveLength(1);
  await b.add('From the network', DAY, 1);
  // Faster than the one-minute fallback, so this came over the live connection.
  await expect.poll(() => a.blocks(), { timeout: 8000 }).toHaveLength(2);
  expect(a.problems).toEqual([]);
  await lan.close();
});

test('on a phone, a finger pans and a tap opens details', async ({ browser, page, home }) => {
  await (await new Board(page).open(home.url)).add('Trip', DAY, 3);
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await phone.newPage();
  const b = await new Board(p).open(home.url, false);
  await expect.poll(() => b.blocks()).toHaveLength(1);
  // It opens on this month, with the first day of the week on screen.
  const left = await p.evaluate(() => Math.min(...(globalThis as any).bigcal.el.viewport.scene.months.filter((m: any) => m.mi === (() => { const d = new Date((globalThis as any).bigcal.app.board.now.day * 864e5); return d.getUTCFullYear() * 12 + d.getUTCMonth(); })()).map((m: any) => m.x)));
  expect(Math.round(left)).toBe(6);
  await b.show(DAY, 0.5);
  const id = await p.evaluate(() => [...(globalThis as any).bigcal.app.store.blocks.keys()][0]);
  const r = await b.rect(id);
  await p.touchscreen.tap(r.x + 20, r.y + r.h / 2);
  await expect(p.getByRole('heading', { name: 'Trip' })).toBeVisible();
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await phone.close();
});

test('snapshots are small one-bit images of the right size', async ({ page, home }) => {
  await (await new Board(page).open(home.url)).add('Trip', DAY, 3);
  for (const view of ['year', 'month', 'week']) {
    const res = await page.request.get(`${home.url}snapshot/${view}.png`);
    const png = await res.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[24]]).toEqual([800, 480, 1]);
    expect(png.length).toBeLessThan(90_000);
    expect(Number(res.headers()['content-length'])).toBe(png.length);
  }
});

test('installs as an app, and refuses IPv6 outright so browsers switch to IPv4', async ({ page, home }) => {
  await page.goto(home.url);
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!;
    const m = await (await fetch(link.href)).json();
    const icons = await Promise.all([...m.icons.map((i: any) => i.src), 'apple-touch-icon.png'].map(async (src) => (await fetch(src)).headers.get('content-type')));
    return { name: m.name, start: new URL(m.start_url, link.href).href, icons };
  });
  expect(manifest).toEqual({ name: 'Calendar', start: home.url, icons: ['image/png', 'image/png', 'image/png'] });
  // An installed wall screen has to reopen at its own view, so it must not have a start address.
  await page.goto(`${home.url}kiosk?view=month`);
  await expect(page.locator('link[rel=manifest]')).toHaveCount(0);
  const code = await new Promise((ok) => connect(home.port, '::1', () => ok('connected')).on('error', (e: NodeJS.ErrnoException) => ok(e.code)));
  // The code differs on machines without IPv6. What matters is that nothing accepts the connection.
  expect(code).not.toBe('connected');
});

for (const [width, height] of [[320, 568], [393, 730], [740, 360], [768, 1024]]) {
  test(`fits a ${width} by ${height} touch screen`, async ({ browser, home }) => {
    const phone = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    const p = await phone.newPage();
    await new Board(p).open(home.url);
    await expect(p.getByText('Choose Add a plan')).toBeVisible();
    await p.evaluate(() => document.fonts.ready);
    // The longest title there is.
    await p.evaluate(() => { const { board } = (globalThis as any).bigcal.app; board.showMonth(Date.parse('2026-09-15') / 864e5, false); });
    await expect(p.getByRole('heading', { name: 'September 2026' })).toBeVisible();
    const buttons = await p.evaluate(() => {
      const root = document.querySelector('cal-app')!.shadowRoot!;
      const bar = root.querySelector('cal-toolbar')!.shadowRoot!;
      return [...bar.querySelectorAll('h1, button'), ...root.querySelectorAll('.empty button')]
        .map((e) => { const r = e.getBoundingClientRect(); return { name: e.textContent!.trim(), l: r.left, r: r.right, t: r.top, b: r.bottom, cut: e.tagName === 'H1' && e.scrollWidth > e.clientWidth }; })
        .filter((r) => r.r > r.l);
    });
    for (const n of ['Today', 'Year', 'Month', 'Hours', 'Layers', 'Close']) expect(buttons.map((b) => b.name)).toContain(n);
    for (const a of buttons) {
      expect(a.l, a.name).toBeGreaterThanOrEqual(0);
      expect(a.r, a.name).toBeLessThanOrEqual(width);
      expect(a.cut, a.name).toBe(false);
      for (const b of buttons) if (a !== b) expect(a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5, `${a.name} over ${b.name}`).toBe(false);
    }
    // Month and Today both leave whole weeks on screen.
    for (const name of ['Today', 'Month']) {
      await p.getByRole('button', { name, exact: true }).click();
      await p.waitForTimeout(500);
      const m = await p.evaluate(() => {
        const { app, el } = (globalThis as any).bigcal;
        const d = new Date(app.board.now.day * 864e5);
        const m = el.viewport.scene.months.find((m: any) => m.mi === d.getUTCFullYear() * 12 + d.getUTCMonth());
        return { l: m.x, r: m.x + 1680 * app.board.camera.zoom };
      });
      expect(m.l).toBeGreaterThanOrEqual(0);
      expect(m.r).toBeLessThanOrEqual(width);
    }
    await phone.close();
  });
}
