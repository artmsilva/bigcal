import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { matches, type Command } from '../command/commands';
import { parseQuick, type Parsed } from '../command/parse';
import { civilFromDay, dayFromCivil, days, describeWhen, MONTHS, parseLocal } from '../core/dates';
import type { Block } from '../core/types';
import type { AppState } from './app-state';
import { newBlock } from './cal-viewport';
import { controls } from './styles';

interface Row { label: string; detail: string; color?: string; run: () => void }

/** Type a plan to add it, a date to go there, or a name to find a block or a command. */
@customElement('cal-palette')
export class CalPalette extends LitElement {
  static override styles = [controls, css`
    dialog { width: 600px; margin-top: 12vh; overflow: hidden; }
    input { border: 0 !important; border-radius: 0 !important; font: 500 21px/1.3 "Barlow", sans-serif; padding: 16px 18px !important; }
    input:focus-visible { outline: none; }
    ul { list-style: none; margin: 0; padding: 6px; border-top: 1px solid var(--rule); max-height: min(420px, 55vh); overflow: auto; }
    li { display: flex; gap: 10px; align-items: center; padding: 8px 12px; border-radius: 4px; cursor: pointer; }
    li[aria-selected="true"] { background: var(--marker); color: var(--marker-ink); }
    li[aria-selected="true"] .soft { color: inherit; opacity: 0.75; }
    .label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
    .detail { font-size: 14px; white-space: nowrap; }
    .swatch { width: 5px; height: 20px; border-radius: 2px; flex: none; }
    .hint { padding: 12px 18px; margin: 0; border-top: 1px solid var(--rule); }
    @media (max-width: 720px) { dialog { margin-top: 12px; } .detail { display: none; } }
  `];
  @property({ attribute: false }) app!: AppState;
  @property({ attribute: false }) commands: Command[] = [];
  @state() private text = '';
  @state() private at = 0;
  @query('dialog') private dialog!: HTMLDialogElement;
  @query('input') private input!: HTMLInputElement;

  show(text = '') {
    this.text = text;
    this.at = 0;
    if (!this.dialog.open) this.dialog.showModal();
    this.input.value = text;
    this.input.focus();
  }

  private rows(): Row[] {
    const { board, store } = this.app;
    const q = this.text.trim();
    const rows: Row[] = [];
    const layers = store.sortedLayers();
    const parsed: Parsed | null = parseQuick(q, { today: board.now.day, tz: board.tz, layers: layers.filter((l) => !l.locked), defaultLayer: board.defaultLayer() });
    if (parsed?.type === 'goto') {
      const c = civilFromDay(parsed.day);
      const name = parsed.scale === 'year' ? String(c.y) : parsed.scale === 'day' ? describeWhen(days(parsed.day, parsed.day + 1)) : `${MONTHS[c.m - 1]} ${c.y}`;
      rows.push({ label: `Go to ${name}`, detail: 'Jump', run: () => this.jump(parsed) });
    }
    if (parsed?.type === 'create' && board.canEdit) {
      const layer = board.layer(parsed.layerId);
      rows.push({
        label: `Add "${parsed.title}"`, detail: `${describeWhen(parsed.when)}, ${layer?.name ?? ''}`, color: layer?.color,
        run: () => {
          const block: Block = { ...newBlock(parsed.when, parsed.layerId), title: parsed.title, kind: parsed.kind };
          void this.app.save(`Add ${block.title}`, 'blocks', block);
          board.select(block.id);
          board.goTo(startOf(block));
          this.app.notify(`Added ${block.title}`, { label: 'Undo', run: () => this.app.undo() });
        },
      });
    }
    for (const c of this.commands) if ((!c.edits || board.canEdit) && matches(q, `${c.label} ${c.words ?? ''}`)) rows.push({ label: c.label, detail: c.key ?? '', run: c.run });
    if (q.length > 1) {
      const found = [...store.blocks.values()].filter((b) => matches(q, `${b.title} ${b.notes ?? ''}`)).sort((a, b) => Math.abs(startOf(a) - board.now.day) - Math.abs(startOf(b) - board.now.day)).slice(0, 12);
      for (const b of found) rows.push({
        label: b.title, detail: describeWhen(b.when), color: board.layer(b.layerId)?.color,
        run: () => {
          if (!board.isVisible(b.layerId)) board.toggleLayer(b.layerId);
          board.goTo(startOf(b));
          this.dispatchEvent(new CustomEvent('open-block', { detail: { id: b.id, fresh: false }, bubbles: true, composed: true }));
        },
      });
    }
    return rows.slice(0, 40);
  }

  private jump(p: Extract<Parsed, { type: 'goto' }>) {
    const { board } = this.app;
    const c = civilFromDay(p.day);
    if (p.scale === 'year') board.showYear(p.day);
    else if (p.scale === 'month') board.showMonth(p.day);
    else if (p.scale === 'quarter') board.goTo(dayFromCivil(c.y, c.m + 1, 15), 0.3);
    else board.goTo(p.day);
  }

  override render() {
    const rows = this.rows();
    const at = Math.min(this.at, rows.length - 1);
    return html`<dialog aria-label="Add or find" @click=${(e: Event) => { if (e.target === this.dialog) this.dialog.close(); }}>
      <input role="combobox" aria-expanded="true" aria-controls="rows" aria-activedescendant=${at >= 0 ? `r${at}` : ''} autocomplete="off" spellcheck="false"
        placeholder=${this.app.board.canEdit ? 'Lisbon trip 12-19 Mar #travel' : 'Go to a date or find a plan'}
        @input=${(e: any) => { this.text = e.target.value; this.at = 0; }} @keydown=${(e: KeyboardEvent) => this.key(e, rows, at)} />
      ${rows.length ? html`<ul id="rows" role="listbox">${rows.map((r, i) => html`
        <li id="r${i}" role="option" aria-selected=${i === at} @pointermove=${() => { if (this.at !== i) this.at = i; }} @click=${() => this.choose(r)}>
          ${r.color ? html`<span class="swatch" style="background: ${r.color}"></span>` : nothing}<span class="label">${r.label}</span><span class="detail soft">${r.detail}</span></li>`)}</ul>`
        : html`<p class="hint soft">${this.app.board.canEdit ? 'Nothing matches. To add a plan, include a date or time, such as "Dentist Tue 3pm 45m".' : 'Nothing matches. Try a date such as "14 March" or part of a title.'}</p>`}
    </dialog>`;
  }

  private key(e: KeyboardEvent, rows: Row[], at: number) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length) this.at = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      void this.updateComplete.then(() => this.renderRoot.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      if (rows[at]) this.choose(rows[at]);
    }
  }
  private choose(r: Row) { this.dialog.close(); r.run(); }
}
const startOf = (b: Block) => (b.when.type === 'days' ? b.when.start : parseLocal(b.when.startLocal)!.day);
declare global { interface HTMLElementTagNameMap { 'cal-palette': CalPalette } }
