import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import type { Command } from '../command/commands';
import { civilFromDay, dayFromCivil, describeWhen, monthOfDay, monthStart } from '../core/dates';
import { newId, type Block, type Frame } from '../core/types';
import { moveBlock } from '../interact/drag';
import type { Occ } from '../layout/occurrences';
import { THEMES, type Theme } from '../render/theme';
import { makeBackup, readBackup, restoreChanges } from '../store/backup';
import { sampleChanges } from '../store/sample';
import { exportIcs, importIcs } from '../sync/ics';
import { download, type AppState, type Notice } from './app-state';
import './cal-access';
import './cal-inspector';
import './cal-layers';
import './cal-palette';
import './cal-toolbar';
import { isMac, MOD } from './cal-toolbar';
import { isTyping } from './cal-viewport';
import './cal-viewport';
import { controls } from './styles';

/** Fingers pan the board, so phones and tablets add plans by typing. */
const touch = matchMedia('(pointer: coarse)');
const darkScheme = matchMedia('(prefers-color-scheme: dark)');

@customElement('cal-app')
export class CalApp extends LitElement {
  static override styles = [controls, css`
    :host { display: grid; grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) auto; height: 100dvh; background: var(--board); overflow: hidden; }
    cal-toolbar { grid-column: 1 / -1; }
    main { position: relative; min-width: 0; }
    cal-viewport { position: absolute; inset: 0; }
    aside { background: var(--sheet); border-left: 1px solid var(--strong-rule); overflow: auto; }
    .toast { position: absolute; width: max-content; left: 50%; bottom: 20px; transform: translateX(-50%); display: flex; gap: 6px; align-items: center; background: var(--ink); color: var(--sheet); border-radius: 6px; padding: 7px 8px 7px 16px; max-width: calc(100% - 24px); z-index: 3; }
    .toast button { color: inherit; font-weight: 600; text-decoration: underline; }
    .toast button:hover { background: none; }
    .menu { position: absolute; z-index: 2; background: var(--sheet); border-radius: 6px; box-shadow: 0 0 0 1px var(--strong-rule), 0 10px 30px rgb(8 20 30 / 0.3); padding: 6px; width: 300px; max-height: 320px; overflow: auto; }
    .menu button { display: flex; gap: 8px; width: 100%; text-align: left; align-items: center; }
    .menu .swatch { width: 5px; height: 18px; border-radius: 2px; flex: none; }
    .menu span:last-child { overflow: hidden; text-overflow: ellipsis; }
    .empty { position: absolute; left: 50%; bottom: 24px; transform: translateX(-50%); background: var(--sheet); border-radius: 8px; box-shadow: 0 0 0 1px var(--strong-rule), 0 14px 40px rgb(8 20 30 / 0.22); padding: 24px 26px; width: min(440px, calc(100% - 32px)); }
    .empty p { margin: 8px 0 18px; }
    .empty .row { flex-wrap: wrap; }
    @media (max-width: 720px) {
      :host { grid-template: auto minmax(0, 1fr) auto / minmax(0, 1fr); }
      aside { grid-row: 3; max-height: 55dvh; border-left: 0; border-top: 1px solid var(--strong-rule); }
      aside > * { width: 100%; }
      .empty { padding: 16px 18px; bottom: 12px; }
      .empty p { margin: 6px 0 12px; }
    }
  `];
  @property({ attribute: false }) app!: AppState;
  @state() private panel: 'block' | 'frame' | 'layers' | null = null;
  @state() private openId: string | null = null;
  @state() private notice: Notice | null = null;
  @state() private hidden_: { list: Occ[]; x: number; y: number } | null = null;
  @state() private dismissed = false;
  @state() private theme: Theme = THEMES.light;
  @query('cal-viewport') viewport!: HTMLElementTagNameMap['cal-viewport'];
  @query('cal-palette') private palette!: HTMLElementTagNameMap['cal-palette'];
  @query('cal-access') private access!: HTMLElementTagNameMap['cal-access'];
  @query('cal-inspector') private inspector?: HTMLElementTagNameMap['cal-inspector'];
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  override connectedCallback() {
    super.connectedCallback();
    const { app } = this;
    this.applyTheme();
    darkScheme.addEventListener('change', this.applyTheme);
    app.board.addEventListener('view', this.applyTheme);
    app.store.addEventListener('change', () => {
      if (this.panel === 'block' && !app.store.blocks.has(this.openId!)) this.panel = null;
      if (this.panel === 'frame' && !app.store.frames.has(this.openId!)) this.panel = null;
      this.requestUpdate();
    });
    app.board.addEventListener('camera', () => { this.hidden_ = null; });
    app.addEventListener('sync', () => this.requestUpdate());
    app.addEventListener('review', () => this.access.show());
    app.addEventListener('notice', (e) => {
      this.notice = (e as CustomEvent<Notice>).detail;
      clearTimeout(this.noticeTimer);
      this.noticeTimer = setTimeout(() => (this.notice = null), this.notice.action ? 9000 : 5000);
    });
    addEventListener('keydown', this.key);
  }

  private applyTheme = () => {
    const t = this.app.board.view.theme;
    this.theme = THEMES[t === 'auto' ? (darkScheme.matches ? 'dark' : 'light') : t];
    applyThemeTo(this, this.theme);
  };

  override render() {
    const { app } = this;
    const empty = !app.store.blocks.size && !this.dismissed && app.board.canEdit && app.where !== 'connecting';
    return html`
      <cal-toolbar .app=${app} @command=${this.onCommand}></cal-toolbar>
      <main @open-block=${this.onOpenBlock} @open-frame=${this.onOpenFrame} @open-hidden=${this.onHidden}>
        <cal-viewport .app=${app} .theme=${this.theme} @pointerdown=${() => { if (!this.dismissed) this.dismissed = true; }}></cal-viewport>
        ${empty ? html`<section class="empty">
          <h2>Your year is clear</h2>
          <p>${touch.matches ? 'Choose Add a plan' : `Drag across days to block them out, or press ${MOD}K`} and type something like "Lisbon trip 12-19 Mar #travel".</p>
          <div class="row"><button class="main" @click=${() => { this.dismissed = true; this.palette.show(); }}>Add a plan</button>
            <button class="edge" @click=${() => this.command('sample')}>Try example plans</button><button @click=${() => (this.dismissed = true)}>Close</button></div>
        </section>` : nothing}
        ${this.hidden_ ? html`<div class="menu" role="menu" style="left: ${this.hidden_.x}px; top: ${this.hidden_.y}px">
          ${this.hidden_.list.map((o) => html`<button role="menuitem" @click=${() => { const id = o.block.id; this.hidden_ = null; app.board.select(id); this.open(id); }}>
            <span class="swatch" style="background: ${app.board.layer(o.block.layerId)?.color}"></span><span>${o.block.title} <span class="soft">${o.timed ? describeWhen(o.block.when).split(', ')[1] : ''}</span></span></button>`)}</div>` : nothing}
        ${this.notice ? html`<div class="toast" role="status"><span>${this.notice.text}</span>${this.notice.action ? html`<button @click=${() => { const a = this.notice!.action!; this.notice = null; a.run(); }}>${this.notice.action.label}</button>` : html`<span></span>`}</div>` : nothing}
      </main>
      ${this.panel ? html`<aside @close=${() => (this.panel = null)} @open-block=${this.onOpenBlock} @open-frame=${this.onOpenFrame} @command=${this.onCommand} aria-label=${this.panel === 'layers' ? 'Layers and frames' : 'Details'}>
        ${this.panel === 'layers' ? html`<cal-layers .app=${app}></cal-layers>` : html`<cal-inspector .app=${app} .blockId=${this.panel === 'block' ? this.openId : null} .frameId=${this.panel === 'frame' ? this.openId : null}></cal-inspector>`}
      </aside>` : nothing}
      <cal-palette .app=${app} .commands=${this.commands} @open-block=${this.onOpenBlock}></cal-palette>
      <cal-access .app=${app}></cal-access>`;
  }

  private onCommand = (e: CustomEvent<string>) => this.command(e.detail);
  private command(id: string) { this.commands.find((c) => c.id === id)?.run(); }
  private onOpenBlock = (e: CustomEvent<{ id: string; fresh: boolean } | null>) => {
    if (e.detail) this.open(e.detail.id, e.detail.fresh);
    else if (this.panel === 'block' || this.panel === 'frame') this.panel = null;
    this.hidden_ = null;
  };
  private onOpenFrame = (e: CustomEvent<Frame>) => { this.openId = e.detail.id; this.panel = 'frame'; };
  private onHidden = (e: CustomEvent<{ hidden: Occ[]; x: number; y: number }>) => {
    const box = this.viewport.getBoundingClientRect();
    this.hidden_ = { list: e.detail.hidden, x: Math.max(8, Math.min(e.detail.x, box.width - 308)), y: Math.max(8, Math.min(e.detail.y + 8, box.height - 200)) };
  };
  private open(id: string, fresh = false) {
    this.openId = id;
    this.app.board.select(id);
    this.panel = 'block';
    if (fresh) void this.updateComplete.then(() => this.inspector?.editTitle());
  }

  private get selected(): Block | undefined { return this.app.store.blocks.get(this.app.board.selected ?? ''); }

  /** Everything the palette, toolbar and keyboard can do. */
  private get commands(): Command[] {
    const { app } = this;
    const { board, store } = app;
    const pick = (accept: string, done: (text: string) => void) => {
      const input = Object.assign(document.createElement('input'), { type: 'file', accept });
      input.onchange = () => input.files?.[0]?.text().then(done).catch((e) => app.notify((e as Error).message));
      input.click();
    };
    const stamp = new Date().toISOString().slice(0, 10);
    return [
      { id: 'palette', label: 'Add or find', key: `${MOD}K`, run: () => this.palette.show() },
      { id: 'today', label: 'Go to today', key: 'T', run: () => board.showToday() },
      { id: 'year', label: 'Year view', words: 'zoom out strips', key: '1', run: () => board.showYear() },
      { id: 'month', label: 'Month view', key: '2', run: () => board.showMonth() },
      { id: 'hours', label: 'Hours view', words: 'day week zoom in', key: '3', run: () => board.showHours() },
      { id: 'reset-zoom', label: 'Zoom to 100%', words: 'reset', key: '0', run: () => board.resetZoom() },
      { id: 'layers', label: 'Layers and frames', key: 'L', run: () => (this.panel = this.panel === 'layers' ? null : 'layers') },
      ...store.sortedLayers().map((l) => ({ id: `layer-${l.id}`, label: `${board.isVisible(l.id) ? 'Hide' : 'Show'} ${l.name}`, words: 'toggle layer', run: () => board.toggleLayer(l.id) })),
      { id: 'undo', label: 'Undo', key: `${MOD}Z`, edits: true, run: () => app.undo() },
      { id: 'redo', label: 'Redo', key: isMac ? '⇧⌘Z' : 'Ctrl+Shift+Z', edits: true, run: () => app.redo() },
      { id: 'add-frame', label: 'Add frame', words: 'trip quarter', edits: true, run: () => this.addFrame() },
      { id: 'add-quarters', label: `Add quarter frames for ${civilFromDay(board.centerDay).y}`, edits: true, run: () => this.addQuarters() },
      ...[...store.frames.values()].map((f) => ({ id: `frame-${f.id}`, label: `Go to ${f.title}`, words: 'frame', run: () => board.showFrame(f) })),
      ...(['auto', 'light', 'dark'] as const).map((t) => ({ id: `theme-${t}`, label: { auto: 'Match device theme', light: 'Light theme', dark: 'Dark theme' }[t], words: 'color appearance', run: () => board.setView({ theme: t }) })),
      { id: 'week-start', label: board.view.weekStart === 1 ? 'Start weeks on Sunday' : 'Start weeks on Monday', run: () => board.setView({ weekStart: board.view.weekStart === 1 ? 0 : 1 }) },
      { id: 'access', label: 'Sharing and access', words: 'passcode unlock sync conflicts devices', run: () => this.access.show() },
      { id: 'kiosk', label: 'Open wall screen view', words: 'kiosk display', run: () => void window.open('kiosk?view=month', '_blank', 'noopener') },
      { id: 'import', label: 'Import .ics file', words: 'calendar google outlook', edits: true, run: () => pick('.ics,text/calendar', (t) => this.importIcs(t)) },
      { id: 'export', label: 'Export .ics file', words: 'calendar', run: () => download(new Blob([exportIcs(store.blocks.values(), store.layers)], { type: 'text/calendar' }), `calendar-${stamp}.ics`) },
      { id: 'backup', label: 'Save a backup', words: 'export json', run: () => download(new Blob([JSON.stringify(makeBackup(store), null, 1)], { type: 'application/json' }), `calendar-backup-${stamp}.json`) },
      { id: 'restore', label: 'Restore a backup', words: 'import json', edits: true, run: () => pick('.json,application/json', (t) => { const b = readBackup(t); void store.commit('Restore backup', restoreChanges(b)); app.notify(`Restored ${b.blocks.length} blocks. Files attached to them are not part of a backup.`, { label: 'Undo', run: () => app.undo() }); }) },
      { id: 'sample', label: 'Add example plans', edits: true, run: () => { void store.commit('Add example plans', sampleChanges(board.now.day, board.tz)); app.notify('Added a year of example plans.', { label: 'Undo', run: () => app.undo() }); } },
    ];
  }

  private importIcs(text: string) {
    const { app } = this;
    const r = importIcs(text, { layerId: app.board.defaultLayer(), layers: app.store.sortedLayers(), tz: app.board.tz, existing: app.store.blocks.values() });
    if (!r.blocks.length) return app.notify('There were no events in that file.');
    void app.store.commit('Import calendar', r.blocks.map((b) => ({ store: 'blocks', id: b.id, doc: b })));
    const notes = [r.skipped && `${r.skipped} cancelled or undated were skipped`, r.unknownZones.length && `the timezone ${r.unknownZones.join(', ')} was not recognised, so those use yours`].filter(Boolean);
    app.notify(`Imported ${r.blocks.length} ${r.blocks.length === 1 ? 'event' : 'events'}${notes.length ? `; ${notes.join('; ')}` : ''}.`, { label: 'Undo', run: () => app.undo() });
  }

  private addFrame() {
    const { board } = this.app;
    const b = this.selected;
    const mi = monthOfDay(board.centerDay);
    const w = b?.when;
    const [startDay, endDay] = w?.type === 'days' ? [w.start, w.end] : [monthStart(mi), monthStart(mi + 1)];
    const f: Frame = { id: newId(), title: w?.type === 'days' ? b!.title : 'New frame', kind: w?.type === 'days' ? 'trip' : 'custom', startDay, endDay, collapsed: false };
    void this.app.save('Add frame', 'frames', f);
    this.openId = f.id;
    this.panel = 'frame';
    void this.updateComplete.then(() => this.inspector?.editTitle());
  }
  private addQuarters() {
    const { y } = civilFromDay(this.app.board.centerDay);
    void this.app.store.commit(`Add ${y} quarters`, [0, 1, 2, 3].map((q) => {
      const id = newId();
      return { store: 'frames' as const, id, doc: { id, title: `Q${q + 1} ${y}`, kind: 'quarter' as const, startDay: dayFromCivil(y, q * 3 + 1, 1), endDay: q === 3 ? dayFromCivil(y + 1, 1, 1) : dayFromCivil(y, q * 3 + 4, 1), collapsed: false } };
    }));
  }

  private key = (e: KeyboardEvent) => {
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); return this.palette.show(); }
    if (isTyping(e) || this.renderRoot.querySelector('cal-palette, cal-access')?.shadowRoot?.querySelector('dialog[open]') || this.access.shadowRoot?.querySelector('dialog[open]')) return;
    const { app } = this;
    const { board } = app;
    const done = () => e.preventDefault();
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (!board.canEdit) return;
      if (k === 'z') { done(); return e.shiftKey ? app.redo() : app.undo(); }
      if (k === 'y') { done(); return app.redo(); }
      if (k === 'd' && this.selected && board.editable(this.selected)) { done(); app.duplicate(this.selected); }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (this.viewport.cancel()) return;
      if (this.hidden_) this.hidden_ = null;
      else if (this.panel) { this.panel = null; this.viewport.focus(); }
      else board.select(null);
      return;
    }
    const simple: Record<string, string> = { '0': 'reset-zoom', '1': 'year', '2': 'month', '3': 'hours', t: 'today', l: 'layers' };
    if (simple[e.key.toLowerCase()]) { done(); return this.command(simple[e.key.toLowerCase()]); }
    if (e.key === '+' || e.key === '=') return board.zoomTo(board.camera.zoom * 1.25);
    if (e.key === '-') return board.zoomTo(board.camera.zoom / 1.25);
    // The rest belongs to the board, so buttons and lists keep their own keys.
    const onBoard = e.composedPath()[0] === this.viewport || e.composedPath()[0] === document.body;
    if (!onBoard) return;
    if (e.key === 'PageDown' || e.key === 'PageUp') { done(); return board.pageYears(e.key === 'PageDown' ? 1 : -1); }
    const b = this.selected;
    if ((e.key === 'Delete' || e.key === 'Backspace') && b && board.editable(b)) { done(); return app.remove(b); }
    if (e.key === 'Enter' && b) { done(); return this.open(b.id, board.editable(b)); }
    const arrow = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!arrow) return;
    done();
    if (e.shiftKey && b && board.editable(b)) {
      const r = moveBlock(b, arrow, 0);
      if ('refused' in r) return app.notify(r.refused);
      void app.save(`Move ${b.title}`, 'blocks', r.block);
      return board.reveal(r.block.when.type === 'days' ? r.block.when.start : Math.floor(Date.parse(`${r.block.when.startLocal.slice(0, 10)}T00:00Z`) / 864e5));
    }
    this.viewport.step(arrow > 0 ? 1 : -1);
  };
}

export function applyThemeTo(host: HTMLElement, t: Theme) {
  const vars = { board: t.board, sheet: t.sheet, weekend: t.weekend, rule: t.rule, 'strong-rule': t.strongRule, ink: t.ink, soft: t.soft, marker: t.marker, 'marker-ink': t.markerInk, now: t.now, focus: t.name === 'dark' ? '#8db8ff' : '#2f5fd0' };
  for (const [k, v] of Object.entries(vars)) host.style.setProperty(`--${k}`, v);
  host.style.colorScheme = t.name === 'dark' ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.sheet);
}
declare global { interface HTMLElementTagNameMap { 'cal-app': CalApp } }
