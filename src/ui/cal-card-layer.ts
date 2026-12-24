import { css, html, LitElement } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import type { Item } from '../layout/scene';
import type { Theme } from '../render/theme';
import type { AppState } from './app-state';
import './cal-event-card';

/** Mounts cards only for the hour blocks on screen. Dragging passes through to the board beneath. */
@customElement('cal-card-layer')
export class CalCardLayer extends LitElement {
  static override styles = css`:host { pointer-events: none; overflow: hidden; }`;
  @property({ attribute: false }) app!: AppState;
  @property({ attribute: false }) items: Item[] = [];
  @property({ attribute: false }) theme!: Theme;
  override render() {
    return repeat(this.items, (i) => `${i.occ.key}/${i.day}`, (i) => html`<cal-event-card .app=${this.app} .item=${i} .theme=${this.theme}></cal-event-card>`);
  }
}
