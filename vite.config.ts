import { defineConfig } from 'vite';

export default defineConfig({
  // Relative, so the same build works at a plain address and under Home Assistant's sidebar path.
  base: './',
  build: { target: 'es2022', rollupOptions: { input: ['index.html', 'kiosk.html'] } },
  server: { proxy: { '/api': { target: 'http://localhost:8377', ws: true }, '/snapshot': 'http://localhost:8377' } },
});
