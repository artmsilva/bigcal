import { deepEqual, type AnyDoc, type StoreName } from '../core/types';

/** An edit made on a device. Values are compared, not revisions, so it survives a server restore. */
export interface PushChange {
  store: StoreName;
  id: string;
  /** Changed fields, with null for a removed field. The whole value is null for a deletion. */
  fields: Record<string, unknown> | null;
  /** What those fields were when the device last heard from the server. Null for a new document. */
  base: Record<string, unknown> | null;
  /**
   * Versions this device sent earlier without hearing back, null being a deletion. One may have arrived and only
   * the reply been lost, so finding one of them on the server is not somebody else's edit.
   */
  tried?: (Record<string, unknown> | null)[];
}

export interface MergeResult {
  doc: AnyDoc | null;
  changed: boolean;
  /** What the device wanted that the server did not take. */
  lost: Record<string, unknown> | null;
}

const clean = (doc: Record<string, unknown>) => Object.fromEntries(Object.entries(doc).filter(([, v]) => v !== null && v !== undefined)) as unknown as AnyDoc;

const content = (doc: Record<string, unknown> | null) => { const { updatedAt: _, ...rest } = clean(doc ?? {}) as any; return rest; };

/** Merges field by field. When both sides changed a field, the server's value stays. */
export function mergeChange(current: AnyDoc | null, change: PushChange): MergeResult {
  const { fields, base, tried = [] } = change;
  if (fields === null) {
    if (!current) return { doc: null, changed: false, lost: null };
    const now = content(current as any);
    return [base, ...tried].some((v) => deepEqual(now, content(v))) ? { doc: null, changed: true, lost: null } : { doc: current, changed: false, lost: { deleted: true } };
  }
  if (!current) {
    // Deleted on the server while edited here: the deletion stays. A new document has no base.
    return base === null || tried.includes(null) ? { doc: clean({ ...fields, id: change.id }), changed: true, lost: null } : { doc: null, changed: false, lost: fields };
  }
  const next: Record<string, unknown> = { ...current };
  const lost: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'id' || k === 'updatedAt') continue;
    const now = (current as any)[k] ?? null;
    if (deepEqual(now, v)) continue;
    if ([base, ...tried].some((was) => was && deepEqual(now, was[k] ?? null))) next[k] = v;
    else lost[k] = v;
  }
  const doc = clean(next);
  const changed = !deepEqual(doc, current);
  if (changed && 'updatedAt' in current) (doc as any).updatedAt = Math.max(current.updatedAt, Number(fields.updatedAt) || 0);
  return { doc: changed ? doc : current, changed, lost: Object.keys(lost).length ? lost : null };
}

export function diffChange(store: StoreName, id: string, local: AnyDoc | null, base: AnyDoc | null, tried: (AnyDoc | null)[] = []): PushChange | null {
  const more = tried.length ? { tried: tried as PushChange['tried'] } : {};
  if (!local) return base || tried.some(Boolean) ? { store, id, fields: null, base: base as any, ...more } : null;
  if (!base) return { store, id, fields: local as any, base: null, ...more };
  // The server may hold any of these. After an unanswered deletion it may hold nothing, and needs the whole document.
  const seen = [base, ...tried];
  const fields: Record<string, unknown> = {};
  const was: Record<string, unknown> = {};
  for (const k of new Set([local, ...seen].flatMap((d) => Object.keys(d ?? {})))) {
    const a = (local as any)[k] ?? null;
    if (seen.some((d) => !d || !deepEqual(a, (d as any)[k] ?? null))) { fields[k] = a; was[k] = (base as any)[k] ?? null; }
  }
  return Object.keys(fields).some((k) => k !== 'updatedAt') ? { store, id, fields, base: was, ...more } : null;
}
