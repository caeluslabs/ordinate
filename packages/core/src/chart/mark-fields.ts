import type { Format } from '../api/ordinate-api.js';
import type { AnchorColumns } from '../compile/series-compiler.js';
import type { DataEngineResult, DataRow, SeriesTable } from '../data/types.js';
import { channels } from './mark-utils.js';
import type { NormalizedSeries } from '../normalize/types.js';

export function percentLabel(value: number, total: number): string {
  return `${Number(((value / total) * 100).toFixed(1))}%`;
}

export function aggregatedLabel(type: string, dataIndex: number): string | undefined {
  return type === 'hexbin'
    ? `Bin ${dataIndex + 1}`
    : type === 'contour'
      ? `Level ${dataIndex + 1}`
      : undefined;
}

/** Axis bindings and cell readers shared by tooltips and accessible tables. */
export function markFields(
  series: NormalizedSeries,
  table: SeriesTable,
  formats?: ReadonlyMap<string, Format | undefined>,
) {
  const { spec, axis } = series;
  const isPie = spec.type === 'pie';
  const named =
    isPie ||
    spec.type === 'funnel' ||
    spec.type === 'polarBar' ||
    spec.type === 'radialBar' ||
    spec.type === 'waffle';
  const { cat, val } = channels(spec);
  return {
    series,
    table,
    isPie,
    label: series.name ?? (series.explicitId ? series.id : ''),
    getCat: table.col(named ? spec.encode.name : spec.encode[cat]),
    ...(spec.type === 'histogram' && { getCatEnd: table.col(spec.encode.x2) }),
    catFmt: formats?.get(axis?.[cat] ?? ''),
    valFmt: formats?.get(axis?.[val] ?? ''),
    sizeField: series.size?.field,
  };
}
type Fields = ReturnType<typeof markFields>;
type FormatValue = (value: unknown, fmt: Format | undefined) => string;

export function categoryText(
  { getCat, getCatEnd, catFmt }: Fields,
  i: number,
  format: FormatValue,
) {
  const text = format(getCat(i), catFmt);
  return getCatEnd ? `${text}–${format(getCatEnd(i), catFmt)}` : text;
}

export function valueText(
  { series, table, valFmt, sizeField }: Fields,
  i: number,
  value: number | null,
  format: FormatValue,
  raw = false,
) {
  const custom = series.traits?.formatCell;
  if (custom) return custom(series.spec, table, i, valFmt, format);
  const text = value === null ? '—' : format(value, valFmt);
  if (!sizeField) return text;
  const row = raw ? (table.rawData[i] as DataRow) : table.rows[i]!;
  return `${text} · ${sizeField} ${format(row[sizeField], undefined)}`;
}

export function indexAnchorRefs(cols: AnchorColumns, data: DataEngineResult) {
  const byRef = new Map<string, Int32Array>();
  if (cols.identity) return byRef.set(cols.seriesIds[0]!, cols.dataIndices);
  const { count, dataIndices, seriesIndices } = cols;
  const lengths = cols.seriesIds.map((id) => data.tables.get(id)?.rawData.length ?? 0);
  for (let i = 0; i < count; i++) {
    const si = seriesIndices ? seriesIndices[i]! : 0;
    const di = dataIndices[i]!;
    if (di >= lengths[si]!) lengths[si] = di + 1;
  }
  const refs = cols.seriesIds.map((id, si) => {
    if (!data.tables.has(id)) return;
    const arr = new Int32Array(lengths[si]!).fill(-1);
    byRef.set(id, arr);
    return arr;
  });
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
