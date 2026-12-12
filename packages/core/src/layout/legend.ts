import type { CanonicalOptions } from '../normalize/types.js';

/** Stable legend identifier for a pie/donut slice row. */
export const pieLegendId = (seriesId: string, key: string | number): string =>
  JSON.stringify([seriesId, typeof key, key]);

export const legendScope = (options: CanonicalOptions): 'series' | 'slices' =>
  options.series.some((series) => series.spec.type === 'pie') ? 'slices' : 'series';
