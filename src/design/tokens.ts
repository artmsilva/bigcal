/**
 * Every color, type style and measure, for the canvas, the app, wall screens, e-ink images and the website.
 * Plain data with no browser code, because the server draws with it too. The site shows it at /design-system.
 */
export interface Palette {
  board: string; sheet: string; weekend: string; rule: string; strongRule: string;
  ink: string; soft: string;
  marker: string; markerInk: string;
  now: string; link: string; focus: string;
}
export type PaletteName = 'light' | 'dark' | 'eink';

export const PALETTES: Record<PaletteName, Palette> = {
  light: {
    board: '#dfe6ea', sheet: '#fafcfc', weekend: '#edf2f4', rule: '#d3dce1', strongRule: '#9fb0ba',
    ink: '#14242f', soft: '#536774', marker: '#ffe14d', markerInk: '#14242f', now: '#d3273e', link: '#2450b8', focus: '#2f5fd0',
  },
  dark: {
    board: '#0d1820', sheet: '#162630', weekend: '#112029', rule: '#263b48', strongRule: '#47606f',
    ink: '#e6eef2', soft: '#93a9b6', marker: '#ffe14d', markerInk: '#14242f', now: '#ff6b7c', link: '#9cc1ff', focus: '#8db8ff',
  },
  // Pure black and white, so nothing depends on how a panel dithers grey.
  eink: {
    board: '#ffffff', sheet: '#ffffff', weekend: '#ffffff', rule: '#000000', strongRule: '#000000',
    ink: '#000000', soft: '#000000', marker: '#000000', markerInk: '#ffffff', now: '#000000', link: '#000000', focus: '#000000',
  },
};

export const COLOR_USES: Record<keyof Palette, string> = {
  board: 'Behind everything', sheet: 'Days, panels, pages', weekend: 'Weekends, hover, code', rule: 'Lines between days', strongRule: 'Lines between weeks, borders',
  ink: 'Text, main buttons', soft: 'Secondary text', marker: 'Today and the current choice', markerInk: 'Text on the marker',
  now: 'The time now, errors, deleting', link: 'Links in text', focus: 'Keyboard focus',
};

/** The first four are the layers a new board starts with. The rest are offered to new layers. */
export const LAYER_COLORS = { travel: '#0b7a75', work: '#2f5fd0', home: '#a8630c', bills: '#9b2f6b' };
export const MORE_LAYER_COLORS = ['#5b4bc4', '#3f7d20', '#c0392b', '#1b6f9c', '#7a5c3e', '#444f57'];

export const DISPLAY = '"Barlow Condensed", "Arial Narrow", sans-serif';
export const BODY = '"Barlow", system-ui, sans-serif';

/** Values for the CSS "font" property. */
export const TYPE: Record<string, { font: string; use: string }> = {
  hero: { font: `700 clamp(56px, 6.4vw, 108px)/0.9 ${DISPLAY}`, use: 'The front page' },
  title: { font: `700 clamp(36px, 3.6vw, 56px)/0.98 ${DISPLAY}`, use: 'Website sections' },
  heading: { font: `700 26px/1.05 ${DISPLAY}`, use: 'Panels, dialogs, the toolbar' },
  subheading: { font: `700 20px/1.15 ${DISPLAY}`, use: 'Groups inside a panel' },
  label: { font: `600 16px/1.15 ${DISPLAY}`, use: 'Plans on the board' },
  lead: { font: `500 21px/1.4 ${BODY}`, use: 'Introductions, Add or find' },
  reading: { font: `500 18px/1.55 ${BODY}`, use: 'Website text' },
  body: { font: `500 16px/1.5 ${BODY}`, use: 'Notes beside website text' },
  control: { font: `500 15px/1.4 ${BODY}`, use: 'Everything in the app' },
  small: { font: `500 14px/1.4 ${BODY}`, use: 'Field labels, status' },
  caption: { font: `500 13px/1.3 ${BODY}`, use: 'Cards in the hours view' },
};

export const SPACE = [4, 8, 12, 16, 24, 32, 48, 64];
export const RADIUS = { small: 4, large: 8 };

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const paletteCss = (name: PaletteName) => `${Object.entries(PALETTES[name]).map(([k, v]) => `--${kebab(k)}:${v}`).join(';')};color-scheme:${name === 'dark' ? 'dark' : 'light'}`;

/** The same tokens as CSS variables. Without a data-theme attribute the page follows the device; with one, any part of a page can differ. */
export function tokensCss(): string {
  const fixed = [
    `--font-display:${DISPLAY}`, `--font-body:${BODY}`, '--font-code:ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    ...Object.entries(TYPE).map(([k, v]) => `--type-${k}:${v.font}`),
    ...SPACE.map((px, i) => `--space-${i + 1}:${px}px`),
    ...Object.entries(RADIUS).map(([k, px]) => `--radius-${k}:${px}px`),
  ].join(';');
  return [
    `:root{${fixed}}`,
    `:root,[data-theme="light"]{${paletteCss('light')}}`,
    `@media (prefers-color-scheme:dark){:root:not([data-theme]){${paletteCss('dark')}}}`,
    `[data-theme="dark"]{${paletteCss('dark')}}`,
    `[data-theme="eink"]{${paletteCss('eink')}}`,
  ].join('\n');
}
