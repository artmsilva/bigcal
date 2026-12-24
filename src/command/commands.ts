export interface Command { id: string; label: string; words?: string; key?: string; edits?: boolean; run: () => void }

/** Every typed word has to start a word of the command. */
export function matches(query: string, text: string): boolean {
  const have = text.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((q) => have.some((w) => w.startsWith(q.replace(/^#/, ''))));
}
