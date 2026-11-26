/**
 * Split factor methods a saved project can use.
 */
export const SPLIT_METHODS = [
  'SONI',
  'IEEE80',
  'RAMEZANI',
  'DAWALIBI',
] as const;

export type SplitMethod = (typeof SPLIT_METHODS)[number];
