import { build } from 'esbuild';
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';

rmSync('dist-server', { recursive: true, force: true });
await build({
  entryPoints: { main: 'server/main.ts', 'snapshot-cli': 'tools/snapshot-cli.ts' },
  outdir: 'dist-server', bundle: true, platform: 'node', format: 'esm', target: 'node22',
  external: ['@napi-rs/canvas'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
});
mkdirSync('dist-server/fonts');
for (const family of ['barlow', 'barlow-condensed']) {
  const dir = `node_modules/@fontsource/${family}/files`;
  for (const f of readdirSync(dir)) if (/-(latin|latin-ext)-(400|500|600|700)-normal\.woff2$/.test(f)) cpSync(`${dir}/${f}`, `dist-server/fonts/${f}`);
  cpSync(`node_modules/@fontsource/${family}/LICENSE`, `dist-server/fonts/LICENSE-${family}`);
}
