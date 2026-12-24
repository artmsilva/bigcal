import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { samples } from '../../site/design-system/samples';
import { LAYER_COLORS, MORE_LAYER_COLORS, PALETTES, tokensCss, type Palette } from '../../src/design/tokens';
import { luminance, readableOn } from '../../src/render/theme';

const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('text can be read on every surface, in every theme', () => {
  const pairs: [keyof Palette, keyof Palette][] = [['ink', 'sheet'], ['ink', 'board'], ['ink', 'weekend'], ['soft', 'sheet'], ['soft', 'weekend'], ['soft', 'board'], ['markerInk', 'marker'], ['now', 'sheet'], ['link', 'sheet'], ['link', 'board']];
  const poor = Object.entries(PALETTES).flatMap(([name, p]) => pairs.filter(([a, b]) => contrast(p[a], p[b]) < 4.5).map(([a, b]) => `${name}: ${a} on ${b} is ${contrast(p[a], p[b]).toFixed(2)}`));
  expect(poor).toEqual([]);
  for (const c of [...Object.values(LAYER_COLORS), ...MORE_LAYER_COLORS]) expect(contrast(c, readableOn(c)), c).toBeGreaterThanOrEqual(4.5);
});

test('colors and typefaces are only written down in the tokens', () => {
  const files = [...readdirSync('src/ui').map((f) => `src/ui/${f}`), ...readdirSync('src/render').map((f) => `src/render/${f}`), 'src/page.css', 'src/design/components.css', 'site/site.css', 'site/design-system/page.css', 'site/tour.ts'];
  const strays = files.flatMap((f) => (readFileSync(f, 'utf8').match(/#[0-9a-f]{6}\b|font(-family)?:[^;]*"Barlow[^;]*/gi) ?? []).map((m) => `${f}: ${m}`));
  expect(strays).toEqual([]);
});

test('every variable a stylesheet uses exists', () => {
  const known = new Set(tokensCss().match(/--[\w-]+(?=:)/g));
  for (const own of ['--swatch', '--bar', '--phone', '--edge']) known.add(own);
  const files = [...readdirSync('src/ui').map((f) => `src/ui/${f}`), 'src/page.css', 'src/design/components.css', 'site/site.css', 'site/design-system/page.css'];
  const missing = files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/var\((--[\w-]+)/g)].filter(([, v]) => !known.has(v)).map(([, v]) => `${f}: ${v}`));
  expect(missing).toEqual([]);
});

test('icons and the installed app use the same colors', () => {
  const manifest = JSON.parse(readFileSync('public/app.webmanifest', 'utf8'));
  expect([manifest.background_color, manifest.theme_color]).toEqual([PALETTES.light.sheet, PALETTES.light.sheet]);
  for (const f of ['public/icon.svg', 'tools/app-icon.svg']) for (const c of readFileSync(f, 'utf8').match(/#[0-9a-f]{6}/gi)!) expect([...Object.values(PALETTES.light), ...Object.values(LAYER_COLORS)], f).toContain(c);
});

test('the design system page shows every component', () => {
  const css = readFileSync('src/design/components.css', 'utf8').replace(/\/\*.*?\*\//gs, '');
  const shown = samples.map((s) => s.html).join('');
  const missing = ['button', 'field', 'check', 'marker', 'swatch', 'items', 'item', 'menu', 'popup', 'toast', 'link', 'table'].filter((c) => !css.includes(`.${c}`) || !new RegExp(`class="[^"]*\\b${c}\\b`).test(shown));
  expect(missing).toEqual([]);
});
