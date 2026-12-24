import type { Block, Layer } from '../core/types';
import { PALETTES, type Palette, type PaletteName } from '../design/tokens';

export { BODY, DISPLAY } from '../design/tokens';

/** `pastMix` is how much colour is left in what is over. */
export interface Theme extends Palette { name: PaletteName; pastMix: number }

export const THEMES: Record<PaletteName, Theme> = {
  light: { name: 'light', ...PALETTES.light, pastMix: 0.38 },
  dark: { name: 'dark', ...PALETTES.dark, pastMix: 0.38 },
  eink: { name: 'eink', ...PALETTES.eink, pastMix: 1 },
};

export type Pattern = 'solid' | 'outline' | 'hatch' | 'dots';
const PATTERNS: Pattern[] = ['solid', 'outline', 'hatch', 'dots'];

export interface Paint { fill: string; text: string; pattern: Pattern }

export function paintFor(block: Block, layers: Map<string, Layer>, theme: Theme): Paint {
  const layer = layers.get(block.layerId);
  if (theme.name === 'eink') {
    const pattern = PATTERNS[(layer?.order ?? 0) % PATTERNS.length];
    return { fill: theme.ink, text: pattern === 'solid' ? theme.sheet : theme.ink, pattern };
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
export const readableOn = (hex: string) => (luminance(hex) > 0.3 ? PALETTES.light.ink : PALETTES.eink.sheet);

/** `amount` of `a` over `b`. */
export function mix(a: string, b: string, amount: number): string {
  const x = channels(a), y = channels(b);
  return '#' + x.map((v, i) => Math.round(v * amount + y[i] * (1 - amount)).toString(16).padStart(2, '0')).join('');
}
