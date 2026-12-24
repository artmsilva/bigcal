import { css, html, LitElement, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { Block } from '../core/types';
import type { Item } from '../layout/scene';
import { shortTime } from '../render/renderer';
import { mix, paintFor, type Theme } from '../render/theme';
import type { AppState } from './app-state';

/** Only these are ever made clickable, whatever an imported file contains. */
export const safeUrl = (url: string) => (/^(https?:|mailto:|tel:)/i.test(url.trim()) ? url.trim() : null);

/** A block as a real element, so checklists, links and files work in place. */
@customElement('cal-event-card')
export class CalEventCard extends LitElement {
  static override styles = css`
    :host { position: absolute; left: 0; top: 0; overflow: hidden; contain: strict; box-sizing: border-box; padding: 2px 6px 0 11px; pointer-events: none; font: 500 13px/1.3 "Barlow", sans-serif; color: var(--ink); }
    :host([past]) { opacity: 0.65; }
    :host([selected]) { box-shadow: 0 0 0 2px var(--ink); }
    .bar { position: absolute; inset: 0 auto 0 0; width: 4px; }
    h3 { margin: 0; font: 600 16px/1.15 "Barlow Condensed", sans-serif; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    p { margin: 3px 0 0; white-space: pre-line; overflow-wrap: anywhere; }
    .time { margin: 0; font: 500 13px/1.2 "Barlow Condensed", sans-serif; color: var(--soft); }
    label { display: flex; gap: 6px; align-items: start; margin-top: 3px; pointer-events: auto; cursor: pointer; }
    input { margin: 1px 0 0; accent-color: var(--ink); flex: none; }
    .done { text-decoration: line-through; color: var(--soft); }
    a, button { pointer-events: auto; color: inherit; font: inherit; background: none; border: 0; padding: 0; margin: 3px 10px 0 0; text-decoration: underline; cursor: pointer; }
  `;
  @property({ attribute: false }) app!: AppState;
  @property({ attribute: false }) item!: Item;
  @property({ attribute: false }) theme!: Theme;
  @property({ type: Boolean, reflect: true }) past = false;
  @property({ type: Boolean, reflect: true }) selected = false;

  override willUpdate() {
    const { item, app } = this;
    this.past = item.occ.end <= app.board.now.day;
    this.selected = app.board.selected === item.occ.block.id;
    const paint = paintFor(item.occ.block, app.store.layers, this.theme);
    // Whole pixels keep the text sharp.
    this.style.transform = `translate(${Math.round(item.x)}px, ${Math.round(item.y)}px)`;
    this.style.width = `${Math.round(item.w)}px`;
    this.style.height = `${Math.round(item.h)}px`;
    this.style.background = mix(paint.fill, this.theme.sheet, 0.2);
    this.style.setProperty('--bar', paint.fill);
  }

  override render() {
    const { occ } = this.item;
    const b = occ.block;
    const editable = this.app.board.editable(b);
    return html`
      <div class="bar" style="background: var(--bar)"></div>
      <h3>${b.title}</h3>
      <p class="time">${shortTime(occ.startMin)} to ${shortTime(occ.endMin % 1440)}${b.rrule ? ', repeats' : ''}</p>
      ${b.checklist?.map((c, i) => html`<label class=${c.done ? 'done' : ''}><input type="checkbox" .checked=${c.done} ?disabled=${!editable} @change=${() => this.toggle(b, i)} />${c.text}</label>`)}
      ${b.notes ? html`<p>${b.notes}</p>` : nothing}
      <div>
        ${b.links?.map((l) => { const url = safeUrl(l.url); return url ? html`<a href=${url} target="_blank" rel="noopener noreferrer">${l.label || url.replace(/^\w+:\/*/, '')}</a>` : nothing; })}
        ${b.attachments?.map((a) => html`<button @click=${() => this.app.openAttachment(a.id, a.name)}>${a.name}</button>`)}
      </div>`;
  }

  private toggle(b: Block, i: number) {
    const checklist = b.checklist!.map((c, n) => (n === i ? { ...c, done: !c.done } : c));
    void this.app.save(`${checklist[i].done ? 'Tick' : 'Untick'} ${checklist[i].text}`, 'blocks', { ...b, checklist });
  }
}
declare global { interface HTMLElementTagNameMap { 'cal-event-card': CalEventCard } }
