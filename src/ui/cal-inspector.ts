import { css, html, LitElement, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { days, describeWhen, formatDay, formatLocal, isTimezone, parseDay, parseLocal, timed } from '../core/dates';
import { newId, type Block, type BlockKind, type Frame, type When } from '../core/types';
import type { AppState } from './app-state';
import { safeUrl } from './cal-event-card';
import { system } from '../design/lit';

const REPEATS: [string, string][] = [['', 'Does not repeat'], ['FREQ=DAILY', 'Every day'], ['FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'Every weekday'], ['FREQ=WEEKLY', 'Every week'], ['FREQ=WEEKLY;INTERVAL=2', 'Every 2 weeks'], ['FREQ=MONTHLY', 'Every month'], ['FREQ=MONTHLY;INTERVAL=3', 'Every 3 months'], ['FREQ=YEARLY', 'Every year']];
const ZONES: string[] = (Intl as any).supportedValuesOf?.('timeZone') ?? [];

/** Details of one block or frame. Every field saves when you leave it, as one undo step. */
@customElement('cal-inspector')
export class CalInspector extends LitElement {
  static override styles = [system, css`
    :host { display: grid; gap: 14px; padding: var(--space-4); width: 340px; max-width: 100%; align-content: start; }
    input.title { font: var(--type-heading); line-height: 1.25; padding: 4px 8px; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .list { display: grid; gap: 5px; }
    .list .row > button { padding: 6px; }
    .list input:not([type]) { padding: 5px 8px; }
    a { color: inherit; overflow-wrap: anywhere; }
    p { margin: 0; white-space: pre-line; overflow-wrap: anywhere; }
    .foot { border-top: 1px solid var(--rule); padding-top: 12px; }
  `];
  @property({ attribute: false }) app!: AppState;
  @property() blockId: string | null = null;
  @property() frameId: string | null = null;
  private refresh = () => this.requestUpdate();
  override connectedCallback() { super.connectedCallback(); this.app.store.addEventListener('change', this.refresh); }
  override disconnectedCallback() { super.disconnectedCallback(); this.app.store.removeEventListener('change', this.refresh); }

  /** Puts the cursor in the title with its text selected, ready to be typed over. */
  async editTitle() {
    await this.updateComplete;
    const input = this.renderRoot.querySelector<HTMLInputElement>('.title');
    input?.focus();
    input?.select();
  }

  override render() {
    const { store, board } = this.app;
    const frame = this.frameId && store.frames.get(this.frameId);
    if (frame) return board.canEdit ? this.frameForm(frame) : html`<div class="row"><h2 class="grow">${frame.title}</h2>${this.close()}</div><p>${describeWhen(days(frame.startDay, frame.endDay))}</p>`;
    const b = this.blockId && store.blocks.get(this.blockId);
    if (!b) return nothing;
    return board.editable(b) ? this.blockForm(b) : this.readOnly(b);
  }

  private close = () => html`<button class="button" aria-label="Close details" @click=${() => this.dispatchEvent(new CustomEvent('close', { bubbles: true }))}>Close</button>`;

  private readOnly(b: Block) {
    const layer = this.app.board.layer(b.layerId);
    return html`
      <div class="row"><h2 class="grow">${b.title}</h2>${this.close()}</div>
      <p>${describeWhen(b.when)}</p>
      <p class="soft">${layer?.name}${b.rrule ? ', repeats' : ''}${layer?.locked && this.app.board.canEdit ? ', on a locked layer' : ''}</p>
      ${b.notes ? html`<p>${b.notes}</p>` : nothing}
      ${b.checklist?.length ? html`<div class="list">${b.checklist.map((c) => html`<label class="check"><input type="checkbox" disabled .checked=${c.done} />${c.text}</label>`)}</div>` : nothing}
      ${b.links?.map((l) => this.link(l.url, l.label))}
      ${b.attachments?.map((a) => html`<button class="button outline" @click=${() => this.app.openAttachment(a.id, a.name)}>${a.name}</button>`)}`;
  }

  private link(url: string, text?: string) {
    const safe = safeUrl(url);
    return safe ? html`<a class="grow" href=${safe} target="_blank" rel="noopener noreferrer">${text || url}</a>` : html`<span class="grow soft">${url}</span>`;
  }

  private blockForm(b: Block) {
    const set = (label: string, patch: Partial<Block>) => void this.app.save(label, 'blocks', { ...b, ...patch });
    const w = b.when;
    const checklist = b.checklist ?? [];
    const links = b.links ?? [];
    const files = b.attachments ?? [];
    const without = <T,>(list: T[], i: number) => { const next = list.filter((_, n) => n !== i); return next.length ? next : undefined; };
    const known = REPEATS.some(([r]) => r === (b.rrule ?? ''));
    const layers = this.app.store.sortedLayers().filter((l) => !l.locked);
    return html`
      <div class="row"><input class="title grow" aria-label="Title" .value=${live(b.title)} @change=${(e: any) => set('Rename block', { title: e.target.value.trim() || 'Untitled' })} />${this.close()}</div>
      <div class="two">
        <label class="field">Layer<select @change=${(e: any) => set('Change layer', { layerId: e.target.value })}>${layers.map((l) => html`<option value=${l.id} ?selected=${l.id === b.layerId}>${l.name}</option>`)}</select></label>
        <label class="field">Type<select @change=${(e: any) => this.setKind(b, e.target.value)}>
          ${([['event', 'Event'], ['span', 'Span of days'], ['milestone', 'Milestone'], ['task', 'Task']] as const).map(([k, n]) => html`<option value=${k} ?selected=${k === b.kind}>${n}</option>`)}</select></label>
      </div>
      <label class="check"><input type="checkbox" .checked=${live(w.type === 'days')} @change=${(e: any) => this.setAllDay(b, e.target.checked)} />All day</label>
      ${w.type === 'days' ? html`
        <div class="two">
          <label class="field">First day<input type="date" .value=${live(formatDay(w.start))} @change=${(e: any) => { const d = parseDay(e.target.value); if (d !== null) set('Change dates', { when: days(d, d + (w.end - w.start)) }); else this.requestUpdate(); }} /></label>
          <label class="field">Last day<input type="date" .value=${live(formatDay(w.end - 1))} @change=${(e: any) => { const d = parseDay(e.target.value); if (d !== null && d >= w.start) set('Change dates', { when: days(w.start, d + 1) }); else this.bad('The last day cannot be before the first.'); }} /></label>
        </div>` : html`
        <label class="field">Starts<input type="datetime-local" .value=${live(w.startLocal)} @change=${(e: any) => this.setTime(b, e.target.value, null, w.tz)} /></label>
        <label class="field">Ends<input type="datetime-local" .value=${live(w.endLocal)} @change=${(e: any) => this.setTime(b, w.startLocal, e.target.value, w.tz)} /></label>
        <label class="field">Timezone<input list="zones" .value=${live(w.tz)} @change=${(e: any) => (isTimezone(e.target.value) ? this.setTime(b, w.startLocal, w.endLocal, e.target.value) : this.bad('Choose a timezone from the list, such as Europe/Lisbon.'))} /></label>
        <datalist id="zones">${ZONES.map((z) => html`<option value=${z}></option>`)}</datalist>`}
      <label class="field">Repeats<select @change=${(e: any) => set('Change repeat', { rrule: e.target.value || undefined, exdates: undefined })}>
        ${REPEATS.map(([r, n]) => html`<option value=${r} ?selected=${r === (b.rrule ?? '')}>${n}</option>`)}
        ${known ? nothing : html`<option value=${b.rrule!} selected>Custom, from an import</option>`}</select></label>
      ${b.rrule ? html`<p class="soft">Changes apply to every repeat.</p>` : nothing}
      <label class="field">Notes<textarea .value=${live(b.notes ?? '')} @change=${(e: any) => set('Edit notes', { notes: e.target.value.trim() || undefined })}></textarea></label>
      <div class="list">
        <span class="soft">Checklist</span>
        ${checklist.map((c, i) => html`<div class="row">
          <input type="checkbox" aria-label="Done: ${c.text}" .checked=${live(c.done)} @change=${() => set('Tick checklist', { checklist: checklist.map((x, n) => (n === i ? { ...x, done: !x.done } : x)) })} />
          <input aria-label="Checklist item" .value=${live(c.text)} @change=${(e: any) => set('Edit checklist', { checklist: checklist.map((x, n) => (n === i ? { ...x, text: e.target.value } : x)) })} />
          <button class="button" aria-label="Remove ${c.text}" @click=${() => set('Remove checklist item', { checklist: without(checklist, i) })}>Remove</button></div>`)}
        <input placeholder="Add an item" aria-label="Add a checklist item" @keydown=${this.enter} @change=${(e: any) => { const text = e.target.value.trim(); e.target.value = ''; if (text) set('Add checklist item', { checklist: [...checklist, { id: newId(), text, done: false }] }); }} />
      </div>
      <div class="list">
        <span class="soft">Links</span>
        ${links.map((l, i) => html`<div class="row">${this.link(l.url, l.label)}<button class="button" aria-label="Remove link" @click=${() => set('Remove link', { links: without(links, i) })}>Remove</button></div>`)}
        <input placeholder="Paste a link" aria-label="Add a link" @keydown=${this.enter} @change=${(e: any) => {
          const text = e.target.value.trim();
          const url = text && (safeUrl(text) ?? (/^[\w-]+(\.[\w-]+)+/.test(text) ? `https://${text}` : null));
          if (url) { e.target.value = ''; set('Add link', { links: [...links, { url }] }); } else if (text) this.app.notify('Links must be a web, email or phone address.');
        }} />
      </div>
      <div class="list">
        <span class="soft">Files</span>
        ${files.map((a, i) => html`<div class="row"><button class="button grow clip outline" style="text-align: left" @click=${() => this.app.openAttachment(a.id, a.name)}>${a.name}</button><button class="button" aria-label="Remove ${a.name}" @click=${() => set(`Remove ${a.name}`, { attachments: without(files, i) })}>Remove</button></div>`)}
        <input type="file" aria-label="Attach a file" @change=${(e: any) => { const f = e.target.files[0]; e.target.value = ''; if (f) void this.app.attach(b, f); }} />
      </div>
      <div class="row foot">
        <button class="button outline" @click=${() => this.app.board.goTo(w.type === 'days' ? w.start : parseLocal(w.startLocal)!.day)}>Show on board</button>
        <button class="button outline" @click=${() => { const c = this.app.duplicate(b); this.dispatchEvent(new CustomEvent('open-block', { detail: { id: c.id, fresh: true }, bubbles: true, composed: true })); }}>Duplicate</button>
        <span class="grow"></span>
        <button class="button danger" @click=${() => this.app.remove(b)}>Delete</button>
      </div>`;
  }

  private enter = (e: KeyboardEvent) => { if (e.key === 'Enter') { (e.target as HTMLElement).blur(); (e.target as HTMLElement).focus(); } };
  private bad(text: string) { this.app.notify(text); this.requestUpdate(); }

  private setTime(b: Block, start: string, end: string | null, tz: string) {
    const old = b.when as Extract<When, { type: 'timed' }>;
    const s = parseLocal(start);
    if (!s) return this.requestUpdate();
    // Moving the start keeps the length.
    const a = parseLocal(old.startLocal)!, z = parseLocal(old.endLocal)!;
    const finish = end ?? formatLocal(s.day, s.min + (z.day - a.day) * 1440 + z.min - a.min);
    if (!parseLocal(finish) || finish < start) return this.bad('The end cannot be before the start.');
    void this.app.save('Change time', 'blocks', { ...b, when: timed(start.slice(0, 16), finish.slice(0, 16), tz) });
  }

  private setAllDay(b: Block, allDay: boolean) {
    const w = b.when;
    if (allDay === (w.type === 'days')) return;
    let when: When;
    if (w.type === 'days') when = timed(formatLocal(w.start, 9 * 60), formatLocal(w.end - 1, 10 * 60), this.app.board.tz);
    else {
      const s = parseLocal(w.startLocal)!, e = parseLocal(w.endLocal)!;
      when = days(s.day, e.min === 0 && e.day > s.day ? e.day : e.day + 1);
    }
    const kind: BlockKind = b.kind === 'span' && !allDay ? 'event' : b.kind === 'event' && allDay ? 'span' : b.kind;
    void this.app.save(allDay ? 'Make all day' : 'Set a time', 'blocks', { ...b, when, kind, exdates: undefined });
  }
  private setKind(b: Block, kind: BlockKind) {
    const w = b.when;
    const when = kind === 'milestone' ? days(w.type === 'days' ? w.start : parseLocal(w.startLocal)!.day, 0) : w;
    void this.app.save('Change type', 'blocks', { ...b, kind, when });
  }

  private frameForm(f: Frame) {
    const set = (label: string, patch: Partial<Frame>) => void this.app.save(label, 'frames', { ...f, ...patch });
    return html`
      <div class="row"><input class="title grow" aria-label="Frame title" .value=${live(f.title)} @change=${(e: any) => set('Rename frame', { title: e.target.value.trim() || 'Untitled' })} />${this.close()}</div>
      <label class="field">Type<select @change=${(e: any) => set('Change frame type', { kind: e.target.value })}>${([['trip', 'Trip'], ['quarter', 'Quarter'], ['custom', 'Other']] as const).map(([k, n]) => html`<option value=${k} ?selected=${k === f.kind}>${n}</option>`)}</select></label>
      <div class="two">
        <label class="field">First day<input type="date" .value=${live(formatDay(f.startDay))} @change=${(e: any) => { const d = parseDay(e.target.value); if (d !== null && d < f.endDay) set('Change frame dates', { startDay: d }); else this.bad('The first day cannot be after the last.'); }} /></label>
        <label class="field">Last day<input type="date" .value=${live(formatDay(f.endDay - 1))} @change=${(e: any) => { const d = parseDay(e.target.value); if (d !== null && d >= f.startDay) set('Change frame dates', { endDay: d + 1 }); else this.bad('The last day cannot be before the first.'); }} /></label>
      </div>
      <p class="soft">Collapsing folds everything that lies fully inside these dates into one band.</p>
      <div class="row foot">
        <button class="button primary" @click=${() => set(`${f.collapsed ? 'Expand' : 'Collapse'} ${f.title}`, { collapsed: !f.collapsed })}>${f.collapsed ? 'Expand' : 'Collapse'}</button>
        <button class="button outline" @click=${() => this.app.board.showFrame(f)}>Show on board</button>
        <span class="grow"></span>
        <button class="button danger" @click=${() => { void this.app.store.commit(`Delete frame ${f.title}`, [{ store: 'frames', id: f.id, doc: null }]); this.app.notify(`Deleted the ${f.title} frame. Its blocks are still there.`, { label: 'Undo', run: () => this.app.undo() }); }}>Delete</button>
      </div>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'cal-inspector': CalInspector } }
