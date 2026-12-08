import type { Registration } from '../api/ordinate-api.js';
import { barSeriesCompiler } from '../compile/series/bar.js';
import { lineSeriesCompiler } from '../compile/series/line.js';
import { pieSeriesCompiler } from '../compile/series/pie.js';

export type { Registration } from '../api/ordinate-api.js';

/** Bar chart series compiler registration for `Chart.use(bar)`. */
export const bar: Registration = { kind: 'series', id: 'bar', definition: barSeriesCompiler };

/** Line & area chart series compiler registration for `Chart.use(line)`. */
export const line: Registration = { kind: 'series', id: 'line', definition: lineSeriesCompiler };

/** Pie & donut chart series compiler registration for `Chart.use(pie)`. */
export const pie: Registration = { kind: 'series', id: 'pie', definition: pieSeriesCompiler };
