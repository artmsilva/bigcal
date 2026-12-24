import { css, html, LitElement } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { days, daysInMonth, describeWhen, formatDay, MIN_PER_DAY, monthStart, timed } from '../core/dates';
import { newId, type Block, type Frame, type When } from '../core/types';
import type { Rect } from '../core/viewport';
import { createWhen, edgesOn, moveBlock, resizeBlock, snapMinute, type Edit } from '../interact/drag';
import { hitTest, spotAt, type Hit, type Spot } from '../layout/hit';
import { OccIndex, type Occ } from '../layout/occurrences';
import { buildScene, type Badge, type Item, type Scene } from '../layout/scene';
import { box, clearTextCache, display, label } from '../render/draw';
import { drawPinned } from '../render/micro';
import { drawBand, drawScene, outline, type DrawOptions } from '../render/renderer';
import { mix, paintFor, THEMES, type Theme } from '../render/theme';
import type { AppState } from './app-state';
import './cal-card-layer';

type Drag =
  | { type: 'pan'; x: number; y: number }
  | { type: 'item'; item: Item; edge: 'start' | 'end' | null; from: Spot; x: number; y: number; live: boolean }
  | { type: 'create'; from: Spot; x: number; y: number; live: boolean };

interface Preview { edit: Edit; copy: boolean; guide: { day: number; min: number | null } | null; x: number; y: number }

const THRESHOLD = 4;

/**
 * The board surface: a scene canvas, real cards for readable hour blocks, and an overlay canvas
 * for drags and pinned dates. Fires "open-block", "open-frame" and "open-hidden".
 */
@customElement('cal-viewport')
export class CalViewport extends LitElement {
  static override styles = css`
    :host { display: block; position: relative; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; background: var(--board); outline: none; }
    :host(:focus-visible)::after { content: ""; position: absolute; inset: 0; box-shadow: inset 0 0 0 3px var(--focus); pointer-events: none; }
    canvas, cal-card-layer { position: absolute; inset: 0; width: 100%; height: 100%; }
    canvas { pointer-events: none; }
    #fade { opacity: 0; }
    ul { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); margin: 0; padding: 0; }
  `;

  @property({ attribute: false }) app!: AppState;
  @property({ attribute: false }) theme: Theme = THEMES.light;
  @state() private cards: Item[] = [];
  @state() private listed: { id: string; text: string }[] = [];
  @query('#base') private base!: HTMLCanvasElement;
  @query('#fade') private fade!: HTMLCanvasElement;
  @query('#over') private over!: HTMLCanvasElement;
  scene: Scene | null = null;
  private drag: Drag | null = null;
  private preview: Preview | null = null;
  private space = false;
  private painting = 0;
  private touches = new Map<number, { x: number; y: number }>();
  private tap: { x: number; y: number; at: number } | null = null;
  private listTimer: ReturnType<typeof setTimeout> | undefined;
  private observer = new ResizeObserver(() => this.fitCanvas());

  override render() {
    return html`
      <canvas id="base"></canvas>
      <canvas id="fade"></canvas>
      <cal-card-layer .app=${this.app} .items=${this.cards} .theme=${this.theme}></cal-card-layer>
      <canvas id="over"></canvas>
      <ul aria-label="Blocks on screen">
        ${this.listed.map((b) => html`<li><button tabindex="-1" @click=${() => this.open(b.id)}>${b.text}</button></li>`)}
      </ul>`;
  }

  override firstUpdated() {
    this.tabIndex = 0;
    this.setAttribute('role', 'region');
    this.setAttribute('aria-label', 'Calendar board. Arrow keys move between blocks, Enter opens one, Control K opens commands.');
    this.observer.observe(this);
    const { board } = this.app;
    board.addEventListener('camera', this.repaint);
    board.addEventListener('before-layout', this.crossFade);
    document.fonts.addEventListener('loadingdone', this.fontsReady);
    // Not every browser reports "loadingdone" for fonts asked for this way, so each load also repaints when it ends.
    for (const f of ['600 14px "Barlow Condensed"', '700 14px "Barlow Condensed"', '500 14px "Barlow Condensed"', '500 14px Barlow']) document.fonts.load(f).then(this.fontsReady, () => {});
    this.addEventListener('pointerdown', this.down);
    this.addEventListener('pointermove', this.move);
    this.addEventListener('pointerup', this.up);
    this.addEventListener('pointercancel', this.cancel);
    this.addEventListener('dblclick', this.double);
    this.addEventListener('wheel', this.wheel, { passive: false });
    this.addEventListener('contextmenu', (e) => { if (this.drag) e.preventDefault(); });
    // Safari on a Mac reports trackpad pinches this way instead of as a wheel.
    let base = 1;
    this.addEventListener('gesturestart', (e: any) => { e.preventDefault(); base = board.camera.zoom; });
    this.addEventListener('gesturechange', (e: any) => { e.preventDefault(); const p = this.at(e); if (!this.touches.size) board.zoomTo(base * e.scale, p.x, p.y); });
    addEventListener('keydown', this.spaceKey);
    addEventListener('keyup', this.spaceKey);
  }

  override updated(changed: Map<string, unknown>) {
    if (changed.has('theme')) this.repaint();
  }

  private fontsReady = () => { clearTextCache(); this.repaint(); };

  private fitCanvas() {
    const w = this.clientWidth, h = this.clientHeight;
    if (!w || !h) return;
    const dpr = devicePixelRatio || 1;
    for (const c of [this.base, this.fade, this.over]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    this.app.board.resize({ w, h });
    this.paint();
  }

  private repaint = () => { this.painting ||= requestAnimationFrame(() => this.paint()); };

  private crossFade = () => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = this.fade.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.base, 0, 0);
    this.fade.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-out' });
  };

  private options(): DrawOptions {
    const { board, store } = this.app;
    const moving = this.preview && !this.preview.copy && 'block' in this.preview.edit ? this.preview.edit.block.id : null;
    return {
      theme: this.theme, layers: store.layers, today: board.now.day, nowMin: board.now.min, tz: board.tz, weekStart: board.view.weekStart,
      selected: new Set(board.selected ? [board.selected] : []), faint: new Set(moving && this.drag?.type === 'item' ? [moving] : []),
    };
  }

  /** Builds and draws one frame. Returns the milliseconds it took. */
  paint(): number {
    this.painting = 0;
    const { board } = this.app;
    if (board.size.w <= 1 || !this.base.width) return 0;
    const began = performance.now();
    this.scene = buildScene(board.camera, board.size, board.env());
    const o = this.options();
    const asCard = (i: Item) => i.kind === 'hour' && i.w >= 110 && i.h >= 46 && !o.faint!.has(i.occ.block.id);
    const cards = this.scene.lod === 'micro' ? this.scene.items.filter((i) => asCard(i) && i.x < board.size.w && i.x + i.w > 0 && i.y < board.size.h && i.y + i.h > 0) : [];
    const shown = new Set(cards);
    const ctx = this.context(this.base);
    drawScene(ctx, this.scene, { ...o, skip: (i) => shown.has(i) });
    this.drawOver(o);
    if (cards.length || this.cards.length) this.cards = cards;
    const took = performance.now() - began;
    clearTimeout(this.listTimer);
    this.listTimer = setTimeout(() => this.settled(), 250);
    return took;
  }

  /** Once movement stops: packs one screen beyond each edge, and updates the list for screen readers. */
  private settled() {
    const { board } = this.app;
    buildScene(board.camera, board.size, board.env(), 1);
    const seen = new Map<string, Occ>();
    for (const i of this.visibleItems()) seen.set(i.occ.block.id, i.occ);
    this.listed = [...seen].slice(0, 200).map(([id, o]) => ({ id, text: `${o.block.title}, ${describeWhen(this.occWhen(o))}, ${this.app.board.layer(o.block.layerId)?.name ?? ''}` }));
  }
  private occWhen = (o: Occ): When => (o.recurring && !o.timed ? days(o.start, o.end) : o.block.when);

  private context(c: HTMLCanvasElement) {
    const ctx = c.getContext('2d')!;
    const dpr = c.width / this.app.board.size.w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  private drawOver(o: DrawOptions) {
    const { board } = this.app;
    const ctx = this.context(this.over);
    ctx.clearRect(0, 0, board.size.w, board.size.h);
    const scene = this.scene!;
    drawPinned(ctx, scene, o);
    const p = this.preview;
    if (!p) return;
    if ('refused' in p.edit) return this.drawTag(ctx, 'Cannot move this to another day', p.x, p.y);
    const { block } = p.edit;
    const single: Block = { ...block, rrule: undefined };
    const ghost = buildScene(board.camera, board.size, { ...board.env(), index: new OccIndex([this.ghostOf(single)], [], board.tz, () => true), frames: [], packs: new Map() });
    const lift = this.laneLift();
    for (const item of ghost.items) {
      const i = { ...item, y: item.y + (item.kind === 'hour' ? 0 : lift) };
      if (i.kind === 'hour') {
        const paint = paintFor(block, o.layers, o.theme);
        box(ctx, i, mix(paint.fill, o.theme.sheet, 0.45));
        box(ctx, { ...i, w: 4 }, paint.fill);
        label(ctx, block.title, i.x + 8, i.y + Math.min(14, i.h - 2), { font: display(14, 600), color: o.theme.ink, width: i.w - 10 });
        outline(ctx, i, o.theme);
      } else drawBand(ctx, i, ghost, { ...o, faint: undefined, today: -1e9, selected: new Set([block.id]) });
    }
    if (p.guide) this.drawGuide(ctx, scene, p.guide, o.theme);
    this.drawTag(ctx, `${p.copy ? 'Copy to ' : ''}${describeWhen(single.when)}`, p.x, p.y);
  }

  /** For a repeating block, the ghost follows the occurrence in hand, not the first one. */
  private ghostOf(b: Block): Block {
    if (this.drag?.type !== 'item') return b;
    const { occ } = this.drag.item;
    if (!occ.recurring) return b;
    const first = occ.block.when.type === 'days' ? occ.block.when.start : Math.floor(Date.parse(`${occ.block.when.startLocal.slice(0, 10)}T00:00Z`) / 86400000);
    const moved = moveBlock({ ...b, exdates: undefined }, occ.start - first, 0);
    return 'block' in moved ? moved.block : b;
  }

  /** Keeps a dragged band at the height it was picked up from. */
  private laneLift(): number {
    if (this.drag?.type !== 'item' || !this.scene || this.scene.lod === 'macro') return 0;
    const { item } = this.drag;
    const cell = this.scene.cells.find((c) => c.day === item.day);
    return cell ? item.y - (cell.y + cell.headH) : 0;
  }

  private drawGuide(ctx: CanvasRenderingContext2D, scene: Scene, g: NonNullable<Preview['guide']>, theme: Theme) {
    for (const c of scene.cells) {
      if (g.min !== null) {
        if (c.day === g.day && c.hours) box(ctx, { x: c.x, y: c.hours.y + (g.min / MIN_PER_DAY) * c.hours.h - 0.5, w: c.w, h: 1.5 }, theme.now);
      } else if (c.day === g.day) box(ctx, { x: c.x - 0.5, y: c.y, w: 2, h: c.h }, theme.now);
    }
    if (g.min === null) for (const r of scene.rows) {
      const i = g.day - monthStart(r.mi);
      if (i >= 0 && i < daysInMonth(r.mi)) box(ctx, { x: r.x0 + i * r.dayW - 0.5, y: r.y, w: 2, h: r.h }, theme.now);
    }
  }

  private drawTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number) {
    ctx.font = display(15, 600);
    const w = ctx.measureText(text).width + 14;
    const left = Math.min(Math.max(4, x + 14), this.app.board.size.w - w - 4);
    const top = y > 44 ? y - 36 : y + 20;
    box(ctx, { x: left, y: top, w, h: 24 }, this.theme.ink);
    label(ctx, text, left + 7, top + 12.5, { font: ctx.font, color: this.theme.sheet, base: 'middle' });
  }

  // Input ------------------------------------------------------------------

  private at(e: { clientX: number; clientY: number }) {
    const r = this.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private spaceKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space') return;
    const typing = isTyping(e);
    this.space = e.type === 'keydown' && !typing;
    if (this.matches(':focus') && !typing) e.preventDefault();
    if (!this.drag) this.style.cursor = this.space ? 'grab' : '';
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? this.clientHeight : 1;
    const dx = e.deltaX * unit, dy = e.deltaY * unit;
    const { board } = this.app;
    if (e.ctrlKey || e.metaKey) {
      const p = this.at(e);
      // A trackpad pinch sends many small steps, a mouse wheel few large ones.
      const step = Math.abs(dy) >= 50 ? dy * 0.0022 : dy * 0.01;
      board.zoomTo(board.camera.zoom * Math.exp(-step), p.x, p.y);
    } else if (!this.drag || this.drag.type === 'pan') board.pan(-dx, -dy);
  };

  private down = (e: PointerEvent) => {
    if (e.composedPath().some((n) => n instanceof HTMLElement && n.matches?.('a, button, input'))) return;
    this.focus({ preventScroll: true });
    const p = this.at(e);
    this.setPointerCapture(e.pointerId);
    this.app.board.stopMoving();
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, p);
      this.tap = this.touches.size === 1 ? { ...p, at: e.timeStamp } : null;
      return;
    }
    if (e.button === 1 || (e.button === 0 && this.space)) {
      e.preventDefault();
      this.drag = { type: 'pan', ...p };
      this.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0 || !this.scene) return;
    const hit = hitTest(this.scene, p.x, p.y);
    if (hit?.type === 'badge') return this.openHidden(hit.badge, p);
    if (hit?.type === 'frame') return this.fire('open-frame', hit.frame);
    if (hit?.type === 'item') {
      if (hit.item.occ.frame) return this.fire('open-frame', hit.item.occ.frame.frame);
      this.app.board.select(hit.item.occ.block.id);
      const from = spotAt(this.scene, p.x, p.y);
      if (from) this.drag = { type: 'item', item: hit.item, edge: hit.edge, from, ...p, live: false };
      return;
    }
    this.app.board.select(null);
    this.fire('open-block', null);
    this.drag = hit?.type === 'spot' && this.app.board.canEdit ? { type: 'create', from: hit.spot, ...p, live: false } : { type: 'pan', ...p };
  };

  private move = (e: PointerEvent) => {
    const p = this.at(e);
    if (e.pointerType === 'touch') return this.touchMove(e.pointerId, p);
    const d = this.drag;
    if (!d) return this.hover(p);
    if (d.type === 'pan') {
      this.app.board.pan(p.x - d.x, p.y - d.y);
      d.x = p.x; d.y = p.y;
      return;
    }
    if (!d.live) {
      if (Math.hypot(p.x - d.x, p.y - d.y) < THRESHOLD) return;
      if (d.type === 'item' && !this.app.board.editable(d.item.occ.block)) return;
      d.live = true;
      this.app.board.busy = true;
    }
    this.preview = this.previewAt(d, p, e.altKey) ?? this.preview;
    this.repaint();
  };

  private previewAt(d: Exclude<Drag, { type: 'pan' }>, p: { x: number; y: number }, alt: boolean): Preview | null {
    const scene = this.scene!;
    const spot = spotAt(scene, p.x, p.y);
    if (!spot) return this.preview && { ...this.preview, ...p };
    const { board } = this.app;
    const target = spot.layerId && !board.layer(spot.layerId)?.locked ? spot.layerId : null;
    const except = d.type === 'item' ? d.item.occ.block.id : '';
    const occs = scene.items.map((i) => i.occ);
    const cell = scene.cells.find((c) => c.day === spot.day);
    const snap = (min: number) => snapMinute(min, edgesOn(spot.day, occs, except), cell?.hours ? (6 / cell.hours.h) * MIN_PER_DAY : 0);
    /** Marks a day boundary that lines up with another block. */
    const dayGuide = (...edges: number[]) => {
      const day = edges.find((x) => occs.some((o) => o.block.id !== except && !o.timed && (o.start === x || o.end === x)));
      return day === undefined ? null : { day, min: null };
    };

    if (d.type === 'create') {
      const inHours = d.from.min !== null && spot.min !== null;
      const from = inHours ? { ...d.from, min: Math.floor(d.from.min! / 15) * 15 } : { ...d.from, min: null };
      const s = inHours ? snap(spot.min!) : null;
      const when = createWhen(from, { ...spot, min: s?.min ?? null }, board.tz);
      const layerId = (d.from.layerId && !board.layer(d.from.layerId)?.locked && d.from.layerId) || board.defaultLayer();
      return {
        edit: { block: newBlock(when, layerId) }, copy: false, ...p,
        guide: s?.edge ? { day: spot.day, min: s.min } : when.type === 'days' ? dayGuide(when.start, when.end) : null,
      };
    }

    const { occ, kind } = d.item;
    const { block } = occ;
    if (d.edge) {
      const s = spot.min !== null && kind === 'hour' ? snap(spot.min) : null;
      const edit = resizeBlock(block, occ, d.edge, { ...spot, min: kind === 'hour' ? s?.min ?? (d.edge === 'start' ? 0 : MIN_PER_DAY) : null });
      return { edit, copy: false, ...p, guide: s?.edge ? { day: spot.day, min: s.min } : kind === 'hour' ? null : dayGuide(d.edge === 'start' ? spot.day : spot.day + 1) };
    }
    if (kind === 'hour') {
      const grabbed = (d.from.day - occ.start) * MIN_PER_DAY + (d.from.min ?? 0) - occ.startMin;
      const start = (spot.min ?? 0) - grabbed;
      const byStart = snap(start);
      const byEnd = snap(start + occ.endMin - occ.startMin);
      const useEnd = byEnd.edge && !byStart.edge;
      // Snapping is off when the block hangs over midnight, where it has no edge on this day.
      const at = start < 0 ? Math.round(start / 15) * 15 : useEnd ? byEnd.min - (occ.endMin - occ.startMin) : byStart.min;
      const minutes = (spot.day - occ.start) * MIN_PER_DAY + at - occ.startMin;
      return { edit: moveBlock(block, 0, minutes), copy: alt, ...p, guide: start >= 0 && (byStart.edge || byEnd.edge) ? { day: spot.day, min: useEnd ? byEnd.min : byStart.min } : null };
    }
    const by = spot.day - d.from.day;
    return { edit: moveBlock(block, by, 0, target), copy: alt, ...p, guide: dayGuide(occ.start + by, occ.end + by) };
  }

  private up = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return this.touchEnd(e);
    const d = this.drag;
    const p = this.preview;
    this.cancel();
    if (!d || d.type === 'pan') return;
    if (!d.live) {
      if (d.type === 'item') this.open(d.item.occ.block.id);
      return;
    }
    if (!p) return;
    if ('refused' in p.edit) return this.app.notify(p.edit.refused);
    const { block } = p.edit;
    if (d.type === 'create') {
      void this.app.save('Add block', 'blocks', block);
      return this.open(block.id, true);
    }
    if (p.copy) {
      const { source: _, ...rest } = block;
      const copy = { ...rest, id: newId() };
      void this.app.save(`Duplicate ${block.title}`, 'blocks', copy);
      this.app.board.select(copy.id);
    } else void this.app.save(`${d.edge ? 'Resize' : 'Move'} ${block.title}`, 'blocks', block);
  };

  /** Drops any gesture in progress without changing anything. */
  cancel = () => {
    const was = !!this.drag;
    this.drag = null;
    this.preview = null;
    this.app.board.busy = false;
    this.style.cursor = '';
    this.touches.clear();
    if (was) this.repaint();
    return was;
  };

  private double = (e: MouseEvent) => {
    if (!this.scene || !this.app.board.canEdit) return;
    const p = this.at(e);
    const hit = hitTest(this.scene, p.x, p.y);
    if (hit?.type !== 'spot') return;
    const { day, min, layerId } = hit.spot;
    const hour = min === null ? null : Math.min(23, Math.floor(min / 60));
    const when = hour === null ? days(day, day + 1) : timed(`${formatDay(day)}T${String(hour).padStart(2, '0')}:00`, hour === 23 ? `${formatDay(day)}T23:59` : `${formatDay(day)}T${String(hour + 1).padStart(2, '0')}:00`, this.app.board.tz);
    const block = newBlock(when, layerId && !this.app.board.layer(layerId)?.locked ? layerId : this.app.board.defaultLayer());
    void this.app.save('Add block', 'blocks', block);
    this.open(block.id, true);
  };

  private touchMove(id: number, p: { x: number; y: number }) {
    const old = this.touches.get(id);
    if (!old) return;
    const { board } = this.app;
    if (this.tap && Math.hypot(p.x - this.tap.x, p.y - this.tap.y) > 9) this.tap = null;
    if (this.touches.size === 1) {
      if (!this.tap) board.pan(p.x - old.x, p.y - old.y);
      this.touches.set(id, p);
      return;
    }
    const [a, b] = [...this.touches].slice(0, 2);
    const other = a[0] === id ? b[1] : a[1];
    const before = Math.hypot(old.x - other.x, old.y - other.y);
    const after = Math.hypot(p.x - other.x, p.y - other.y);
    board.pan((p.x - old.x) / 2, (p.y - old.y) / 2);
    if (before > 10) board.zoomTo(board.camera.zoom * (after / before), (p.x + other.x) / 2, (p.y + other.y) / 2);
    this.touches.set(id, p);
  }

  private touchEnd(e: PointerEvent) {
    this.touches.delete(e.pointerId);
    const tap = this.tap;
    this.tap = null;
    if (!tap || !this.scene || e.timeStamp - tap.at > 600) return;
    const hit = hitTest(this.scene, tap.x, tap.y);
    if (hit?.type === 'badge') this.openHidden(hit.badge, tap);
    else if (hit?.type === 'frame') this.fire('open-frame', hit.frame);
    else if (hit?.type === 'item' && hit.item.occ.frame) this.fire('open-frame', hit.item.occ.frame.frame);
    else if (hit?.type === 'item') { this.app.board.select(hit.item.occ.block.id); this.open(hit.item.occ.block.id); }
    else { this.app.board.select(null); this.fire('open-block', null); }
  }

  private hover(p: { x: number; y: number }) {
    if (!this.scene || this.space) return;
    this.style.cursor = cursorFor(hitTest(this.scene, p.x, p.y), this.app.board.canEdit);
  }

  /** Moves the selection to the next or previous block on screen. */
  step(by: 1 | -1) {
    const list = [...new Map(this.visibleItems().map((i) => [i.occ.block.id, i])).values()]
      .filter((i) => !i.occ.frame)
      .sort((a, b) => a.day - b.day || a.occ.startMin - b.occ.startMin || a.y - b.y);
    if (!list.length) return;
    const now = list.findIndex((i) => i.occ.block.id === this.app.board.selected);
    const next = list[now < 0 ? (by > 0 ? 0 : list.length - 1) : (now + by + list.length) % list.length];
    this.app.board.select(next.occ.block.id);
  }
  private visibleItems(): Item[] {
    const { size } = this.app.board;
    return (this.scene?.items ?? []).filter((i) => i.x < size.w && i.x + i.w > 0 && i.y < size.h && i.y + i.h > 0);
  }

  /** Where a block is drawn right now. Used by tests. */
  rectOf(id: string): Rect | null {
    const i = this.scene?.items.find((x) => x.occ.block.id === id);
    return i ? { x: i.x, y: i.y, w: i.w, h: i.h } : null;
  }

  private open(id: string, fresh = false) {
    this.app.board.select(id);
    this.fire('open-block', { id, fresh });
  }
  private openHidden(badge: Badge, p: { x: number; y: number }) { this.fire('open-hidden', { hidden: badge.hidden, ...p }); }
  private fire(type: string, detail: unknown) { this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.observer.disconnect();
    this.app.board.removeEventListener('camera', this.repaint);
    this.app.board.removeEventListener('before-layout', this.crossFade);
    document.fonts.removeEventListener('loadingdone', this.fontsReady);
    removeEventListener('keydown', this.spaceKey);
    removeEventListener('keyup', this.spaceKey);
  }
}

export const newBlock = (when: When, layerId: string): Block =>
  ({ id: newId(), kind: when.type === 'timed' ? 'event' : 'span', layerId, title: 'New plan', when, updatedAt: 0 });

export function isTyping(e: Event): boolean {
  const el = e.composedPath()[0];
  return el instanceof HTMLElement && (el.matches('input, textarea, select') || el.isContentEditable);
}

function cursorFor(hit: Hit, canEdit: boolean): string {
  if (!hit) return '';
  if (hit.type === 'badge' || hit.type === 'frame') return 'pointer';
  if (hit.type === 'spot') return canEdit ? 'cell' : 'grab';
  if (hit.item.occ.frame || !canEdit) return 'pointer';
  if (hit.edge) return hit.item.kind === 'hour' ? 'ns-resize' : 'ew-resize';
  return 'move';
}

export type OpenFrame = CustomEvent<Frame>;
declare global { interface HTMLElementTagNameMap { 'cal-viewport': CalViewport } }
