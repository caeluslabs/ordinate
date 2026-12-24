import { checkCategory, checkNumber, defined, isFiniteNum } from '../../normalize/validate.js';
import type { AnyRow, NormalizedDataSource } from '../../normalize/types.js';
import type { SeriesNormalizer, SeriesTraits } from '../series-compiler.js';

type SourceContext = Parameters<NonNullable<SeriesNormalizer['parseSource']>>[0];

/** Resolve a category and its ordered numeric fields once per series.
 * Report invalid values against the original record fields, even under aliases. */
export function summaryRecords<K extends string>(
  ctx: SourceContext,
  channels: readonly K[],
  validate: (row: AnyRow, fields: Record<K, string>, path: string) => void,
) {
  const { rows, dataKey, sourcePath, field } = ctx.readRecords(channels);
  const fields = {} as Record<K, string>;
  for (const channel of channels) fields[channel] = field(channel);
  const xField = (fields as Record<string, string>)['x'];
  for (let i = 0; i < rows.length; i++) {
    const p = `${sourcePath}[${i}]`;
    if (xField !== undefined) checkCategory(rows[i]![xField], `${p}.${xField}`);
    validate(rows[i]!, fields, p);
  }
  return { fields, source: defined({ kind: 'records', rows, dataKey }) as NormalizedDataSource };
}

export function summaryValue(row: AnyRow, field: string, path: string) {
  const v = row[field];
  return isFiniteNum(v) ? v : checkNumber(v, `${path}.${field}`);
}

export function summaryCell(
  type: 'boxplot' | 'candlestick' | 'ohlc',
  channels: readonly string[],
  names: string,
): NonNullable<SeriesTraits['formatCell']> {
  const labels = names.split(' ');
  return (spec, table, index, fmt, format) => {
    if (spec.type !== type) return '—';
    const enc: Record<string, string> = spec.encode;
    return labels
      .map((label, i) => `${label} ${format(table.col(enc[channels[i + 1]!]!)(index), fmt)}`)
      .join(' / ');
  };
}
