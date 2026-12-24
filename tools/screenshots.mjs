// Redraws the README's pictures from the example plans. Run "npm run build" first.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const dir = mkdtempSync(join(tmpdir(), 'bigcal-shots-'));
const port = 18377;
const server = spawn('node', ['dist-server/main.js'], { env: { ...process.env, BIGCAL_DATA: dir, BIGCAL_PASSCODE: 'example', BIGCAL_PORT: String(port), TZ: 'America/New_York' }, stdio: ['ignore', 'pipe', 'inherit'] });
const browser = await chromium.launch();
try {
  await new Promise((ok, no) => { server.stdout.once('data', ok); server.once('exit', () => no(new Error('The server stopped.'))); });
  const url = `http://localhost:${port}/`;
  // A fixed moment, so these pictures only change when the calendar does. The e-ink one shows the current month.
  const open = async (options) => {
    const context = await browser.newContext({ deviceScaleFactor: 2, timezoneId: 'America/New_York', ...options });
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date('2026-05-13T10:40:00-04:00'));
    await page.goto(url);
    await page.waitForFunction(() => globalThis.bigcal?.app.where === 'synced');
    await page.evaluate(() => document.fonts.ready);
    return page;
  };
  const shoot = async (page, name, view) => {
    // The clock is frozen, so glides would never end: move the camera directly.
    await page.evaluate((view) => {
      const { board } = globalThis.bigcal.app;
      if (view === 'hours') board.setCamera(board.centered(board.now.day, 2));
      else board[view](board.now.day, false);
      board.select(null);
    }, view);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `docs/${name}.png` });
  };

  const desk = await open({ viewport: { width: 1280, height: 800 } });
  await desk.getByRole('button', { name: 'View only' }).click();
  await desk.getByLabel('Passcode').fill('example');
  await desk.getByRole('button', { name: 'Unlock editing' }).click();
  await desk.getByRole('button', { name: 'Try example plans' }).click();
  await desk.keyboard.press('Escape');
  await desk.waitForTimeout(1500);
  await desk.reload();
  await desk.waitForFunction(() => globalThis.bigcal?.app.where === 'synced');
  await shoot(desk, 'year', 'showYear');
  await shoot(desk, 'month', 'showMonth');
  await shoot(desk, 'hours', 'hours');

  const phone = await open({ viewport: { width: 393, height: 760 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await shoot(phone, 'phone', 'showMonth');

  const eink = await fetch(`${url}snapshot/month.png`);
  writeFileSync('docs/eink.png', Buffer.from(await eink.arrayBuffer()));
} finally {
  await browser.close();
  server.kill();
  rmSync(dir, { recursive: true, force: true });
}
