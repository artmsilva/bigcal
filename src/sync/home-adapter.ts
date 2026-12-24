import type { Cursor } from '../store/db';
import type { PullResult, Role, SyncAdapter } from './adapter';
import type { PushChange } from './merge';

const TOKEN = 'bigcal-token';

export interface Hello { app: string; role: Role; passcodeSet: boolean; viaHomeAssistant: boolean }
export interface Device { id: string; name: string; created: number; seen: number; current: boolean }
export interface ConflictRow { id: number; store: 'blocks' | 'layers' | 'frames'; docId: string; title: string; lost: Record<string, unknown>; at: number }

/** Talks to the calendar server this page was loaded from. Paths are relative, so it also works inside Home Assistant. */
export class HomeAdapter implements SyncAdapter {
  readonly id = 'home';
  private base = new URL('api/', document.baseURI);
  /** `anonymous` ignores a saved passcode, so a wall screen only ever shows public layers. */
  constructor(private anonymous = false) {}

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('X-Bigcal', '1');
    const token = this.anonymous ? null : readToken();
    if (token) headers.set('X-Bigcal-Token', token);
    const res = await fetch(new URL(path, this.base), { ...init, headers, signal: AbortSignal.timeout(20000) });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error ?? `The calendar server answered ${res.status}.`);
    }
    return res;
  }

  /** Null when this page is not served by a calendar server. Throws when the server cannot be reached. */
  async hello(): Promise<Hello | null> {
    const res = await fetch(new URL('hello', this.base), { signal: AbortSignal.timeout(8000) });
    const body = res.ok ? await res.json().catch(() => null) : null;
    return body?.app === 'bigcal' ? body : null;
  }

  async pull(c: Cursor | null): Promise<PullResult> {
    const q = c ? `?${new URLSearchParams({ epoch: c.epoch, since: String(c.rev), role: c.role })}` : '';
    return (await this.call(`changes${q}`)).json();
  }
  async push(changes: PushChange[]) {
    return (await this.call('changes', { method: 'POST', body: JSON.stringify({ changes }) })).json();
  }
  async putFile(id: string, blob: Blob) { await this.call(`files/${id}`, { method: 'PUT', body: blob }); }
  async getFile(id: string) { return (await this.call(`files/${id}`)).blob(); }

  async unlock(passcode: string, name: string) {
    const { token } = await (await this.call('unlock', { method: 'POST', body: JSON.stringify({ passcode, name }) })).json();
    localStorage.setItem(TOKEN, token);
  }
  async lock() {
    const me = (await this.devices()).find((d) => d.current);
    if (me) await this.call(`devices/${me.id}`, { method: 'DELETE' });
    localStorage.removeItem(TOKEN);
  }
  hasToken = () => !!readToken();
  devices = async (): Promise<Device[]> => (await this.call('devices')).json();
  removeDevice = async (id: string) => void (await this.call(`devices/${id}`, { method: 'DELETE' }));
  conflicts = async (): Promise<ConflictRow[]> => (await this.call('conflicts')).json();
  dismissConflict = async (id: number) => void (await this.call(`conflicts/${id}`, { method: 'DELETE' }));

  /** Listens for changes, reconnects by itself, and also asks once a minute in case a message was lost. */
  subscribe(onChange: () => void): () => void {
    let stopped = false;
    let tries = 0;
    let ws: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const connect = () => {
      if (stopped) return;
      const url = new URL('live', this.base);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(url);
      ws.onmessage = () => { tries = 0; onChange(); };
      ws.onclose = () => { timer = setTimeout(connect, Math.min(30000, 1000 * 2 ** tries++)); };
    };
    connect();
    const poll = setInterval(onChange, 60000);
    const wake = () => { if (!document.hidden) onChange(); };
    addEventListener('online', onChange);
    document.addEventListener('visibilitychange', wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(poll);
      removeEventListener('online', onChange);
      document.removeEventListener('visibilitychange', wake);
      ws?.close();
    };
  }
}

function readToken(): string | null {
  try { return localStorage.getItem(TOKEN); } catch { return null; }
}
