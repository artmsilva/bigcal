export type Lod = 'macro' | 'mid' | 'micro';
export type LayoutKind = 'strips' | 'grid';

export const MACRO_LIMIT = 0.25;
export const MICRO_LIMIT = 1;

export const lodFor = (zoom: number): Lod => (zoom < MACRO_LIMIT ? 'macro' : zoom <= MICRO_LIMIT ? 'mid' : 'micro');
export const layoutFor = (zoom: number): LayoutKind => (zoom < MACRO_LIMIT ? 'strips' : 'grid');
