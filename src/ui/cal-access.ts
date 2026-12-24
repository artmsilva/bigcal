import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import type { AnyDoc } from '../core/types';
import type { ConflictRow, Device } from '../sync/home-adapter';
import type { AppState } from './app-state';
import { system } from '../design/lit';

const FIELD: Record<string, string> = { title: 'title', when: 'dates', notes: 'notes', layerId: 'layer', checklist: 'checklist', links: 'links', attachments: 'files', kind: 'type', rrule: 'repeat', name: 'name', color: 'color', order: 'order', deleted: 'deletion' };

/** Where the board is saved, unlocking for editing, devices with access, and changes that lost out in a clash. */
@customElement('cal-access')
export class CalAccess extends LitElement {
  static override styles = [system, css`
    dialog { width: 460px; padding: var(--space-5); }
    p { margin: 8px 0 14px; }
    form { display: grid; gap: 12px; }
    h3 { margin: 20px 0 6px; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
    .foot { margin-top: 20px; justify-content: end; }
  `];
  @property({ attribute: false }) app!: AppState;
  @state() private devices: Device[] = [];
  @state() private conflicts: ConflictRow[] = [];
  @state() private error = '';
  @state() private busy = false;
  @query('dialog') private dialog!: HTMLDialogElement;

  show() {
    this.error = '';
    if (!this.dialog.open) this.dialog.showModal();
    void this.load();
    this.requestUpdate();
  }
  private async load() {
    this.devices = [];
    this.conflicts = [];
    if (this.app.where === 'device' || !this.app.board.canEdit) return;
    try { [this.devices, this.conflicts] = await Promise.all([this.app.home.devices(), this.app.home.conflicts()]); } catch (e) { this.error = (e as Error).message; }
  }

  override render() {
    const { where, board, hello } = this.app;
    const guess = `${/iPhone|iPad|Android|Mac|Windows|Linux/.exec(navigator.userAgent)?.[0] ?? 'Device'}`;
    return html`<dialog aria-labelledby="t">
      <h2 id="t">${where === 'device' ? 'Saved on this device' : board.canEdit ? 'Shared at home' : 'View only'}</h2>
      ${where === 'device' ? html`<p>This page did not come from a calendar server, so the board is kept in this browser only. Save a backup now and then from Add or find.</p>`
        : where === 'offline' ? html`<p>The calendar server cannot be reached. You can keep working here; changes are sent when it is back.</p>`
        : board.canEdit ? html`<p>Changes go to every device on your home network. Private layers only go to devices that can edit.</p>`
        : html`<p>Anyone on the home network can look at this board. Enter the passcode to edit from this device.</p>`}
      ${where !== 'device' && !board.canEdit ? hello && !hello.passcodeSet ? html`<p>No passcode has been set yet. Set one in the app's configuration in Home Assistant, then come back.</p>` : html`
        <form @submit=${this.unlock}>
          <label class="field">Passcode<input type="password" name="passcode" autocomplete="current-password" required /></label>
          <label class="field">Name for this device<input name="device" value=${guess} maxlength="60" required /></label>
          <button class="button primary" ?disabled=${this.busy}>Unlock editing</button>
        </form>` : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.conflicts.length ? html`<h3>Changes that were not used</h3>
        <p class="soft">Two devices changed the same thing. The first to arrive was kept.</p>
        <ul>${this.conflicts.map((c) => html`<li class="row"><span class="grow">${c.title}: ${Object.keys(c.lost).filter((k) => k !== 'updatedAt' && k !== 'id').map((k) => FIELD[k] ?? k).join(', ')}</span>
          <button class="button outline" @click=${() => this.use(c)}>Use instead</button><button class="button" @click=${() => this.dismiss(c)}>Dismiss</button></li>`)}</ul>` : nothing}
      ${this.devices.length ? html`<h3>Devices that can edit</h3>
        <ul>${this.devices.map((d) => html`<li class="row"><span class="grow">${d.name} ${d.current ? html`<span class="soft">this one</span>` : html`<span class="soft">last used ${new Date(d.seen).toLocaleDateString()}</span>`}</span>
          <button class="button" @click=${() => this.revoke(d)}>${d.current ? 'Stop editing here' : 'Remove'}</button></li>`)}</ul>` : nothing}
      <div class="row foot"><button class="button outline" @click=${() => this.dialog.close()}>Close</button></div>
    </dialog>`;
  }

  private unlock = async (e: SubmitEvent) => {
    e.preventDefault();
    const form = new FormData(e.target as HTMLFormElement);
    this.busy = true;
    this.error = '';
    try {
      await this.app.unlock(String(form.get('passcode')), String(form.get('device')));
      this.app.notify('This device can edit now.');
      this.dialog.close();
    } catch (err) {
      this.error = err instanceof TypeError ? 'The calendar server cannot be reached.' : (err as Error).message;
    }
    this.busy = false;
  };
  private async revoke(d: Device) {
    try {
      if (d.current) { await this.app.lock(); this.dialog.close(); this.app.notify('This device can only view now.'); }
      else { await this.app.home.removeDevice(d.id); await this.load(); }
    } catch (e) { this.error = (e as Error).message; }
  }
  private async use(c: ConflictRow) {
    const { store } = this.app;
    const now = store.map(c.store).get(c.docId) as AnyDoc | undefined;
    const doc = c.lost.deleted ? null : (Object.fromEntries(Object.entries({ ...now, ...c.lost, id: c.docId }).filter(([, v]) => v !== null)) as unknown as AnyDoc);
    if (doc && !now && !('when' in doc || 'name' in doc || 'startDay' in doc)) { this.error = 'That block has since been deleted, and only part of it was kept.'; return; }
    await store.commit(`Use other version of ${c.title}`, [{ store: c.store, id: c.docId, doc }]);
    await this.dismiss(c);
  }
  private async dismiss(c: ConflictRow) {
    try { await this.app.home.dismissConflict(c.id); await this.load(); } catch (e) { this.error = (e as Error).message; }
  }
}
declare global { interface HTMLElementTagNameMap { 'cal-access': CalAccess } }
