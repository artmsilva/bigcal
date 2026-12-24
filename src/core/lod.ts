export type Lod = 'macro' | 'mid' | 'micro';
export type LayoutKind = 'strips' | 'grid';

export const MACRO_LIMIT = 0.25;
export const MICRO_LIMIT = 1;

/** `limit` is where strips give way to month grids. Small screens lower it: see macroLimit. */
export const lodFor = (zoom: number, limit = MACRO_LIMIT): Lod => (zoom < limit ? 'macro' : zoom <= MICRO_LIMIT ? 'mid' : 'micro');
export const layoutFor = (zoom: number, limit = MACRO_LIMIT): LayoutKind => (zoom < limit ? 'strips' : 'grid');
