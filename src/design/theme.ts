import { PALETTES, type PaletteName } from './tokens';

/** Fixes the page to one theme, or with null lets it follow the device again. */
export function setTheme(name: PaletteName | null) {
  const root = document.documentElement;
  if (name) root.dataset.theme = name;
  else delete root.dataset.theme;
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) m.content = PALETTES[name ?? (m.media.includes('dark') ? 'dark' : 'light')].sheet;
}
