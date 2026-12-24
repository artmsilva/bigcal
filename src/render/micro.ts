import { MIN_PER_DAY, transitionOn } from '../core/dates';
import type { DayCell, Item, Scene } from '../layout/scene';
import { body, box, diagonals, display, hline, label, type Ctx } from './draw';
import { onScreen } from './mid';
import { drawBadges, drawBand, drawCells, drawMonthHead, drawTints, drawYears, isPast, outline, shortTime, type DrawOptions } from './renderer';
import { mix, paintFor } from './theme';

/** Hours between lines, wide enough apart to read. */
export const hourStep = (hourPx: number) => [1, 2, 3, 6, 12].find((n) => n * hourPx >= 15) ?? 12;

export function drawMicro(ctx: Ctx, scene: Scene, o: DrawOptions) {
  drawYears(ctx, scene, o);
  for (const m of scene.months) if (onScreen(m, scene)) drawMonthHead(ctx, m, o, !scene.years.length, false);
  const cells = scene.cells.filter((c) => onScreen(c, scene));
  drawCells(ctx, cells, o);
  drawTints(ctx, scene, o);
  for (const c of cells) drawHours(ctx, c, o);
  for (const item of scene.items) {
    if (item.kind !== 'hour') drawBand(ctx, item, scene, o);
    else if (onScreen(item, scene) && !o.skip?.(item)) drawHourBlock(ctx, item, o);
  }
  for (const c of cells) if (c.day === o.today) {
    const y = c.hours!.y + (o.nowMin / MIN_PER_DAY) * c.hours!.h;
    box(ctx, { x: c.x, y: y - 1, w: c.w, h: 2 }, o.theme.now);
    box(ctx, { x: c.x, y: y - 4, w: 4, h: 8 }, o.theme.now);
  }
  drawBadges(ctx, scene, o);
}

function drawHours(ctx: Ctx, c: DayCell, o: DrawOptions) {
  const h = c.hours!;
  const { theme } = o;
  const px = h.h / 24;
  hline(ctx, c.x, h.y, c.w, theme.strongRule);
  const change = transitionOn(c.day, o.tz);
  if (change) {
    const r = { x: c.x + 1, y: h.y + (change.startMin / 60) * px, w: c.w - 2, h: ((change.endMin - change.startMin) / 60) * px };
    diagonals(ctx, r, theme.strongRule, 6);
    if (r.h >= 11) {
      const text = change.kind === 'skipped' ? 'Clocks go forward' : 'Clocks go back, this hour repeats';
      ctx.font = body(10, 500);
      box(ctx, { x: c.x + h.gutter + 4, y: r.y + 1, w: Math.min(r.w - h.gutter - 8, ctx.measureText(text).width + 6), h: r.h - 2 }, theme.sheet);
      label(ctx, text, c.x + h.gutter + 7, r.y + r.h / 2 + 1, { font: ctx.font, color: theme.soft, base: 'middle', width: r.w - h.gutter - 14 });
    }
  }
  const step = hourStep(px);
  for (let i = step; i < 24; i += step) {
    const y = h.y + i * px;
    if (theme.name === 'eink') {
      ctx.setLineDash([1, 3]);
      ctx.strokeStyle = theme.rule;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(c.x + h.gutter, Math.round(y) + 0.5);
      ctx.lineTo(c.x + c.w, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    } else hline(ctx, c.x + h.gutter, y, c.w - h.gutter, theme.rule);
    if (h.labels !== null) label(ctx, shortTime(i * 60), c.x + h.labels - 5, y, { font: display(Math.min(13, px * step * 0.8), 500), color: theme.soft, align: 'right', base: 'middle' });
    if (px >= 44) hline(ctx, c.x + h.gutter, y + px / 2, c.w - h.gutter, mix(theme.rule, theme.sheet, 0.5));
  }
}

function drawHourBlock(ctx: Ctx, item: Item, o: DrawOptions) {
  const { theme } = o;
  const paint = paintFor(item.occ.block, o.layers, theme);
  ctx.globalAlpha = o.faint?.has(item.occ.block.id) ? 0.25 : isPast(item, o.today) && theme.name !== 'eink' ? 0.65 : 1;
  const eink = theme.name === 'eink';
  box(ctx, item, eink ? theme.sheet : mix(paint.fill, theme.sheet, 0.2));
  if (eink) {
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = 1;
    ctx.strokeRect(item.x + 0.5, item.y + 0.5, item.w - 1, item.h - 1);
  }
  box(ctx, { x: item.x, y: item.y, w: Math.min(4, item.w), h: item.h }, paint.fill);
  const px = Math.min(14, Math.max(10, item.h * 0.8));
  const x = item.x + 7;
  const w = item.w - 10;
  if (item.h < 26) {
    label(ctx, `${shortTime(item.occ.startMin)} ${item.occ.block.title}`, x, item.y + item.h / 2 + 0.5, { font: display(px, 600), color: theme.ink, base: 'middle', width: w });
  } else {
    label(ctx, item.occ.block.title, x, item.y + 13, { font: display(14, 600), color: theme.ink, width: w });
    label(ctx, `${shortTime(item.occ.startMin)} to ${shortTime(item.occ.endMin % MIN_PER_DAY)}`, x, item.y + 26, { font: display(12, 500), color: eink ? theme.ink : theme.soft, width: w });
  }
  ctx.globalAlpha = 1;
  if (o.selected?.has(item.occ.block.id)) outline(ctx, item, theme);
}

/** Keeps the date at the top of the screen while its cell is scrolled part-way through the hours. */
export function drawPinned(ctx: Ctx, scene: Scene, o: DrawOptions) {
  if (scene.lod !== 'micro') return;
  for (const c of scene.cells) {
    if (c.y + c.headH > 4 || c.y + c.h < 60 || c.x > scene.size.w || c.x + c.w < 0) continue;
    const head = { ...c, y: 0, h: 26, headH: 26 };
    drawCells(ctx, [head], o);
  }
}
