import { LAYER_COLORS } from '../design/tokens';
/** Whole days since 1970-01-01 in the proleptic Gregorian calendar. Carries no timezone. */
export type DayIndex = number;

export type When =
  /** `end` is exclusive. */
  | { type: 'days'; start: DayIndex; end: DayIndex }
  /** Local wall time plus zone is the truth; the UTC values are derived from it. */
  | { type: 'timed'; startLocal: string; endLocal: string; tz: string; startUtc: number; endUtc: number };

export type BlockKind = 'event' | 'span' | 'milestone' | 'task';

export interface ChecklistItem { id: string; text: string; done: boolean }
export interface Link { url: string; label?: string }
export interface AttachmentRef { id: string; name: string; type: string; size: number }

export interface Block {
  id: string;
  kind: BlockKind;
  layerId: string;
  title: string;
  when: When;
  color?: string;
  notes?: string;
  checklist?: ChecklistItem[];
  links?: Link[];
  attachments?: AttachmentRef[];
  /** RFC 5545 rule body, without the "RRULE:" prefix. */
  rrule?: string;
  /** Local start values ("YYYY-MM-DD" or "YYYY-MM-DDTHH:MM") to skip. */
  exdates?: string[];
  source?: { accountId: string; remoteId: string; etag?: string };
  updatedAt: number;
}

export interface Layer {
  id: string;
  name: string;
  color: string;
  order: number;
  /** Never sent to devices that have not entered the passcode. */
  private: boolean;
  locked: boolean;
}

export interface Frame {
  id: string;
  title: string;
  kind: 'quarter' | 'trip' | 'custom';
  startDay: DayIndex;
  endDay: DayIndex;
  collapsed: boolean;
}

export interface Docs { blocks: Block; layers: Layer; frames: Frame }
export type StoreName = keyof Docs;
export type AnyDoc = Block | Layer | Frame;
export const STORES: StoreName[] = ['layers', 'frames', 'blocks'];

export const DEFAULT_LAYERS: Layer[] = [
  { id: 'travel', name: 'Travel', color: LAYER_COLORS.travel, order: 0, private: false, locked: false },
  { id: 'work', name: 'Work/Sprints', color: LAYER_COLORS.work, order: 1, private: false, locked: false },
  { id: 'home', name: 'Home/Maintenance', color: LAYER_COLORS.home, order: 2, private: false, locked: false },
  { id: 'bills', name: 'Bills', color: LAYER_COLORS.bills, order: 3, private: true, locked: false },
];

/** Random id. crypto.randomUUID is missing on plain-HTTP pages, so it is not used. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24);
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as any)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as any)[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => deepEqual((a as any)[k], (b as any)[k]));
}
