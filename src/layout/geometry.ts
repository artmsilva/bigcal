import { civilFromDay, daysInMonth, mod, monthIndex, monthOfDay, monthStart, weekday, type MonthIndex } from '../core/dates';
import { MACRO_LIMIT, type LayoutKind } from '../core/lod';
import { cameraAt, clamp, toWorld, type Camera, type Rect, type Size } from '../core/viewport';
import type { DayIndex } from '../core/types';

// World units. Both layouts fill the same year footprint, so a year keeps its place when they swap.
export const CELL_W = 240;
export const CELL_H = 200;
export const MONTH_GAP_X = 80;
export const MONTH_GAP_Y = 60;
export const MONTH_HEAD = 120;
export const MONTH_W = CELL_W * 7;
export const MONTH_PITCH_X = MONTH_W + MONTH_GAP_X;
export const MONTH_PITCH_Y = MONTH_HEAD + CELL_H * 6 + MONTH_GAP_Y;
export const YEAR_W = MONTH_PITCH_X * 4 - MONTH_GAP_X;
export const YEAR_HEAD = 260;
export const YEAR_H = MONTH_PITCH_Y * 3;
export const YEAR_PITCH = YEAR_HEAD + YEAR_H + 200;
const EPOCH_YEAR = 2000;

/** Strips line days up by weekday, so weekends form vertical columns: 31 days + up to 6 of offset. */
export const STRIP_COLS = 37;
export const STRIP_LABEL = 440;
export const STRIP_H = YEAR_H / 12;
export const STRIP_DAY_W = (YEAR_W - STRIP_LABEL) / STRIP_COLS;

export const PHONE_MARGIN = 6;
/**
 * The zoom where strips become month grids. On a phone it drops until a whole week fits across.
 * The shorter side decides, so turning the phone does not swap the layout.
 */
export const macroLimit = (s: Size) => clamp((Math.min(s.w, s.h) - PHONE_MARGIN * 2) / MONTH_W, 0.15, MACRO_LIMIT);

export const yearTop = (y: number) => (y - EPOCH_YEAR) * YEAR_PITCH;
export const yearAt = (wy: number) => EPOCH_YEAR + Math.floor(wy / YEAR_PITCH);
export const yearRect = (y: number): Rect => ({ x: 0, y: yearTop(y), w: YEAR_W, h: YEAR_HEAD + YEAR_H });

export const leadingBlanks = (mi: MonthIndex, weekStart: number) => mod(weekday(monthStart(mi)) - weekStart, 7);

/** Top-left of a month: its strip row, or its grid block including the title. */
export function monthRect(kind: LayoutKind, mi: MonthIndex): Rect {
  const m = mod(mi, 12);
  const top = yearTop(Math.floor(mi / 12)) + YEAR_HEAD;
  if (kind === 'strips') return { x: 0, y: top + m * STRIP_H, w: YEAR_W, h: STRIP_H };
  return {
    x: (m % 4) * MONTH_PITCH_X,
    y: top + Math.floor(m / 4) * MONTH_PITCH_Y,
    w: MONTH_W,
    h: MONTH_HEAD + CELL_H * 6,
  };
}

export function dayRect(kind: LayoutKind, day: DayIndex, weekStart: number): Rect {
  const mi = monthOfDay(day);
  const r = monthRect(kind, mi);
  const i = day - monthStart(mi) + leadingBlanks(mi, weekStart);
  if (kind === 'strips') return { x: STRIP_LABEL + i * STRIP_DAY_W, y: r.y, w: STRIP_DAY_W, h: STRIP_H };
  return { x: r.x + (i % 7) * CELL_W, y: r.y + MONTH_HEAD + Math.floor(i / 7) * CELL_H, w: CELL_W, h: CELL_H };
}

/** Months whose rectangle touches `view`. */
export function monthsIn(kind: LayoutKind, view: Rect): MonthIndex[] {
  const out: MonthIndex[] = [];
  for (let y = yearAt(view.y); y <= yearAt(view.y + view.h); y++) {
    for (let m = 1; m <= 12; m++) {
      const mi = monthIndex(y, m);
      const r = monthRect(kind, mi);
      if (r.x < view.x + view.w && r.x + r.w > view.x && r.y < view.y + view.h && r.y + r.h > view.y) out.push(mi);
    }
  }
  return out;
}

/** A date plus the position inside its cell. Offsets can leave 0..1 when the point is outside every cell. */
export interface Anchor { day: DayIndex; fx: number; fy: number }

/** The nearest date to a world point, whichever layout is showing. */
export function anchorAt(kind: LayoutKind, wx: number, wy: number, weekStart: number): Anchor {
  const year = yearAt(wy);
  const inYear = wy - yearTop(year) - YEAR_HEAD;
  let mi: MonthIndex;
  let i: number;
  if (kind === 'strips') {
    mi = monthIndex(year, clamp(Math.floor(inYear / STRIP_H), 0, 11) + 1);
    i = Math.floor((wx - STRIP_LABEL) / STRIP_DAY_W);
  } else {
    const col = clamp(Math.floor((wx + MONTH_GAP_X / 2) / MONTH_PITCH_X), 0, 3);
    const row = clamp(Math.floor(inYear / MONTH_PITCH_Y), 0, 2);
    mi = monthIndex(year, row * 4 + col + 1);
    const r = monthRect('grid', mi);
    const c = clamp(Math.floor((wx - r.x) / CELL_W), 0, 6);
    const w = clamp(Math.floor((wy - r.y - MONTH_HEAD) / CELL_H), 0, 5);
    i = w * 7 + c;
  }
  const day = monthStart(mi) + clamp(i - leadingBlanks(mi, weekStart), 0, daysInMonth(mi) - 1);
  const cell = dayRect(kind, day, weekStart);
  return { day, fx: (wx - cell.x) / cell.w, fy: (wy - cell.y) / cell.h };
}

/** The day whose cell contains the point, or null in margins and gaps. */
export function dayAt(kind: LayoutKind, wx: number, wy: number, weekStart: number): Anchor | null {
  const a = anchorAt(kind, wx, wy, weekStart);
  return a.fx >= 0 && a.fx < 1 && a.fy >= 0 && a.fy < 1 ? a : null;
}

export function anchorPoint(kind: LayoutKind, a: Anchor, weekStart: number) {
  const r = dayRect(kind, a.day, weekStart);
  return { x: r.x + a.fx * r.w, y: r.y + a.fy * r.h };
}

/** Moves a camera to another layout, keeping the date under (sx, sy) where it is. */
export function switchLayout(c: Camera, from: LayoutKind, to: LayoutKind, sx: number, sy: number, weekStart: number): Camera {
  const w = toWorld(c, sx, sy);
  const a = anchorAt(from, w.x, w.y, weekStart);
  // Over a gap the nearest day is used. Its offset is clamped, or it would point at another month in the new layout.
  const p = anchorPoint(to, { day: a.day, fx: clamp(a.fx, 0, 0.999), fy: clamp(a.fy, 0, 0.999) }, weekStart);
  return cameraAt(p.x, p.y, sx, sy, c.zoom);
}

export function fitRect(r: Rect, size: Size, pad: number, maxZoom: number): Camera {
  const zoom = Math.min((size.w - pad * 2) / r.w, (size.h - pad * 2) / r.h, maxZoom);
  return cameraAt(r.x + r.w / 2, r.y + r.h / 2, size.w / 2, size.h / 2, zoom);
}

export function describeDay(day: DayIndex) {
  const c = civilFromDay(day);
  return { ...c, weekday: weekday(day), month: monthIndex(c.y, c.m) };
}
