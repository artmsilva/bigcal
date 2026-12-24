import type { Scene } from '../layout/scene';
import type { Ctx } from './draw';
import { drawBadges, drawBand, drawCells, drawMonthHead, drawTints, drawYears, type DrawOptions } from './renderer';

export const onScreen = (r: { x: number; y: number; w: number; h: number }, s: Scene) =>
  r.x < s.size.w && r.x + r.w > 0 && r.y < s.size.h && r.y + r.h > 0;

/** Month grids with spans, milestones and one-line badges for timed blocks. */
export function drawMid(ctx: Ctx, scene: Scene, o: DrawOptions) {
  drawYears(ctx, scene, o);
  for (const m of scene.months) if (onScreen(m, scene)) drawMonthHead(ctx, m, o, !scene.years.length);
  drawCells(ctx, scene.cells.filter((c) => onScreen(c, scene)), o);
  drawTints(ctx, scene, o);
  for (const item of scene.items) drawBand(ctx, item, scene, o);
  drawBadges(ctx, scene, o);
}
