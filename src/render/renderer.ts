import { civilFromDay, isoWeek, MONTHS, mod, WEEKDAYS, weekday } from '../core/dates';
import type { DayIndex, Layer } from '../core/types';
import { isWeekend, type DayCell, type Item, type Scene } from '../layout/scene';
import { box, body, display, hline, label, magnet, plate, swipe, vline, type Ctx } from './draw';
import { drawMacro } from './macro';
import { drawMicro } from './micro';
import { drawMid } from './mid';
import { mix, paintFor, type Paint, type Theme } from './theme';

export interface DrawOptions {
  theme: Theme;
  layers: Map<string, Layer>;
  today: DayIndex;
  nowMin: number;
  tz: string;
  weekStart: number;
  selected?: ReadonlySet<string>;
  /** Blocks being dragged, drawn faintly where they came from. */
  faint?: ReadonlySet<string>;
  /** Items drawn as real elements above the canvas instead. */
  skip?: (item: Item) => boolean;
}

/** Paints a scene. Works on any 2D context, in the browser or on the server. */
export function drawScene(ctx: Ctx, scene: Scene, o: DrawOptions) {
  box(ctx, { x: 0, y: 0, ...scene.size }, o.theme.board);
  const draw = { macro: drawMacro, mid: drawMid, micro: drawMicro }[scene.lod];
  draw(ctx, scene, o);
}

export function drawYears(ctx: Ctx, scene: Scene, o: DrawOptions) {
  for (const y of scene.years) {
    if (y.y > scene.size.h || y.y + y.h < 0) continue;
    label(ctx, String(y.year), y.x, y.y + y.h * 0.86, { font: display(y.h * 0.92, 700), color: o.theme.ink });
  }
}

export function drawMonthHead(ctx: Ctx, m: { mi: number; x: number; y: number; w: number; headH: number }, o: DrawOptions, showYear: boolean, weekdays = true) {
  const size = m.headH * 0.66;
  const weekdayH = weekdays && m.w / 7 > 34 ? Math.min(18, Math.max(11, m.headH * 0.3)) : 0;
  const base = m.y + m.headH - weekdayH - m.headH * 0.1;
  const name = MONTHS[mod(m.mi, 12)];
  label(ctx, name, m.x, base, { font: display(size, 700), color: o.theme.ink });
  if (showYear) label(ctx, String(Math.floor(m.mi / 12)), m.x + m.w, base, { font: display(size, 500), color: o.theme.soft, align: 'right' });
  if (!weekdayH) return;
  const cw = m.w / 7;
  for (let i = 0; i < 7; i++) {
    const wd = (o.weekStart + i) % 7;
    label(ctx, WEEKDAYS[wd].slice(0, cw > 120 ? 9 : 3), m.x + i * cw + 4, m.y + m.headH - (weekdayH < 13 ? 2.5 : 4), {
      font: body(Math.min(14, Math.max(9.5, weekdayH * 0.75)), 600), color: o.theme.soft, width: cw - 6,
    });
  }
}

/** Sheets, weekend shading, day numbers and today's highlight, shared by months and hours. */
export function drawCells(ctx: Ctx, cells: DayCell[], o: DrawOptions) {
  const { theme } = o;
  const visible = cells;
  for (const c of visible) box(ctx, { x: c.x, y: c.y, w: c.w + 0.5, h: c.h + 0.5 }, isWeekend(c.day) ? theme.weekend : theme.sheet);
  for (const c of visible) {
    vline(ctx, c.x, c.y, c.h, theme.rule);
    vline(ctx, c.x + c.w, c.y, c.h, theme.rule);
    hline(ctx, c.x, c.y, c.w, theme.strongRule);
    hline(ctx, c.x, c.y + c.h, c.w, theme.strongRule);
    const { d, m } = civilFromDay(c.day);
    const px = Math.min(18, c.headH * 0.82);
    const isToday = c.day === o.today;
    const micro = c.hours !== null;
    const text = micro ? `${WEEKDAYS[weekday(c.day)].slice(0, 3)} ${d} ${MONTHS[m - 1].slice(0, 3)}` : String(d);
    ctx.font = display(px, isToday ? 700 : 600);
    if (isToday) swipe(ctx, { x: c.x + 2, y: c.y + 2, w: ctx.measureText(text).width + 6, h: c.headH - 3 }, theme);
    label(ctx, text, c.x + 5, c.y + c.headH / 2 + 1, {
      font: ctx.font, base: 'middle', color: isToday ? theme.markerInk : c.day < o.today && theme.name !== 'eink' ? theme.soft : theme.ink,
    });
    if (weekday(c.day) === 1 && c.w > 90 && !micro) {
      label(ctx, `wk ${isoWeek(c.day)}`, c.x + 28, c.y + c.headH / 2 + 1, { font: body(Math.min(10, px * 0.7), 400), color: theme.soft, base: 'middle' });
    }
  }
}

export function drawTints(ctx: Ctx, scene: Scene, o: DrawOptions) {
  for (const t of scene.tints) {
    if (o.theme.name !== 'eink') {
      ctx.globalAlpha = 0.07;
      box(ctx, t, o.theme.ink);
      ctx.globalAlpha = 1;
    }
    box(ctx, { x: t.x, y: t.y, w: t.w, h: 2 }, o.theme.ink);
    // In strips the title shares a line with the day numbers, so it gets a clear patch.
    if (t.tab && scene.lod === 'macro') {
      ctx.font = display(Math.min(14, t.tab.h * 0.8), 600);
      box(ctx, { x: t.tab.x, y: t.tab.y + 2, w: Math.min(t.tab.w, ctx.measureText(t.frame.title).width + 6), h: t.tab.h - 2 }, o.theme.sheet);
    }
    if (!t.tab) continue;
    // A "+N" in the same line covers the title, so the title stops before it.
    const { tab } = t;
    const end = Math.min(tab.x + tab.w, ...scene.badges.filter((b) => b.x + b.w > tab.x && b.y < tab.y + tab.h && b.y + b.h > tab.y).map((b) => b.x));
    label(ctx, t.frame.title, tab.x + 2, tab.y + tab.h / 2 + 1, { font: display(Math.min(14, tab.h * 0.8), 600), color: o.theme.ink, base: 'middle', width: end - tab.x - 4 });
  }
}

export function drawBadges(ctx: Ctx, scene: Scene, o: DrawOptions) {
  for (const b of scene.badges) {
    const text = `+${b.hidden.length}`;
    const px = Math.min(13, b.h * 0.85);
    ctx.beginPath();
    ctx.roundRect(b.x, b.y + 1, b.w, b.h - 1, 2);
    ctx.fillStyle = o.theme.ink;
    ctx.fill();
    label(ctx, text, b.x + b.w / 2, b.y + b.h / 2 + 1, { font: display(px, 700), color: o.theme.sheet, align: 'center', base: 'middle' });
  }
}

export const isPast = (item: Item, today: DayIndex) => item.occ.end <= today;

/** What is over fades towards the paper but keeps readable type. */
const pastPaint = (p: Paint, theme: Theme): Paint => ({ ...p, fill: mix(p.fill, theme.sheet, theme.pastMix), text: theme.name === 'dark' ? theme.ink : mix(theme.ink, theme.sheet, 0.9) });

/** A band across days, or a single-day chip. */
export function drawBand(ctx: Ctx, item: Item, scene: Scene, o: DrawOptions) {
  const { occ } = item;
  const { theme } = o;
  if (item.x > scene.size.w || item.x + item.w < 0 || item.y > scene.size.h || item.y + item.h < 0) return;
  const past = isPast(item, o.today) && theme.name !== 'eink';
  const paint = past ? pastPaint(paintFor(occ.block, o.layers, theme), theme) : paintFor(occ.block, o.layers, theme);
  const ink = past ? theme.soft : theme.ink;
  ctx.globalAlpha = o.faint?.has(occ.block.id) ? 0.25 : 1;
  const px = Math.min(scene.fixed ? 24 : 14, item.h * (theme.name === 'eink' || item.h < 13 ? 0.95 : 0.85));
  // White type on black spreads when reduced to one bit, so it is set lighter.
  const font = display(px, theme.name === 'eink' && paint.pattern === 'solid' && !occ.timed && item.h >= 15 ? 500 : 600);
  // The title stays in view while the start of a long band is off to the left.
  const left = Math.max(item.x, 0) + Math.min(6, item.h * 0.3);
  const room = item.x + item.w - left - 4;
  const mid = item.y + item.h / 2 + 0.5;
  const readable = px >= (theme.name === 'eink' ? 8 : 8.5);
  const right = item.labelRight ?? item.x + item.w;

  if (occ.frame) {
    magnet(ctx, item, { fill: theme.ink, text: theme.sheet, pattern: 'solid' }, item.openStart, item.openEnd);
    if (readable) label(ctx, `${occ.block.title} (${occ.frame.count})`, left, mid, { font, color: theme.sheet, base: 'middle', width: room });
  } else if (occ.block.kind === 'milestone') {
    const r = Math.min(item.h / 2, 7);
    const cx = item.x + r + 1;
    ctx.beginPath();
    ctx.moveTo(cx, item.y + item.h / 2 - r);
    ctx.lineTo(cx + r, item.y + item.h / 2);
    ctx.lineTo(cx, item.y + item.h / 2 + r);
    ctx.lineTo(cx - r, item.y + item.h / 2);
    ctx.closePath();
    ctx.fillStyle = paint.fill;
    ctx.fill();
    if (readable) label(ctx, occ.block.title, cx + r + 3, mid, { font: display(px, 700), color: ink, base: 'middle', width: right - cx - r - 4 });
  } else if (item.kind === 'chip' || occ.block.kind === 'task') {
    const done = !!occ.block.checklist?.length && occ.block.checklist.every((c) => c.done);
    let x = item.x + 2;
    if (occ.block.kind === 'task') {
      const s = Math.min(9, item.h - 4);
      ctx.strokeStyle = paint.fill;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 1, mid - s / 2, s, s);
      if (done) box(ctx, { x: x + 3, y: mid - s / 2 + 2, w: s - 4, h: s - 4 }, paint.fill);
      x += s + 5;
    } else {
      box(ctx, { x, y: item.y + 1, w: 3, h: item.h - 2 }, paint.fill);
      x += 6;
    }
    if (readable) {
      const time = occ.timed ? `${shortTime(occ.startMin)} ` : '';
      label(ctx, time + occ.block.title, x, mid, { font, color: ink, base: 'middle', width: right - x - 1 });
    }
  } else {
    magnet(ctx, item, paint, item.openStart, item.openEnd);
    ctx.font = font;
    if (readable) {
      const t = label(ctx, occ.block.title, left, mid, { font, color: 'rgba(0,0,0,0)', base: 'middle', width: room });
      if (t) {
        const small = theme.name === 'eink' && px < 14;
        plate(ctx, paint, t, font, left, item.y, item.h, small);
        label(ctx, t, left, mid, { font, color: small ? theme.ink : paint.text, base: 'middle' });
      }
    }
  }
  ctx.globalAlpha = 1;
  if (o.selected?.has(occ.block.id)) outline(ctx, item, o.theme);
}

export function outline(ctx: Ctx, r: { x: number; y: number; w: number; h: number }, theme: Theme) {
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(r.x - 1.5, r.y - 1.5, r.w + 3, r.h + 3, 4);
  ctx.stroke();
}

export function shortTime(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''}${h < 12 ? 'a' : 'p'}`;
}
