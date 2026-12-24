import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { design } from '../src/design/vite.ts';
import { reference } from './design-system/reference.ts';
import { guide } from './guide.ts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: here('.'),
  // Relative, so it works under github.io/bigcal and at a domain of its own.
  base: './',
  publicDir: false,
  build: { target: 'es2022', outDir: here('../dist-site'), emptyOutDir: true, rollupOptions: { input: ['index.html', 'demo.html', 'guide.html', 'design-system/index.html'].map(here) } },
  plugins: [design(), {
    name: 'bigcal-site',
    transformIndexHtml: { order: 'pre', handler: (html) => reference(html.includes('<!-- guide') ? guide(html) : html) },
    // The picture shown when someone shares a link. It needs an address that never changes.
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'card.png', source: readFileSync(here('../docs/year.png')) }); },
  }],
});
