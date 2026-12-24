import { Board, expect, test } from './fixtures';

const COUNT = 10_000;
const LIMIT = 8;

test(`panning with ${COUNT} blocks stays under ${LIMIT} ms a frame`, async ({ page, home }) => {
  test.setTimeout(60_000);
  await new Board(page).open(home.url);
  // Goes into memory only: this measures drawing, not saving.
  await page.evaluate((count) => {
    const { app } = (globalThis as any).bigcal;
    const layers = [...app.store.layers.keys()];
    const today = app.board.now.day;
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    // About five years, 60% timed.
    const docs = Array.from({ length: count }, (_, i) => {
      const start = today - 900 + rnd(1800);
      const iso = new Date(start * 864e5).toISOString().slice(0, 10);
      const h = 7 + rnd(12);
      const timed = rnd(10) < 6;
      const p = (n: number) => String(n).padStart(2, '0');
      return {
        id: `p${i}`, title: `Plan number ${i}`, kind: timed ? 'event' : 'span', layerId: layers[rnd(layers.length)], updatedAt: 0,
        when: timed ? { type: 'timed', startLocal: `${iso}T${p(h)}:00`, endLocal: `${iso}T${p(h + 1)}:30`, tz: 'UTC', startUtc: Date.parse(`${iso}T${p(h)}:00Z`), endUtc: Date.parse(`${iso}T${p(h + 1)}:30Z`) }
          : { type: 'days', start, end: start + 1 + rnd(12) },
      };
    });
    app.engine.stop?.();
    for (const d of docs) app.store.blocks.set(d.id, d);
    app.store.version++;
  }, COUNT);
  const results: Record<string, unknown>[] = [];
  for (const zoom of [0.06, 0.18, 0.24, 0.3, 0.6, 1, 2, 4]) {
    results.push(await page.evaluate(async (zoom) => {
      const { app, el } = (globalThis as any).bigcal;
      app.board.goTo(app.board.now.day, zoom);
      await new Promise((r) => setTimeout(r, 500));
      const first = el.viewport.paint();
      const times: number[] = [];
      for (let i = 0; i < 120; i++) {
        // Back and forth, to stay over busy weeks.
        app.board.pan(i % 40 < 20 ? -9 : 9, i % 40 < 20 ? -14 : 14);
        await new Promise(requestAnimationFrame);
        times.push(el.viewport.paint());
      }
      times.sort((a, b) => a - b);
      return { zoom, first: +first.toFixed(1), median: +times[60].toFixed(1), p95: +times[114].toFixed(1), items: el.viewport.scene.items.length, hidden: el.viewport.scene.badges.length };
    }, zoom));
  }
  console.table(results);
  for (const r of results) expect(r.median, `at zoom ${r.zoom}`).toBeLessThan(LIMIT);
});
