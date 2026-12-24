import { deepEqual, type AnyDoc, type StoreName } from '../core/types';

/** An edit made on a device. Values are compared, not revisions, so it survives a server restore. */
export interface PushChange {
  store: StoreName;
  id: string;
  /** Changed fields, with null for a removed field. The whole value is null for a deletion. */
  fields: Record<string, unknown> | null;
  /** What those fields were when the device last heard from the server. Null for a new document. */
  base: Record<string, unknown> | null;
}

export interface MergeResult {
  doc: AnyDoc | null;
  changed: boolean;
  /** What the device wanted that the server did not take. */
  lost: Record<string, unknown> | null;
}

const clean = (doc: Record<string, unknown>) => Object.fromEntries(Object.entries(doc).filter(([, v]) => v !== null && v !== undefined)) as unknown as AnyDoc;

/** Merges field by field. When both sides changed a field, the server's value stays. */
export function mergeChange(current: AnyDoc | null, change: PushChange): MergeResult {
  const { fields, base } = change;
  if (fields === null) {
    if (!current) return { doc: null, changed: false, lost: null };
    const { updatedAt: _a, ...now } = current as any;
    const { updatedAt: _b, ...then } = (base ?? {}) as any;
    return deepEqual(now, then) ? { doc: null, changed: true, lost: null } : { doc: current, changed: false, lost: { deleted: true } };
  }
  if (!current) {
    // Deleted on the server while edited here: the deletion stays. A new document has no base.
    return base === null ? { doc: clean({ ...fields, id: change.id }), changed: true, lost: null } : { doc: null, changed: false, lost: fields };
  }
  const next: Record<string, unknown> = { ...current };
  const lost: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'id' || k === 'updatedAt') continue;
    const now = (current as any)[k] ?? null;
    if (deepEqual(now, v)) continue;
    if (base !== null && deepEqual(now, base[k] ?? null)) next[k] = v;
    else lost[k] = v;
  }
  const doc = clean(next);
  const changed = !deepEqual(doc, current);
  if (changed && 'updatedAt' in current) (doc as any).updatedAt = Math.max(current.updatedAt, Number(fields.updatedAt) || 0);
  return { doc: changed ? doc : current, changed, lost: Object.keys(lost).length ? lost : null };
}

export function diffChange(store: StoreName, id: string, local: AnyDoc | null, base: AnyDoc | null): PushChange | null {
  if (!local) return base ? { store, id, fields: null, base: base as any } : null;
  if (!base) return { store, id, fields: local as any, base: null };
  const fields: Record<string, unknown> = {};
  const was: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(local), ...Object.keys(base)])) {
    const a = (local as any)[k] ?? null;
    const b = (base as any)[k] ?? null;
    if (!deepEqual(a, b)) { fields[k] = a; was[k] = b; }
  }
  return Object.keys(fields).some((k) => k !== 'updatedAt') ? { store, id, fields, base: was } : null;
}
