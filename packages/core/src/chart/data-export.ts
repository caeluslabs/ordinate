import type { AnchorColumns } from '../compile/series-compiler.js';
import type { DataEngineResult } from '../data/types.js';
import type { Rect } from '../layout/types.js';
import type { CanonicalOptions } from '../normalize/types.js';
import { containsPoint } from '../scene/bounds.js';

function csvCell(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'string'
        ? value
        : JSON.stringify(value);
  // Quoting alone does not prevent spreadsheet formula evaluation.
  const safe = /^[\t\r\n]|^\s*[=+@-]/.test(text) ? "'" + text : text;
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}

/** Read visible anchors rather than exporting raw records or decimated path vertices. */
export function exportData(
  format: 'csv' | 'json',
  options: CanonicalOptions,
  data: DataEngineResult,
  anchors: AnchorColumns,
  plot: Rect,
): string {
  const channels = new Set(['seriesId', 'seriesName', 'dataIndex', 'key', 'value']);
  const byId = new Map(options.series.map((s) => [s.id, s]));
  const sources = anchors.seriesIds.map((id) => {
    const series = byId.get(id)!;
    // Aggregated bins/levels index compiled marks rather than raw input rows.
    if (series.spec.type === 'hexbin' || series.spec.type === 'contour') {
      return { series, fields: [] as const };
    }
    const table = data.tables.get(id)!;
    const fields = Object.entries(series.spec.encode).map(([name, field]) => {
      const channel = name === 'name' ? 'label' : name;
      channels.add(channel);
      return [channel, table.col(field)] as const;
    });
    return { series, fields };
  });
  const header = [...channels];
  // Serialize directly so a CSV download never holds an additional graph of row objects.
  const csv = format === 'csv';
  const lines = csv ? [header.join(',')] : [];
  for (let i = 0; i < anchors.count; i++) {
    if (!containsPoint(plot, anchors.xs[i]!, anchors.ys[i]!)) continue;
    const { series, fields } = sources[anchors.seriesIndices?.[i] ?? 0]!;
    const dataIndex = anchors.dataIndices[i]!;
    const key = anchors.keys?.[i] ?? (anchors.keyOffset ?? 0) + dataIndex;
    const row: Record<string, unknown> = {
      seriesId: series.id,
      seriesName: series.name ?? '',
      dataIndex,
      key,
      value: anchors.values[i]!,
    };
    for (const [name, read] of fields) {
      const value = read(dataIndex);
      // The color channel can use arbitrary categories. Match the rendered category
      // without serializing the contents of objects from the source record.
      row[name] =
        name === 'color' && value !== null && typeof value === 'object' && !(value instanceof Date)
          ? String(value)
          : value;
    }
    lines.push(csv ? header.map((k) => csvCell(row[k])).join(',') : JSON.stringify(row));
  }
  return csv ? lines.join('\r\n') : '[' + lines.join(',') + ']';
}
