import type { Rect } from '../core/viewport';
import { PALETTES } from '../design/tokens';
import { BODY, DISPLAY, type Paint, type Theme } from './theme';

/** The parts of a 2D context both browsers and the server's canvas provide. */
export type Ctx = Pick<CanvasRenderingContext2D,
  'save' | 'restore' | 'beginPath' | 'rect' | 'clip' | 'fill' | 'stroke' | 'moveTo' | 'lineTo' | 'arc' | 'closePath' |
  'fillRect' | 'strokeRect' | 'fillText' | 'measureText' | 'roundRect' | 'setLineDash' |
  'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textAlign' | 'textBaseline' | 'globalAlpha'>;

export const display = (px: number, weight = 600) => `${weight} ${px.toFixed(1)}px ${DISPLAY}`;
export const body = (px: number, weight = 500) => `${weight} ${px.toFixed(1)}px ${BODY}`;

const fits = new Map<string, string>();
/** Shortens text to a width. Returns '' when not even three letters fit. */
export function fit(ctx: Ctx, text: string, width: number): string {
  if (width < 8 || !text) return '';
  const key = `${ctx.font}|${Math.floor(width)}|${text}`;
  let out = fits.get(key);
  if (out === undefined) {
    out = text;
    if (ctx.measureText(text).width > width) {
      let lo = 0;
      let hi = text.length;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ctx.measureText(text.slice(0, mid).trimEnd() + '…').width <= width) lo = mid;
        else hi = mid - 1;
      }
      out = lo < 3 ? '' : text.slice(0, lo).trimEnd() + '…';
    }
    if (fits.size > 20000) fits.clear();
    fits.set(key, out);
  }
  return out;
}

/** Font loading changes every measurement. */
export const clearTextCache = () => fits.clear();

export function label(ctx: Ctx, text: string, x: number, y: number, o: { font: string; color: string; align?: CanvasTextAlign; base?: CanvasTextBaseline; width?: number }): string {
  ctx.font = o.font;
  const t = o.width === undefined ? text : fit(ctx, text, o.width);
  if (!t) return '';
  ctx.fillStyle = o.color;
  ctx.textAlign = o.align ?? 'left';
  ctx.textBaseline = o.base ?? 'alphabetic';
  ctx.fillText(t, x, y);
  return t;
}

export function box(ctx: Ctx, r: Rect, fill: string) {
  ctx.fillStyle = fill;
  ctx.fillRect(r.x, r.y, r.w, r.h);
}

/** A one-pixel line on whole pixels, so grids stay even. */
export function hline(ctx: Ctx, x: number, y: number, w: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(x, Math.round(y), w, 1);
}
export function vline(ctx: Ctx, x: number, y: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), y, 1, h);
}

export function diagonals(ctx: Ctx, r: Rect, color: string, gap: number, width = 1) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.beginPath();
  for (let x = r.x - r.h; x < r.x + r.w; x += gap) {
    ctx.moveTo(x, r.y + r.h);
    ctx.lineTo(x + r.h, r.y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.restore();
}

/** A strip like a planner magnet: rounded where the block really ends, cut square where it carries on. */
export function magnet(ctx: Ctx, r: Rect, p: Paint, openStart: boolean, openEnd: boolean) {
  const k = Math.min(3, r.h / 3, r.w / 2);
  const radii = [openStart ? 0 : k, openEnd ? 0 : k, openEnd ? 0 : k, openStart ? 0 : k];
  const path = (inset: number) => {
    ctx.beginPath();
    ctx.roundRect(r.x + inset, r.y + inset, Math.max(0.5, r.w - inset * 2), Math.max(0.5, r.h - inset * 2), radii);
  };
  if (p.pattern === 'solid') {
    // Corners cannot be seen on bands this thin, and plain boxes draw much faster.
    if (r.h < 5) return box(ctx, r, p.fill);
    path(0);
    ctx.fillStyle = p.fill;
    ctx.fill();
    return;
  }
  path(0);
  ctx.fillStyle = PALETTES.eink.sheet;
  ctx.fill();
  if (p.pattern === 'hatch') diagonals(ctx, r, p.fill, 5);
  if (p.pattern === 'dots') {
    ctx.fillStyle = p.fill;
    for (let y = r.y + 2; y < r.y + r.h - 1; y += 4) for (let x = r.x + 2 + ((Math.round((y - r.y) / 4) % 2) * 2); x < r.x + r.w - 1; x += 4) ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  path(0.5);
  ctx.strokeStyle = p.fill;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Text on a patterned strip needs a clear plate behind it. */
export function plate(ctx: Ctx, p: Paint, text: string, font: string, x: number, y: number, h: number, force = false) {
  if (!force && p.pattern !== 'hatch' && p.pattern !== 'dots') return;
  ctx.font = font;
  ctx.fillStyle = PALETTES.eink.sheet;
  ctx.fillRect(x - 2, y + 1, ctx.measureText(text).width + 4, h - 2);
}

/** A highlighter swipe: slightly slanted, slightly past the edges. */
export function swipe(ctx: Ctx, r: Rect, theme: Theme) {
  if (theme.name === 'eink') return box(ctx, r, theme.marker);
  const lean = Math.min(4, r.h * 0.2);
  ctx.beginPath();
  ctx.moveTo(r.x + lean, r.y);
  ctx.lineTo(r.x + r.w + lean, r.y);
  ctx.lineTo(r.x + r.w - lean / 2, r.y + r.h);
  ctx.lineTo(r.x - lean / 2, r.y + r.h);
  ctx.closePath();
  ctx.fillStyle = theme.marker;
  ctx.fill();
}
