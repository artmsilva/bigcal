import { Board, expect, test } from './fixtures';

const DAY = '2027-03-10'; // A Wednesday.

test('create by dragging, rename, resize, move, duplicate, undo, reload', async ({ page, home }) => {
  const b = await new Board(page).open(home.url);
  await b.show(DAY, 0.6);
  await b.drag(await b.spot('2027-03-09', 0.5, 0.8), await b.spot('2027-03-11', 0.5, 0.8));
  await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
  await page.keyboard.type('Lisbon');
  await page.keyboard.press('Enter');
  await expect.poll(() => b.blocks()).toEqual(['Lisbon: 2027-03-09 to 2027-03-11']);
  await page.getByRole('button', { name: 'Close details' }).click();
  await page.waitForTimeout(100);

  const id = await page.evaluate(() => [...(globalThis as any).bigcal.app.store.blocks.keys()][0]);
  let r = await b.rect(id);
  await b.drag({ x: r.x + r.w - 2, y: r.y + r.h / 2 }, await b.spot('2027-03-12', 0.5, 0.8));
  expect(await b.blocks()).toEqual(['Lisbon: 2027-03-09 to 2027-03-12']);

  await page.waitForTimeout(60);
  r = await b.rect(id);
  await b.drag({ x: r.x + r.w * 0.4, y: r.y + r.h / 2 }, { x: r.x + r.w * 0.15, y: r.y + r.h / 2 });
  expect(await b.blocks()).toEqual(['Lisbon: 2027-03-08 to 2027-03-11']);

  await page.waitForTimeout(60);
  r = await b.rect(id);
  const below = await b.spot('2027-03-16', 0.9, 0.5);
  await page.keyboard.down('Alt');
  await b.drag({ x: r.x + r.w * 0.35, y: r.y + r.h / 2 }, below);
  await page.keyboard.up('Alt');
  expect(await b.blocks()).toEqual(['Lisbon: 2027-03-08 to 2027-03-11', 'Lisbon: 2027-03-15 to 2027-03-18']);

  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await b.blocks()).toEqual(['Lisbon: 2027-03-09 to 2027-03-12']);
  await page.keyboard.press('Control+Shift+z');
  expect(await b.blocks()).toEqual(['Lisbon: 2027-03-08 to 2027-03-11']);

  await page.reload();
  await page.waitForFunction(() => (globalThis as any).bigcal?.app.where === 'synced');
  expect(await b.blocks()).toEqual(['Lisbon: 2027-03-08 to 2027-03-11']);
  expect(b.problems).toEqual([]);
});

test('hour blocks are made, moved and resized in 15-minute steps', async ({ page, home }) => {
  const b = await new Board(page).open(home.url);
  await b.show(DAY, 3.5);
  await b.drag(await b.spot(DAY, 0.4, 0, 9 * 60 + 2), await b.spot(DAY, 0.4, 0, 10 * 60 + 28));
  await expect.poll(() => b.blocks()).toEqual([`New plan: ${DAY}T09:00 to ${DAY}T10:30`]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await b.show(DAY, 3.5);
  await b.drag(await b.spot(DAY, 0.4, 0, 9 * 60 + 30), await b.spot(DAY, 0.4, 0, 14 * 60 + 30));
  expect(await b.blocks()).toEqual([`New plan: ${DAY}T14:00 to ${DAY}T15:30`]);
  await page.waitForTimeout(100);
  await b.drag({ ...(await b.spot(DAY, 0.4, 0, 15 * 60 + 28)) }, await b.spot(DAY, 0.4, 0, 17 * 60));
  expect(await b.blocks()).toEqual([`New plan: ${DAY}T14:00 to ${DAY}T17:00`]);
});

test('in year strips, a drag changes both the date and the layer', async ({ page, home }) => {
  const b = await new Board(page).open(home.url);
  const id = await b.add('Trip', '2027-03-03', 4);
  await page.evaluate(() => (globalThis as any).bigcal.app.board.showYear(20880));
  await page.waitForTimeout(500);
  const r = await b.rect(id);
  const target = await page.evaluate(() => {
    const { el, app } = (globalThis as any).bigcal;
    const row = el.viewport.scene.rows.find((r: any) => r.mi === 2027 * 12 + 2);
    const home = [...app.store.layers.values()].find((l: any) => l.name.startsWith('Home')).id;
    const lane = row.lanes.find((l: any) => l.layerId === home);
    return { y: lane.y + lane.h / 2 + el.viewport.getBoundingClientRect().y, dayW: row.dayW };
  });
  await b.drag({ x: r.x + r.w * 0.4, y: r.y + r.h / 2 }, { x: r.x + r.w * 0.4 + target.dayW * 7, y: target.y });
  expect(await b.blocks()).toEqual(['Trip: 2027-03-10 to 2027-03-13']);
  expect(await page.evaluate((id) => { const { store } = (globalThis as any).bigcal.app; return store.layers.get(store.blocks.get(id).layerId).name; }, id)).toBe('Home/Maintenance');
});

test('Escape drops a drag without changing anything', async ({ page, home }) => {
  const b = await new Board(page).open(home.url);
  const id = await b.add('Trip', DAY, 2);
  await b.show(DAY, 0.6);
  const r = await b.rect(id);
  await page.mouse.move(r.x + 40, r.y + 5);
  await page.mouse.down();
  await page.mouse.move(r.x + 300, r.y + 90, { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await b.blocks()).toEqual([`Trip: ${DAY} to 2027-03-11`]);
});

test('the date under the cursor stays put when zooming across the layout switch, both ways', async ({ page, home }) => {
  const b = await new Board(page).open(home.url);
  await b.show('2027-06-16', 0.24);
  const p = await b.spot('2027-06-16', 0.5, 0.5);
  const under = () => page.evaluate(({ x, y }) => {
    const { el } = (globalThis as any).bigcal;
    const box = el.viewport.getBoundingClientRect();
    const px = x - box.x, py = y - box.y;
    const c = el.viewport.scene.cells.find((c: any) => px >= c.x && px < c.x + c.w && py >= c.y && py < c.y + c.h);
    if (c) return c.day;
    const r = el.viewport.scene.rows.find((r: any) => py >= r.y && py < r.y + r.h);
    return Date.UTC(Math.floor(r.mi / 12), r.mi % 12, 1) / 864e5 + Math.floor((px - r.x0) / r.dayW);
  }, p);
  const day = Date.parse('2027-06-16T00:00Z') / 864e5;
  await page.mouse.move(p.x, p.y);
  await page.keyboard.down('Control');
  for (const dy of [-60, -60, -120, 120, 60, 60, 60]) {
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(80);
    expect(await under()).toBe(day);
  }
  await page.keyboard.up('Control');
  expect(await b.zoom()).toBeLessThan(0.25);
});

test('the wheel pans and never zooms', async ({ page, home }) => {
  const b = await new Board(page).open(home.url);
  await b.show(DAY, 0.6);
  const y = (await b.spot(DAY)).y;
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 100);
  await page.waitForTimeout(80);
  expect(await b.zoom()).toBe(0.6);
  expect(Math.round(y - (await b.spot(DAY)).y)).toBe(100);
});

test('layers hide and show, a frame folds, and the keyboard works', async ({ page, home }) => {
  const b = await new Board(page).open(home.url);
  const id = await b.add('Trip', DAY, 2);
  await b.show(DAY, 0.6);
  const shown = () => b.rect(id).then(() => true, () => false);
  await page.keyboard.press('l');
  await page.getByRole('checkbox', { name: 'Travel' }).uncheck();
  await expect.poll(() => shown()).toBe(false);
  await page.getByRole('checkbox', { name: 'Travel' }).check();
  await expect.poll(() => shown()).toBe(true);
  await page.evaluate(() => { const { app } = (globalThis as any).bigcal; const s = Date.parse('2027-03-08T00:00Z') / 864e5; return app.save('f', 'frames', { id: 'f1', title: 'Spring break', kind: 'trip', startDay: s, endDay: s + 7, collapsed: false }); });
  await page.getByRole('checkbox', { name: 'Spring break' }).uncheck();
  await expect.poll(() => shown()).toBe(false);
  await page.getByRole('checkbox', { name: 'Spring break' }).check();

  await page.locator('cal-viewport').focus();
  await page.keyboard.press('0');
  await expect.poll(() => b.zoom()).toBe(1);
  await page.keyboard.press('1');
  await expect.poll(() => b.zoom()).toBeLessThanOrEqual(0.24);
});

test('the palette adds a plan from text, finds it, and jumps to dates', async ({ page, home }) => {
  const b = await new Board(page).open(home.url);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Lisbon trip 12-19 Mar 2027 #travel');
  await expect(page.getByRole('option').first()).toContainText('Fri 12');
  await page.keyboard.press('Enter');
  await expect.poll(() => b.blocks()).toEqual(['Lisbon trip: 2027-03-12 to 2027-03-19']);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Oct 2028');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('October 2028');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('lisb');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Lisbon trip');
});

test('at hours, a card has a working checklist and links', async ({ page, home }) => {
  const b = await new Board(page).open(home.url);
  await b.add('Pack', DAY, 1, 'Travel', { kind: 'event', when: { type: 'timed', startLocal: `${DAY}T09:00`, endLocal: `${DAY}T15:00`, tz: 'America/New_York', startUtc: Date.parse(`${DAY}T14:00Z`), endUtc: Date.parse(`${DAY}T20:00Z`) }, checklist: [{ id: 'a', text: 'Passport', done: false }], links: [{ url: 'https://example.com/', label: 'List' }] });
  await page.evaluate(() => (globalThis as any).bigcal.app.board.setView({ tz: 'America/New_York' }));
  await b.show(DAY, 5);
  await page.getByRole('checkbox', { name: 'Passport' }).click();
  await expect.poll(() => page.evaluate(() => ([...(globalThis as any).bigcal.app.store.blocks.values()] as any[])[0].checklist[0].done)).toBe(true);
  await expect(page.getByRole('link', { name: 'List' })).toHaveAttribute('href', 'https://example.com/');
});

test('a burst of edits survives the page closing straight after', async ({ page, home }) => {
  const b = await new Board(page).open(home.url);
  const id = await b.add('First', DAY, 1);
  await page.evaluate((id) => {
    const { store } = (globalThis as any).bigcal.app;
    for (const title of ['Second', 'Third', 'Fourth', 'Fifth']) void store.commit('Rename', [{ store: 'blocks', id, doc: { ...store.blocks.get(id), title } }]);
  }, id);
  await page.reload();
  await page.waitForFunction(() => (globalThis as any).bigcal?.app.where === 'synced');
  expect(await b.blocks()).toEqual([`Fifth: ${DAY} to ${DAY}`]);
});
