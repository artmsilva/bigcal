import { css, html, LitElement, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import { isTimezone, systemZone, utcToLocal } from '../core/dates';
import { setTheme } from '../design/theme';
import { OccIndex } from '../layout/occurrences';
import { fixedScene, type FixedView } from '../layout/scene';
import { clearTextCache } from '../render/draw';
import { drawScene } from '../render/renderer';
import { THEMES } from '../render/theme';
import type { Cursor } from '../store/db';
import { Db } from '../store/db';
import { Store } from '../store/store';
import { SyncEngine } from '../sync/engine';
import { HomeAdapter } from '../sync/home-adapter';

/**
 * A wall screen: no controls, always on today, public layers only. It holds its copy in memory and
 * follows the calendar server. Without one, it shows what this browser has saved.
 */
@customElement('cal-kiosk')
export class CalKiosk extends LitElement {
  static override styles = css`
    :host { position: fixed; inset: 0; overflow: hidden; }
    canvas { display: block; width: 100%; height: 100%; }
    p { position: absolute; right: 12px; bottom: 8px; margin: 0; padding: 3px 9px; background: var(--ink); color: var(--sheet); font: var(--type-control); }
  `;
  @state() private offline = false;
  @query('canvas') private canvas!: HTMLCanvasElement;
  private store: Store | null = null;
  private drawnAt = '';
  private query_ = new URLSearchParams(location.search);

  private get view(): FixedView { const v = this.query_.get('view'); return v === 'year' || v === 'week' ? v : 'month'; }
  private get theme() {
    const t = this.query_.get('theme');
    return THEMES[t === 'dark' || t === 'eink' ? t : 'light'];
  }
  private get tz() { const t = this.query_.get('tz'); return t && isTimezone(t) ? t : systemZone(); }

  override render() {
    return html`<canvas role="img" aria-label="Calendar, ${this.view} view"></canvas>${this.offline ? html`<p>Not connected. Showing the last known plans.</p>` : nothing}`;
  }

  override firstUpdated() {
    setTheme(this.theme.name);
    new ResizeObserver(() => this.paint(true)).observe(this);
    const fontsReady = () => { clearTextCache(); this.paint(true); };
    document.fonts.addEventListener('loadingdone', fontsReady);
    for (const f of ['600 14px "Barlow Condensed"', '700 14px "Barlow Condensed"', '500 14px "Barlow Condensed"', '500 14px Barlow', '600 14px Barlow']) document.fonts.load(f).then(fontsReady, () => {});
    setInterval(() => this.paint(), 5000);
    void this.start();
    if (this.query_.get('awake') !== '0') this.stayAwake();
  }

  private async start() {
    const home = new HomeAdapter(true);
    const hello = await home.hello().catch(() => undefined);
    if (hello === null) {
      const db = await Db.open();
      this.store = await Store.open(db);
      new BroadcastChannel('bigcal').addEventListener('message', () => void this.store!.reload());
    } else {
      this.store = await Store.open(null);
      let cursor: Cursor | null = null;
      const engine = new SyncEngine(this.store, home, { cursor: async () => cursor, saveCursor: async (_, c) => { cursor = c; }, unsentFiles: async () => [], saveFile: async () => {} });
      engine.addEventListener('status', () => { this.offline = engine.status === 'offline'; });
      engine.start();
    }
    this.store.addEventListener('change', () => this.paint(true));
    this.paint(true);
  }

  private paint(force = false) {
    if (!this.store || !this.clientWidth) return;
    const now = utcToLocal(Date.now(), this.tz);
    const stamp = `${now.day}|${now.min}`;
    if (!force && stamp === this.drawnAt) return;
    this.drawnAt = stamp;
    const size = { w: this.clientWidth, h: this.clientHeight };
    const dpr = devicePixelRatio || 1;
    this.canvas.width = Math.round(size.w * dpr);
    this.canvas.height = Math.round(size.h * dpr);
    const weekStart = this.query_.get('week') === 'sunday' ? 0 : 1;
    const layers = this.store.sortedLayers().filter((l) => !l.private);
    const open = new Set(layers.map((l) => l.id));
    const frames = [...this.store.frames.values()];
    const scene = fixedScene(this.view, now.day, size, {
      index: new OccIndex(this.store.blocks.values(), frames, this.tz, (id) => open.has(id)), layers, frames, weekStart, today: now.day, nowMin: now.min, packs: new Map(),
    });
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScene(ctx, scene, { theme: this.theme, layers: this.store.layers, today: now.day, nowMin: now.min, tz: this.tz, weekStart });
  }

  /** Browsers only allow this on encrypted pages, so on the home network the screen's own sleep setting decides. */
  private stayAwake() {
    const ask = () => { if (!document.hidden) void navigator.wakeLock?.request('screen').catch(() => {}); };
    document.addEventListener('visibilitychange', ask);
    ask();
  }
}
