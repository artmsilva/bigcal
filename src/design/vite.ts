import type { Plugin } from 'vite';
import { PALETTES, tokensCss } from './tokens.ts';

/** Puts the tokens in the head of every page, so they are there before the first paint. */
export const design = (): Plugin => ({
  name: 'bigcal-design',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { name: 'theme-color', content: PALETTES.light.sheet, media: '(prefers-color-scheme: light)' }, injectTo: 'head-prepend' },
    { tag: 'meta', attrs: { name: 'theme-color', content: PALETTES.dark.sheet, media: '(prefers-color-scheme: dark)' }, injectTo: 'head-prepend' },
    { tag: 'style', children: tokensCss(), injectTo: 'head-prepend' },
  ],
});
