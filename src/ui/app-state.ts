import { Board } from '../interact/board';
import { newId, type Block, type Frame, type Layer, type StoreName } from '../core/types';
import { Db } from '../store/db';
import { Store } from '../store/store';
import type { Role } from '../sync/adapter';
import { SyncEngine } from '../sync/engine';
import { HomeAdapter, type Hello } from '../sync/home-adapter';

export type Where = 'device' | 'connecting' | 'synced' | 'syncing' | 'offline';

/** Everything the components share. Events: "notice" (CustomEvent<Notice>) and "sync". */
export interface Notice { text: string; action?: { label: string; run: () => void } }

export class AppState extends EventTarget {
  hello: Hello | null = null;
  engine: SyncEngine | null = null;
  readonly home = new HomeAdapter();
  private channel: BroadcastChannel | null;

  private constructor(readonly db: Db, readonly store: Store, readonly board: Board, demo: boolean) {
    super();
    this.channel = !demo && 'BroadcastChannel' in globalThis ? new BroadcastChannel('bigcal') : null;
  }

  /** A demo starts empty every time, in storage of its own, and never looks for a server. */
  static async start(demo = false): Promise<AppState> {
    const db = await Db.open(demo ? 'bigcal-demo' : undefined);
    if (demo) await db.clear();
    const store = await Store.open(db);
    const app = new AppState(db, store, new Board(store, await db.view()), demo);
    store.announce = () => app.channel?.postMessage('changed');
    app.channel?.addEventListener('message', () => void store.idle().then(() => store.reload()));
    store.addEventListener('error', (e) => app.notify((e as CustomEvent<string>).detail));

    let timer: ReturnType<typeof setTimeout>;
    app.board.addEventListener('camera', () => {
      clearTimeout(timer);
      timer = setTimeout(() => void db.saveView(app.board.view), 300);
    });
    app.board.addEventListener('view', () => void db.saveView(app.board.view));
    setInterval(() => app.board.tick(), 5000);
    if (!demo) void app.connect();
    return app;
  }

  /** Looks for a calendar server behind this page. Without one, everything stays on this device. */
  private async connect() {
    const known = (await this.db.cursor('home')) !== null;
    if (known) this.board.canEdit = (await this.db.cursor('home'))!.role === 'editor';
    try {
      this.hello = await this.home.hello();
    } catch {
      // Not reachable right now. If this device has synced before, keep trying.
    }
    if (!this.hello && !known) return void this.dispatchEvent(new Event('sync'));
    const engine = (this.engine = new SyncEngine(this.store, this.home, this.db));
    engine.addEventListener('status', () => {
      if (engine.role) this.board.canEdit = engine.role === 'editor';
      this.dispatchEvent(new Event('sync'));
    });
    engine.addEventListener('conflict', () => this.notify('Someone else changed the same thing first, so their version was kept.', { label: 'Review', run: () => this.dispatchEvent(new Event('review')) }));
    engine.start();
  }

  get where(): Where { return this.engine ? this.engine.status : 'device'; }
  get role(): Role { return this.board.canEdit ? 'editor' : 'viewer'; }

  async unlock(passcode: string, name: string) {
    await this.home.unlock(passcode, name);
    await this.engine?.sync();
  }
  async lock() {
    await this.home.lock();
    await this.engine?.sync();
  }

  notify(text: string, action?: Notice['action']) { this.dispatchEvent(new CustomEvent<Notice>('notice', { detail: { text, action } })); }

  save(label: string, store: StoreName, doc: Block | Layer | Frame) { return this.store.commit(label, [{ store, id: doc.id, doc }]); }

  undo() { const l = this.store.undo(); this.notify(l ? `Undid: ${l}` : 'Nothing to undo.'); }
  redo() { const l = this.store.redo(); this.notify(l ? `Redid: ${l}` : 'Nothing to redo.'); }

  remove(b: Block) {
    void this.store.commit(`Delete ${b.title}`, [{ store: 'blocks', id: b.id, doc: null }]);
    this.notify(`Deleted ${b.title}`, { label: 'Undo', run: () => this.undo() });
  }
  duplicate(b: Block): Block {
    const { source: _, ...rest } = b;
    const copy: Block = { ...rest, id: newId() };
    void this.save(`Duplicate ${b.title}`, 'blocks', copy);
    this.board.select(copy.id);
    return copy;
  }

  async attach(b: Block, file: File) {
    if (file.size > 25 * 1024 * 1024) return this.notify(`${file.name} is over the 25 MB limit.`);
    const ref = { id: newId().toLowerCase(), name: file.name, type: file.type, size: file.size };
    await this.db.saveFile({ id: ref.id, blockId: b.id, blob: file, uploaded: false });
    const now = this.store.blocks.get(b.id);
    if (now) await this.save(`Attach ${file.name}`, 'blocks', { ...now, attachments: [...(now.attachments ?? []), ref] });
  }
  async openAttachment(id: string, name: string) {
    try {
      const blob = (await this.db.file(id))?.blob ?? (await this.home.getFile(id));
      download(blob, name);
    } catch {
      this.notify(`${name} is not on this device and the calendar server cannot be reached.`);
    }
  }
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
