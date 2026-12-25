import type { SeriesTable } from '../data/types.js';
import type { SeriesSpec } from '../model/from-series.js';
import type { NormalizedSeries } from '../normalize/types.js';

const vertical = { cat: 'x', val: 'y' } as const;
const horizontal = { cat: 'y', val: 'x' } as const;

export function channels(spec: SeriesSpec) {
  if (spec.type === 'gantt' || spec.type === 'timeline') return horizontal;
  if (spec.type === 'bullet') return vertical;
  return 'orientation' in spec && spec.orientation === 'horizontal' ? horizontal : vertical;
}

/** Read a datum without forcing the whole table to materialize on first hover. */
export function valueReader(series: NormalizedSeries, table: SeriesTable) {
  if (series.traits?.readValue) return series.traits.readValue(series.spec, table);
  const { spec } = series;
  const read = table.col(
    spec.type === 'pie' ||
      spec.type === 'funnel' ||
      spec.type === 'polarBar' ||
      spec.type === 'radialBar' ||
      spec.type === 'waffle'
      ? spec.encode.value
      : spec.type === 'heatmap' || spec.type === 'calendar'
        ? spec.encode.color
        : spec.encode[channels(spec).val],
  );
  return (i: number): number | null => {
    const value = read(i);
    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : value instanceof Date
        ? value.getTime()
        : null;
  };
}
