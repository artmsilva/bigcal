import { css, html, LitElement, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { AppState } from './app-state';
import { system } from '../design/lit';

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl+';

const STATUS = {
  device: ['On this device', 'No calendar server was found, so this board is saved only in this browser.'],
  connecting: ['Connecting', 'Looking for the calendar server.'],
  synced: ['Up to date', 'Every change is on the calendar server.'],
  syncing: ['Up to date', 'Every change is on the calendar server.'],
  offline: ['Offline', 'The calendar server cannot be reached. Changes are kept here and sent when it is back.'],
} as const;

/** Fires "command" with the id of the command to run. */
@customElement('cal-toolbar')
export class CalToolbar extends LitElement {
  static override styles = [system, css`
    :host { gap: var(--space-1); padding: 6px 14px; }
    h1 { font: var(--type-heading); margin: 0 14px 0 0; min-width: 5.2em; white-space: nowrap; }
    .gap { flex: 1; }
    .status { font: var(--type-small); color: var(--soft); }
    .status.off { color: var(--now); }
    kbd { margin-left: 6px; }
    .break { display: none; }
    @media (max-width: 860px) {
      :host { gap: 0; padding: 4px 8px; }
      h1 { font-size: 22px; min-width: 0; margin-right: 6px; }
      .wide { display: none; }
      .button { padding: 8px 7px; }
    }
    /* A phone on its side has no height to spare, so it keeps one row. Everything else narrow gets two. */
    @media (max-width: 860px) and (min-width: 640px) and (max-height: 480px) { .roomy { display: none; } }
    @media (max-width: 639px), (max-width: 860px) and (min-height: 481px) {
      :host { flex-wrap: wrap; }
      h1 { flex: 1 1 0; overflow: hidden; text-overflow: ellipsis; padding-left: 8px; line-height: 1.2; }
      .status { order: 1; max-width: 9em; overflow: hidden; text-overflow: ellipsis; }
      .primary { order: 2; }
      .break { display: block; order: 3; flex-basis: 100%; }
      .view { order: 4; }
      .gap, .roomy { order: 5; }
      .layers { order: 6; }
    }
    @media (max-width: 480px) { .roomy { display: none; } }
    @media (max-width: 360px) { h1 { font-size: 18px; padding-left: 6px; margin-right: 0; } .status { padding-inline: 5px; } }
  `];
  @property({ attribute: false }) app!: AppState;
  private refresh = () => this.requestUpdate();

  override connectedCallback() {
    super.connectedCallback();
    // Styled by the app around it, like any other bar.
    this.classList.add('bar');
    this.app.board.addEventListener('camera', this.refresh);
    this.app.board.addEventListener('view', this.refresh);
    this.app.store.addEventListener('change', this.refresh);
    this.app.addEventListener('sync', this.refresh);
  }
  override disconnectedCallback() {
    super.disconnectedCallback();
    this.app.board.removeEventListener('camera', this.refresh);
    this.app.board.removeEventListener('view', this.refresh);
    this.app.store.removeEventListener('change', this.refresh);
    this.app.removeEventListener('sync', this.refresh);
  }

  private run = (id: string) => () => this.dispatchEvent(new CustomEvent('command', { detail: id, bubbles: true, composed: true }));

  override render() {
    const { board, store, where } = this.app;
    const [text, title] = STATUS[where];
    const viewer = !board.canEdit && where !== 'device';
    return html`
      <h1 aria-live="polite">${board.context}</h1>
      <button class="button view" @click=${this.run('today')}>Today</button>
      <button class="button view" @click=${this.run('year')} title="1">Year</button>
      <button class="button view" @click=${this.run('month')} title="2">Month</button>
      <button class="button view" @click=${this.run('hours')} title="3">Hours</button>
      <button class="button wide soft" @click=${this.run('reset-zoom')} title="Set zoom to 100% (0)">${Math.round(board.camera.zoom * 100)}%</button>
      <span class="gap"></span><span class="break"></span>
      ${board.canEdit ? html`
        <button class="button roomy" ?disabled=${!store.undoLabel} title=${store.undoLabel ? `Undo: ${store.undoLabel}` : 'Nothing to undo'} @click=${this.run('undo')}>Undo</button>
        <button class="button roomy" ?disabled=${!store.redoLabel} title=${store.redoLabel ? `Redo: ${store.redoLabel}` : 'Nothing to redo'} @click=${this.run('redo')}>Redo</button>` : nothing}
      <button class="button status ${where === 'offline' ? 'off' : ''}" title=${title} @click=${this.run('access')}>${viewer ? (where === 'offline' ? 'Offline, view only' : 'View only') : text}</button>
      <button class="button layers" @click=${this.run('layers')}>Layers</button>
      <button class="button primary" @click=${this.run('palette')}>${board.canEdit ? 'Add or find' : 'Find'}<kbd class="wide" style="color: inherit; opacity: .7">${MOD}K</kbd></button>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'cal-toolbar': CalToolbar } }
