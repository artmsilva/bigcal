/** screen = world * zoom + pan */
export interface Camera { panX: number; panY: number; zoom: number }
export interface Size { w: number; h: number }
export interface Rect { x: number; y: number; w: number; h: number }

export const MIN_ZOOM = 0.03;
export const MAX_ZOOM = 8;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clampZoom = (z: number) => clamp(z, MIN_ZOOM, MAX_ZOOM);

export const toScreen = (c: Camera, x: number, y: number) => ({ x: x * c.zoom + c.panX, y: y * c.zoom + c.panY });
export const toWorld = (c: Camera, x: number, y: number) => ({ x: (x - c.panX) / c.zoom, y: (y - c.panY) / c.zoom });

/** The camera at `zoom` that puts world point (wx, wy) under screen point (sx, sy). */
export const cameraAt = (wx: number, wy: number, sx: number, sy: number, zoom: number): Camera =>
  ({ zoom, panX: sx - wx * zoom, panY: sy - wy * zoom });

export function zoomAt(c: Camera, sx: number, sy: number, zoom: number): Camera {
  const w = toWorld(c, sx, sy);
  return cameraAt(w.x, w.y, sx, sy, clampZoom(zoom));
}

/** World rectangle on screen, grown by `overscan` screens on every side. */
export function visibleWorld(c: Camera, size: Size, overscan = 0): Rect {
  const a = toWorld(c, -size.w * overscan, -size.h * overscan);
  return { x: a.x, y: a.y, w: (size.w * (1 + 2 * overscan)) / c.zoom, h: (size.h * (1 + 2 * overscan)) / c.zoom };
}
