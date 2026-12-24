import type { Block, Layer } from '../core/types';

export interface Theme {
  name: 'light' | 'dark' | 'eink';
  board: string; sheet: string; weekend: string; rule: string; strongRule: string;
  ink: string; soft: string;
  /** Today is swiped with a highlighter pen. */
  marker: string; markerInk: string;
  now: string;
  /** How much colour is left in what is over. */
  pastMix: number;
}

export const THEMES: Record<Theme['name'], Theme> = {
  light: {
    name: 'light', board: '#dfe6ea', sheet: '#fafcfc', weekend: '#edf2f4', rule: '#d3dce1', strongRule: '#9fb0ba',
    ink: '#14242f', soft: '#566b78', marker: '#ffe14d', markerInk: '#14242f', now: '#d3273e', pastMix: 0.38,
  },
  dark: {
    name: 'dark', board: '#0d1820', sheet: '#162630', weekend: '#112029', rule: '#263b48', strongRule: '#47606f',
    ink: '#e6eef2', soft: '#93a9b6', marker: '#ffe14d', markerInk: '#14242f', now: '#ff6b7c', pastMix: 0.38,
  },
  // Pure black and white, so nothing depends on how a panel dithers grey.
  eink: {
    name: 'eink', board: '#ffffff', sheet: '#ffffff', weekend: '#ffffff', rule: '#000000', strongRule: '#000000',
    ink: '#000000', soft: '#000000', marker: '#000000', markerInk: '#ffffff', now: '#000000', pastMix: 1,
  },
};

export const DISPLAY = '"Barlow Condensed", "Arial Narrow", sans-serif';
export const BODY = '"Barlow", system-ui, sans-serif';

export type Pattern = 'solid' | 'outline' | 'hatch' | 'dots';
const PATTERNS: Pattern[] = ['solid', 'outline', 'hatch', 'dots'];

export interface Paint { fill: string; text: string; pattern: Pattern }

export function paintFor(block: Block, layers: Map<string, Layer>, theme: Theme): Paint {
  const layer = layers.get(block.layerId);
  if (theme.name === 'eink') {
    const pattern = PATTERNS[(layer?.order ?? 0) % PATTERNS.length];
    return { fill: '#000000', text: pattern === 'solid' ? '#ffffff' : '#000000', pattern };
  }
  const fill = safeColor(block.color) ?? safeColor(layer?.color) ?? theme.soft;
  return { fill, text: readableOn(fill), pattern: 'solid' };
}

export const safeColor = (c: string | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : null);

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const readableOn = (hex: string) => (luminance(hex) > 0.3 ? '#14242f' : '#ffffff');

/** `amount` of `a` over `b`. */
export function mix(a: string, b: string, amount: number): string {
  const x = channels(a), y = channels(b);
  return '#' + x.map((v, i) => Math.round(v * amount + y[i] * (1 - amount)).toString(16).padStart(2, '0')).join('');
}
