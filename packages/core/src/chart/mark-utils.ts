import type { AnchorColumns } from '../compile/series-compiler.js';
import type { DataEngineResult, DataRow } from '../data/types.js';
import type { SeriesSpec } from '../model/from-series.js';
import type { NormalizedSeries } from '../normalize/types.js';

export const refKey = (seriesId: string, dataIndex: number): string => `${seriesId}:${dataIndex}`;

export function seriesLabel(s: NormalizedSeries): string {
  return s.name ?? (s.explicitId ? s.id : '');
}

const vertical = { cat: 'x', val: 'y' } as const;
const horizontal = { cat: 'y', val: 'x' } as const;

export function channels(spec: SeriesSpec) {
  return spec.type === 'bar' && spec.orientation === 'horizontal' ? horizontal : vertical;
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

/** Numeric value reported for the same datum in pointer events and tooltip contexts. */
export function datumValue(spec: SeriesSpec, row: DataRow): number | null {
  const value =
    row[
      spec.type === 'pie'
        ? spec.encode.value
        : spec.type === 'heatmap'
          ? spec.encode.color
          : spec.encode[channels(spec).val]
    ];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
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
  for (let i = 0; i < cols.count; i++) {
    const ref = refs[cols.seriesIndices[i]!];
    if (ref) ref[cols.dataIndices[i]!] = i;
  }
  return byRef;
}
