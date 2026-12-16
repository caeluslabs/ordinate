import type { AnchorColumns } from '../compile/series-compiler.js';
import type { DataEngineResult, DataRow, SeriesTable } from '../data/types.js';
import type { SeriesSpec } from '../model/from-series.js';
import type { NormalizedSeries } from '../normalize/types.js';

export const refKey = (seriesId: string, dataIndex: number): string => `${seriesId}:${dataIndex}`;

export function seriesLabel(s: NormalizedSeries): string {
  return s.name ?? (s.explicitId ? s.id : '');
}

const vertical = { cat: 'x', val: 'y' } as const;
const horizontal = { cat: 'y', val: 'x' } as const;

export function channels(spec: SeriesSpec) {
  return 'orientation' in spec && spec.orientation === 'horizontal' ? horizontal : vertical;
}

export function percentLabel(value: number, total: number): string {
  return `${Number(((value / total) * 100).toFixed(1))}%`;
}

export function sizeLabel(
  field: string | undefined,
  row: DataRow,
  format: (value: unknown, fmt: undefined) => string,
): string {
  return field ? ` · ${field} ${format(row[field], undefined)}` : '';
}

/** Read a datum without forcing the whole table to materialize on first hover. */
export function valueReader(series: NormalizedSeries, table: SeriesTable) {
  if (series.traits?.readValue) return series.traits.readValue(series.spec, table);
  const { spec } = series;
  const read = table.col(
    spec.type === 'pie'
      ? spec.encode.value
      : spec.type === 'heatmap'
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

export function indexAnchorRefs(cols: AnchorColumns, data: DataEngineResult) {
  const byRef = new Map<string, Int32Array>();
  const refs = cols.seriesIds.map((id) => {
    const table = data.tables.get(id);
    if (!table) return;
    const arr = new Int32Array(table.rawData.length).fill(-1);
    byRef.set(id, arr);
    return arr;
  });
  const { count, dataIndices, seriesIndices } = cols;
  if (seriesIndices) {
    for (let i = 0; i < count; i++) {
      const ref = refs[seriesIndices[i]!];
      if (ref) ref[dataIndices[i]!] = i;
    }
  } else {
    const ref = refs[0];
    if (ref) for (let i = 0; i < count; i++) ref[dataIndices[i]!] = i;
  }
  return byRef;
}
