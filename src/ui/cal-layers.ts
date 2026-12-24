import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { newId, type Frame, type Layer } from '../core/types';
import type { AppState } from './app-state';
import { controls } from './styles';

const NEW_COLORS = ['#5b4bc4', '#3f7d20', '#c0392b', '#1b6f9c', '#7a5c3e', '#444f57'];

/** Layer overlays and frames. Showing or hiding is remembered on this device only; the rest is shared. */
@customElement('cal-layers')
export class CalLayers extends LitElement {
  static override styles = [controls, css`
    :host { display: block; padding: 16px; width: 340px; max-width: 100%; }
    ul { list-style: none; margin: 10px 0 14px; padding: 0; display: grid; gap: 2px; }
    .swatch { width: 26px; height: 17px; border-radius: 3px; border: 0; flex: none; padding: 0; }
    .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .edit { display: grid; gap: 10px; padding: 10px 0 14px 25px; }
    input[type="color"] { width: 46px; height: 32px; padding: 2px; border: 1px solid var(--strong-rule); border-radius: 4px; background: var(--sheet); }
    .check { display: flex; gap: 8px; align-items: start; }
    .check small { display: block; font-size: 13.5px; color: var(--soft); }
    h2 + p { margin: 4px 0 0; }
    section + section { border-top: 1px solid var(--rule); padding-top: 14px; }
  `];
  @property({ attribute: false }) app!: AppState;
  @state() private editing: string | null = null;
  private refresh = () => this.requestUpdate();
  override connectedCallback() {
    super.connectedCallback();
    this.app.store.addEventListener('change', this.refresh);
    this.app.board.addEventListener('view', this.refresh);
  }
  override disconnectedCallback() {
    super.disconnectedCallback();
    this.app.store.removeEventListener('change', this.refresh);
    this.app.board.removeEventListener('view', this.refresh);
  }

  override render() {
    const { store, board } = this.app;
    const layers = store.sortedLayers();
    const frames = [...store.frames.values()].sort((a, b) => a.startDay - b.startDay);
    return html`
      <section>
        <h2>Layers</h2>
        <ul>${layers.map((l, i) => html`
          <li>
            <div class="row">
              <input type="checkbox" id=${l.id} .checked=${board.isVisible(l.id)} @change=${() => board.toggleLayer(l.id)} />
              <span class="swatch" style="background: ${l.color}"></span>
              <label class="grow name" for=${l.id}>${l.name}${l.private ? html` <span class="soft">private</span>` : nothing}${l.locked ? html` <span class="soft">locked</span>` : nothing}</label>
              ${board.canEdit ? html`<button aria-expanded=${this.editing === l.id} aria-label="Edit ${l.name}" @click=${() => (this.editing = this.editing === l.id ? null : l.id)}>Edit</button>` : nothing}
            </div>
            ${this.editing === l.id && board.canEdit ? this.editor(l, layers, i) : nothing}
          </li>`)}
        </ul>
        ${board.canEdit ? html`<button class="edge" @click=${this.add}>Add layer</button>` : nothing}
      </section>
      <section style="margin-top: 16px">
        <h2>Frames</h2>
        <p class="soft">A frame marks out a trip or a quarter. Collapse it to fold everything inside into one band.</p>
        <ul>${frames.map((f) => html`
          <li class="row">
            <input type="checkbox" id=${f.id} .checked=${!f.collapsed} ?disabled=${!board.canEdit} title="Expanded" @change=${() => this.toggleFrame(f)} />
            <label class="grow name" for=${f.id}>${f.title}</label>
            <button @click=${() => board.showFrame(f)}>Show</button>
            <button @click=${() => this.dispatchEvent(new CustomEvent('open-frame', { detail: f, bubbles: true, composed: true }))}>${board.canEdit ? 'Edit' : 'Details'}</button>
          </li>`)}
        </ul>
        ${board.canEdit ? html`<button class="edge" @click=${() => this.dispatchEvent(new CustomEvent('command', { detail: 'add-frame', bubbles: true, composed: true }))}>Add frame</button>` : nothing}
      </section>`;
  }

  private editor(l: Layer, all: Layer[], i: number) {
    const set = (label: string, patch: Partial<Layer>) => void this.app.save(label, 'layers', { ...l, ...patch });
    const count = [...this.app.store.blocks.values()].filter((b) => b.layerId === l.id).length;
    return html`<div class="edit">
      <div class="row">
        <input aria-label="Layer name" .value=${l.name} @change=${(e: any) => e.target.value.trim() && set(`Rename ${l.name}`, { name: e.target.value.trim() })} />
        <input type="color" aria-label="Layer color" .value=${l.color} @change=${(e: any) => set(`Recolor ${l.name}`, { color: e.target.value })} />
      </div>
      <label class="check"><input type="checkbox" .checked=${l.private} @change=${(e: any) => set(`Change who sees ${l.name}`, { private: e.target.checked })} />
        <span>Private<small>Only devices that can edit see it. It never appears on wall screens.</small></span></label>
      <label class="check"><input type="checkbox" .checked=${l.locked} @change=${(e: any) => set(e.target.checked ? `Lock ${l.name}` : `Unlock ${l.name}`, { locked: e.target.checked })} />
        <span>Locked<small>Blocks stay put and cannot be edited.</small></span></label>
      <div class="row">
        <button class="edge" ?disabled=${i === 0} @click=${() => this.swap(all, i, i - 1)}>Move up</button>
        <button class="edge" ?disabled=${i === all.length - 1} @click=${() => this.swap(all, i, i + 1)}>Move down</button>
        <button class="danger" ?disabled=${all.length === 1} @click=${() => this.removeLayer(l)}>${count ? `Delete with ${count} ${count === 1 ? 'block' : 'blocks'}` : 'Delete'}</button>
      </div>
    </div>`;
  }

  private swap(all: Layer[], a: number, b: number) {
    const order = [...all];
    [order[a], order[b]] = [order[b], order[a]];
    void this.app.store.commit('Reorder layers', order.map((l, i) => ({ store: 'layers', id: l.id, doc: { ...l, order: i } })));
  }
  private removeLayer(l: Layer) {
    const blocks = [...this.app.store.blocks.values()].filter((b) => b.layerId === l.id);
    void this.app.store.commit(`Delete layer ${l.name}`, [...blocks.map((b) => ({ store: 'blocks' as const, id: b.id, doc: null })), { store: 'layers', id: l.id, doc: null }]);
    this.app.notify(`Deleted the ${l.name} layer`, { label: 'Undo', run: () => this.app.undo() });
  }
  private add = () => {
    const n = this.app.store.layers.size;
    const l: Layer = { id: newId(), name: 'New layer', color: NEW_COLORS[n % NEW_COLORS.length], order: Math.max(-1, ...[...this.app.store.layers.values()].map((x) => x.order)) + 1, private: false, locked: false };
    void this.app.save('Add layer', 'layers', l);
    this.editing = l.id;
  };
  private toggleFrame(f: Frame) { void this.app.save(`${f.collapsed ? 'Expand' : 'Collapse'} ${f.title}`, 'frames', { ...f, collapsed: !f.collapsed }); }
}
declare global { interface HTMLElementTagNameMap { 'cal-layers': CalLayers } }
