import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { sha } from './db';

export const plainIp = (ip: string | undefined) => (ip ?? '').replace(/^::ffff:/, '');

/** Home networks, this machine and container networks. */
export function isPrivateIp(raw: string | undefined): boolean {
  const ip = plainIp(raw);
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  return isIP(ip) === 6 && /^(::1$|f[cd]|fe[89ab])/i.test(ip);
}

/** Refusing public names stops a website from pointing its own domain at this server. */
export function isHomeHost(host: string | undefined, extra: string[] = []): boolean {
  const name = (host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  return !!name && (isIP(name) > 0 || !name.includes('.') || /\.(local|lan|home|internal|home\.arpa)$/.test(name) || extra.includes(name));
}

export const samePasscode = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

/** Four free tries, then waits that double up to 15 minutes. */
export class Throttle {
  private tries = new Map<string, { fails: number; until: number }>();
  constructor(private now = Date.now) {}
  /** Seconds to wait, or 0. */
  wait(who: string): number {
    const t = this.tries.get(who);
    return t && t.until > this.now() ? Math.ceil((t.until - this.now()) / 1000) : 0;
  }
  fail(who: string) {
    const t = this.tries.get(who) ?? { fails: 0, until: 0 };
    t.fails++;
    if (t.fails > 4) t.until = this.now() + Math.min(900, 2 ** (t.fails - 4)) * 1000;
    if (this.tries.size > 5000) this.tries.clear();
    this.tries.set(who, t);
  }
  clear(who: string) { this.tries.delete(who); }
}
