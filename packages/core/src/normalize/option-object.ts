import type { AnyRow } from './types.js';

export const isPlainObject = (value: unknown): value is AnyRow =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
