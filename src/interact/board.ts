import { monthOfDay, mod, MONTHS, civilFromDay, systemZone, utcToLocal } from '../core/dates';
import { layoutFor, MACRO_LIMIT, type LayoutKind } from '../core/lod';
import { cameraAt, clamp, clampZoom, toWorld, zoomAt, type Camera, type Size } from '../core/viewport';
import type { Block, DayIndex, Frame, Layer } from '../core/types';
import { anchorAt, anchorPoint, CELL_H, CELL_W, dayRect, fitRect, macroLimit, MONTH_W, monthRect, PHONE_MARGIN, switchLayout, YEAR_PITCH, YEAR_W, yearAt, yearRect } from '../layout/geometry';
import { OccIndex } from '../layout/occurrences';
import type { Env } from '../layout/scene';
import type { ViewState } from '../store/db';
import type { Store } from '../store/store';

export const DEFAULT_VIEW: ViewState = { id: 'main', panX: 0, panY: 0, zoom: 0, hiddenLayers: [], tz: null, weekStart: 1, theme: 'auto' };
const YEAR_ZOOM_CAP = 0.24;
const PHONE = 600;

/**
 * What the board is looking at. Knows nothing of the DOM beyond timers.
 * Events: "camera", "view" (layers, zone, theme), "select", and "before-layout" just before the layouts swap.
 */
export class Board extends EventTarget {
  camera: Camera = { panX: 0, panY: 0, zoom: 0.2 };
  size: Size = { w: 1, h: 1 };
  view: ViewState;
  selected: string | null = null;
  canEdit = true;
  /** Set during a drag, when the layout must not swap. */
  busy = false;
  now = { day: 0, min: 0 };
  private ready = false;
  private envCache: { key: string; env: Env } | null = null;
  private occCache = new WeakMap<Block, any>();
  private frame = 0;

  constructor(readonly store: Store, view: ViewState | undefined) {
    super();
    this.view = { ...DEFAULT_VIEW, ...view };
    this.tick();
    store.addEventListener('change', () => {
      if (this.selected && !store.blocks.has(this.selected)) this.select(null);
      this.fire('camera');
    });
  }

  get tz() { return this.view.tz ?? systemZone(); }
  get layout(): LayoutKind { return this.layoutAt(this.camera.zoom); }
  private get limit() { return macroLimit(this.size); }
  private layoutAt = (zoom: number) => layoutFor(zoom, this.limit);
  isVisible = (layerId: string) => !this.view.hiddenLayers.includes(layerId);

  /** Refreshes the clock. Called every few seconds so a board left open for days keeps up. */
  tick() {
    const now = utcToLocal(Date.now(), this.tz);
    if (now.day === this.now.day && now.min === this.now.min) return;
    this.now = now;
    this.fire('camera');
  }

  env(): Env {
    const { hiddenLayers, weekStart } = this.view;
    const key = `${this.store.version}|${hiddenLayers.join()}|${weekStart}|${this.tz}`;
    if (this.envCache?.key !== key) {
      const known = new Set(this.store.layers.keys());
      const visible = (id: string) => known.has(id) && this.isVisible(id);
      this.envCache = {
        key, env: {
          index: new OccIndex(this.store.blocks.values(), this.store.frames.values(), this.tz, visible, this.occCache),
          layers: this.store.sortedLayers().filter((l) => this.isVisible(l.id)),
          frames: [...this.store.frames.values()], weekStart, today: 0, nowMin: 0, packs: new Map(),
        },
      };
    }
    return Object.assign(this.envCache.env, { today: this.now.day, nowMin: this.now.min });
  }

  layer = (id: string): Layer | undefined => this.store.layers.get(id);
  /** Where new blocks go when nothing says otherwise. */
  defaultLayer(): string {
    const open = this.store.sortedLayers().filter((l) => this.isVisible(l.id) && !l.locked);
    const last = this.selected && this.store.blocks.get(this.selected)?.layerId;
    return open.find((l) => l.id === last)?.id ?? open[0]?.id ?? this.store.sortedLayers()[0]?.id ?? '';
  }
  editable = (b: Block) => this.canEdit && !this.layer(b.layerId)?.locked;

  resize(size: Size) {
    if (size.w === this.size.w && size.h === this.size.h) return;
    const center = this.centerAnchor();
    this.size = size;
    if (!this.ready) {
      this.ready = true;
      // Before 0.1.2 phones opened at exactly this zoom, with Sunday cut off. Do not bring that view back.
      const cropped = this.view.zoom === MACRO_LIMIT && this.limit < MACRO_LIMIT;
      if (this.view.zoom && !cropped) this.camera = { panX: this.view.panX, panY: this.view.panY, zoom: this.view.zoom };
      else if (size.w < PHONE) this.showMonth(this.now.day, false);
      else this.showYear(this.now.day, false);
    } else {
      const p = anchorPoint(this.layout, center, this.view.weekStart);
      this.camera = cameraAt(p.x, p.y, size.w / 2, size.h / 2, this.camera.zoom);
    }
    this.fire('camera');
  }

  centerAnchor() {
    const w = toWorld(this.camera, this.size.w / 2, this.size.h / 2);
    return anchorAt(this.layout, w.x, w.y, this.view.weekStart);
  }
  get centerDay(): DayIndex { return this.centerAnchor().day; }

  /** Names what is on screen, from the year down to the month. */
  get context(): string {
    const { zoom } = this.camera;
    if (zoom < this.limit) return String(yearAt(toWorld(this.camera, 0, this.size.h / 2).y));
    const c = civilFromDay(this.centerDay);
    return `${MONTHS[c.m - 1]} ${c.y}`;
  }

  setCamera(c: Camera) {
    // The board has no sideways end to reach, so keep part of the year in view.
    const margin = this.size.w * 0.6;
    const width = YEAR_W * c.zoom;
    this.camera = { ...c, panX: clamp(c.panX, Math.min(margin, this.size.w - width) - margin, Math.max(this.size.w - width, 0) + margin) };
    this.view = { ...this.view, ...this.camera };
    this.fire('camera');
  }

  pan(dx: number, dy: number) {
    this.stopMoving();
    this.setCamera({ ...this.camera, panX: this.camera.panX + dx, panY: this.camera.panY + dy });
  }

  zoomTo(zoom: number, sx = this.size.w / 2, sy = this.size.h / 2) {
    if (this.busy) return;
    this.stopMoving();
    this.applyZoom(clampZoom(zoom), sx, sy);
  }

  private applyZoom(zoom: number, sx: number, sy: number) {
    const from = this.layout;
    const to = this.layoutAt(zoom);
    let c = this.camera;
    if (from !== to) {
      this.fire('before-layout');
      // Switch at the boundary itself, so the date under the cursor stays exactly where it is.
      c = switchLayout(zoomAt(c, sx, sy, this.limit), from, to, sx, sy, this.view.weekStart);
    }
    this.setCamera(zoomAt(c, sx, sy, zoom));
  }

  /** Glides within a layout. Between layouts it cuts, and the viewport cross-fades. */
  private moveTo(target: Camera, animate = true) {
    this.stopMoving();
    if (this.layoutAt(target.zoom) !== this.layout) {
      this.fire('before-layout');
      return this.setCamera(target);
    }
    if (!animate || reducedMotion()) return this.setCamera(target);
    const mid = (c: Camera) => toWorld(c, this.size.w / 2, this.size.h / 2);
    const a = mid(this.camera), b = mid(target), z0 = this.camera.zoom, z1 = target.zoom;
    const begin = performance.now();
    const step = (t: number) => {
      const k = clamp((t - begin) / 320, 0, 1);
      const e = 1 - (1 - k) ** 3;
      const zoom = z0 * (z1 / z0) ** e;
      this.setCamera(k === 1 ? target : cameraAt(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e, this.size.w / 2, this.size.h / 2, zoom));
      this.frame = k < 1 ? requestAnimationFrame(step) : 0;
    };
    this.frame = requestAnimationFrame(step);
  }
  stopMoving() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  showYear(day = this.centerDay, animate = true) {
    this.moveTo(fitRect(yearRect(Math.floor(monthOfDay(day) / 12)), this.size, Math.min(28, this.size.w * 0.03), YEAR_ZOOM_CAP), animate);
  }
  /** The day a closer look should land on: the selection, else today if it is in view, else the middle. */
  get focusDay(): DayIndex {
    const block = this.selected ? this.store.blocks.get(this.selected) : null;
    if (block && !block.rrule) return block.when.type === 'days' ? block.when.start : utcToLocal(block.when.startUtc, this.tz).day;
    const r = dayRect(this.layout, this.now.day, this.view.weekStart);
    const { panX, panY, zoom } = this.camera;
    const x = (r.x + r.w / 2) * zoom + panX, y = (r.y + r.h / 2) * zoom + panY;
    return x >= 0 && y >= 0 && x <= this.size.w && y <= this.size.h ? this.now.day : this.centerDay;
  }
  showMonth(day = this.focusDay, animate = true) {
    const c = fitRect(monthRect('grid', monthOfDay(day)), this.size, Math.min(28, this.size.w * 0.03), 1);
    if (c.zoom >= this.limit) return this.moveTo(c, animate);
    // A phone shows the month edge to edge. On anything narrower still, keep the start of the week in view.
    const near = zoomAt(c, this.size.w / 2, this.size.h / 2, this.limit);
    const left = Math.max(PHONE_MARGIN, (this.size.w - MONTH_W * near.zoom) / 2);
    this.moveTo({ ...near, panX: left - monthRect('grid', monthOfDay(day)).x * near.zoom }, animate);
  }
  showToday() {
    if (this.layout === 'strips') this.showYear(this.now.day);
    else if (this.size.w < PHONE && this.camera.zoom <= MACRO_LIMIT) this.showMonth(this.now.day);
    else {
      const c = this.centered(this.now.day, this.camera.zoom);
      // Where a whole week fits, centring on the day alone would cut the week off at one side.
      const spare = this.size.w - MONTH_W * c.zoom;
      this.moveTo(spare < 0 ? c : { ...c, panX: spare / 2 - monthRect('grid', monthOfDay(this.now.day)).x * c.zoom });
    }
  }
  /** Zoom 100% where the view already is. */
  resetZoom() { this.moveTo(this.centered(this.focusDay, 1)); }
  goTo(day: DayIndex, zoom?: number) {
    this.moveTo(this.centered(day, zoom ?? Math.max(this.camera.zoom, 0.6)));
  }
  showHours(day = this.focusDay) {
    this.moveTo(this.centered(day, clamp(Math.min(this.size.w / (CELL_W * 3.2), this.size.h / (CELL_H * 1.1)), 1.2, 4)));
  }
  showFrame(f: Frame) {
    const a = dayRect('grid', f.startDay, this.view.weekStart);
    const b = dayRect('grid', f.endDay - 1, this.view.weekStart);
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    const c = fitRect({ x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }, this.size, 60, 1);
    this.moveTo(c.zoom < this.limit ? this.centered(f.startDay, this.limit) : c);
  }
  private centered(day: DayIndex, zoom: number): Camera {
    const p = anchorPoint(this.layoutAt(zoom), { day, fx: 0.5, fy: 0.5 }, this.view.weekStart);
    return cameraAt(p.x, p.y, this.size.w / 2, this.size.h / 2, zoom);
  }
  /** Pans just enough to bring a day into view. */
  reveal(day: DayIndex) {
    const r = dayRect(this.layout, day, this.view.weekStart);
    const c = this.camera;
    const x = r.x * c.zoom + c.panX, y = r.y * c.zoom + c.panY, w = r.w * c.zoom, h = r.h * c.zoom;
    if (x < 0 || y < 0 || x + Math.min(w, this.size.w) > this.size.w || y + Math.min(h, this.size.h) > this.size.h) this.moveTo(this.centered(day, c.zoom));
  }
  pageYears(by: number) { this.moveTo({ ...this.camera, panY: this.camera.panY - by * YEAR_PITCH * this.camera.zoom }); }

  select(id: string | null) {
    if (id === this.selected) return;
    this.selected = id;
    this.fire('select');
    this.fire('camera');
  }

  setView(patch: Partial<ViewState>) {
    const center = this.centerAnchor();
    const weekChanged = patch.weekStart !== undefined && patch.weekStart !== this.view.weekStart;
    this.view = { ...this.view, ...patch };
    if (weekChanged) {
      const p = anchorPoint(this.layout, center, this.view.weekStart);
      this.setCamera(cameraAt(p.x, p.y, this.size.w / 2, this.size.h / 2, this.camera.zoom));
    }
    this.now = { day: 0, min: 0 };
    this.tick();
    this.fire('view');
    this.fire('camera');
  }
  toggleLayer(id: string) {
    const h = this.view.hiddenLayers;
    this.setView({ hiddenLayers: h.includes(id) ? h.filter((x) => x !== id) : [...h, id] });
  }

  private fire(type: string) { this.dispatchEvent(new Event(type)); }
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const monthName = (day: DayIndex) => MONTHS[mod(monthOfDay(day), 12)];
