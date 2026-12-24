import { civilFromDay, daysInMonth, MONTHS, mod, monthStart } from '../core/dates';
import { isWeekend, type Scene } from '../layout/scene';
import { box, display, hline, label, swipe, vline, type Ctx } from './draw';
import { drawBadges, drawBand, drawTints, drawYears, type DrawOptions } from './renderer';

/** Year strips: a row per month, a swimlane per layer. */
export function drawMacro(ctx: Ctx, scene: Scene, o: DrawOptions) {
  const { theme } = o;
  drawYears(ctx, scene, o);
  for (const row of scene.rows) {
    const first = monthStart(row.mi);
    const n = daysInMonth(row.mi);
    const days = { x: row.x0, y: row.y, w: n * row.dayW, h: row.h };
    box(ctx, days, theme.sheet);
    for (let i = 0; i < n; i++) {
      if (isWeekend(first + i)) box(ctx, { x: row.x0 + i * row.dayW, y: row.y, w: row.dayW, h: row.h }, theme.weekend);
      if (row.dayW > 12 && theme.name !== 'eink') vline(ctx, row.x0 + i * row.dayW, row.y, row.h, theme.rule);
    }
    if (o.today >= first && o.today < first + n && theme.name !== 'eink') swipe(ctx, { x: row.x0 + (o.today - first) * row.dayW, y: row.y, w: row.dayW, h: row.h }, theme);
    hline(ctx, days.x, row.y, days.w, theme.strongRule);
    if (row.h > 30 && theme.name !== 'eink') for (const l of row.lanes.slice(1)) hline(ctx, days.x, l.y - 1, days.w, theme.rule);

    // On a phone the names would shrink to nothing, so they stop at the smallest readable size.
    const size = Math.max(Math.min(row.h * 0.5, row.labelW / 4.4), row.labelW >= 18 && row.h >= 12 ? 10 : 0);
    if (size >= 6) {
      const name = MONTHS[mod(row.mi, 12)];
      const past = first + n <= o.today;
      label(ctx, size < 13 ? name.slice(0, 3) : name, row.x, row.y + row.h / 2, { font: display(size, 700), color: past ? theme.soft : theme.ink, base: 'middle' });
    }
    if (row.headH) {
      for (let i = 0; i < n; i++) {
        const day = first + i;
        const isToday = day === o.today;
        const x = row.x0 + i * row.dayW;
        if (isToday && theme.name === 'eink') box(ctx, { x, y: row.y, w: row.dayW, h: row.headH }, theme.marker);
        label(ctx, String(civilFromDay(day).d), x + row.dayW / 2, row.y + row.headH / 2 + 1, {
          font: display(Math.min(11.5, row.dayW * 0.6), isToday ? 700 : 500), align: 'center', base: 'middle', color: isToday ? theme.markerInk : theme.soft,
        });
      }
    }
  }
  drawTints(ctx, scene, o);
  for (const item of scene.items) drawBand(ctx, item, scene, o);
  for (const m of scene.marks) {
    if (m.x < 0 || m.x > scene.size.w) continue;
    box(ctx, { x: m.x - m.r, y: m.y - m.r, w: m.r * 2, h: m.r * 2 }, theme.name === 'eink' ? theme.ink : o.layers.get(m.layerId)?.color ?? theme.ink);
  }
  drawBadges(ctx, scene, o);
}
