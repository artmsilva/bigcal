import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { utcToLocal } from '../src/core/dates';
import type { Block, Frame, Layer } from '../src/core/types';
import { OccIndex } from '../src/layout/occurrences';
import { fixedScene, type FixedView } from '../src/layout/scene';
import type { Ctx } from '../src/render/draw';
import { drawScene } from '../src/render/renderer';
import { THEMES } from '../src/render/theme';
import { encodeGray } from './png';

/** Screen sizes and file limits as listed by https://trmnl.com/api/models. `scale` keeps type readable on denser panels. */
export const DEVICES = {
  og: { w: 800, h: 480, bits: 1, limit: 90000, scale: 1 },
  x: { w: 1872, h: 1404, bits: 4, limit: 750000, scale: 1.8 },
} as const;

export interface SnapshotRequest { view: FixedView; device: keyof typeof DEVICES; bits?: 1 | 2 | 4; tz: string; weekStart: number; now?: number }
export interface SnapshotData { blocks: Block[]; layers: Layer[]; frames: Frame[] }

let fontsLoaded = false;
export function loadFonts(dir: string) {
  if (fontsLoaded) return;
  for (const f of readdirSync(dir)) {
    const m = /^(barlow(?:-condensed)?)-(?:latin|latin-ext)-\d+-normal\.woff2$/.exec(f);
    if (m) GlobalFonts.registerFromPath(join(dir, f), m[1] === 'barlow' ? 'Barlow' : 'Barlow Condensed');
  }
  fontsLoaded = true;
}

/** Draws the public layers with the same renderer the app uses. */
export function renderSnapshot(data: SnapshotData, req: SnapshotRequest): Buffer {
  const device = DEVICES[req.device];
  const bits = req.bits ?? device.bits;
  const now = utcToLocal(req.now ?? Date.now(), req.tz);
  const layers = data.layers.filter((l) => l.private === false).sort((a, b) => a.order - b.order);
  const open = new Set(layers.map((l) => l.id));
  const size = { w: device.w / device.scale, h: device.h / device.scale };
  const scene = fixedScene(req.view, now.day, size, {
    index: new OccIndex(data.blocks, data.frames, req.tz, (id) => open.has(id)),
    layers, frames: data.frames, weekStart: req.weekStart, today: now.day, nowMin: now.min, packs: new Map(),
  });
  const canvas = createCanvas(device.w, device.h);
  const ctx = canvas.getContext('2d');
  ctx.scale(device.scale, device.scale);
  drawScene(ctx as unknown as Ctx, scene, {
    theme: THEMES.eink, layers: new Map(layers.map((l) => [l.id, l])), today: now.day, nowMin: now.min, tz: req.tz, weekStart: req.weekStart,
  });
  const png = encodeGray(ctx.getImageData(0, 0, device.w, device.h).data, device.w, device.h, bits);
  if (png.length > device.limit) throw new Error(`The image is ${png.length} bytes, over the ${device.limit} this display accepts. Try fewer layers or --bits 1.`);
  return png;
}
