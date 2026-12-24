import { defineConfig } from 'vite';
import { design } from './src/design/vite.ts';

export default defineConfig({
  // Relative, so the same build works at a plain address and under Home Assistant's sidebar path.
  base: './',
  plugins: [design()],
  build: { target: 'es2022', rollupOptions: { input: ['index.html', 'kiosk.html'] } },
  server: { proxy: { '/api': { target: 'http://localhost:8377', ws: true }, '/snapshot': 'http://localhost:8377' } },
});
