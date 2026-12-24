// Draws the home screen and Dock icons in public/. Run it after changing app-icon.svg, and commit the result.
import { writeFileSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const svg = await loadImage('tools/app-icon.svg');
for (const [name, size] of [['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) {
  const canvas = createCanvas(size, size);
  canvas.getContext('2d').drawImage(svg, 0, 0, size, size);
  writeFileSync(`public/${name}.png`, canvas.toBuffer('image/png'));
}
