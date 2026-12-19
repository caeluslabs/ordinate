import type { RangePointData } from '../../api/ordinate-api.js';
import type { SeriesSpec } from '../../model/from-series.js';
import type { SeriesNormalizer, SeriesTraits } from '../series-compiler.js';
import { invalidOption } from '../../diagnostics/errors.js';
import { isPlainObject } from '../../normalize/option-object.js';
import type { NormalizedDataSource } from '../../normalize/types.js';
import { checkCategory, isFiniteNum, defined, joinPath, words } from '../../normalize/validate.js';

const RANGE_BAR_ENCODE_KEYS = /* @__PURE__ */ words('x low high color');
const RANGE_AREA_ENCODE_KEYS = /* @__PURE__ */ words('x low high');

function parseEndpoint(
  value: unknown,
  path: string,
  allowDate: boolean,
  allowIso: boolean,
): { readonly num: number; readonly kind: 'number' | 'date' } {
  if (isFiniteNum(value)) return { num: value, kind: 'number' };
  if (allowDate && value instanceof Date) {
    const ms = value.getTime();
    if (Number.isFinite(ms)) return { num: ms, kind: 'date' };
    invalidOption('Invalid Date value', path);
  }
  if (allowIso && typeof value === 'string') {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return { num: ms, kind: 'date' };
  }
  invalidOption(
    allowDate ? 'Expected a finite number or valid time value' : 'Expected a finite number',
    path,
  );
}

function validateRangePair(
  rawLo: unknown,
  rawHi: unknown,
  loPath: string,
  hiPath: string,
  allowDate: boolean,
  allowIso: boolean,
): void {
  if (rawLo === null && rawHi === null) return;
  if (rawLo === null || rawHi === null) {
    invalidOption(
      'Range low and high must both be null for a gap',
      rawLo === null ? loPath : hiPath,
    );
  }
  const lo = parseEndpoint(rawLo, loPath, allowDate, allowIso);
  const hi = parseEndpoint(rawHi, hiPath, allowDate, allowIso);
  if (lo.kind !== hi.kind) {
    invalidOption('Range low and high must use the same type', hiPath);
  }
  if (lo.num > hi.num) {
    invalidOption('Range low must be <= high', loPath);
  }
}

const rangeFields = (spec: SeriesSpec): readonly [string, string] => {
  const e = spec.encode as Record<string, string>;
  const v = 'orientation' in spec && spec.orientation === 'horizontal' ? 'x' : 'y';
  return [e[v]!, e[`${v}2`]!];
};

const toNum = (v: unknown) => {
  if (isFiniteNum(v)) return v;
  if (v instanceof Date) {
    const ms = v.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof v === 'string') {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
};

export const readRangeValue: NonNullable<SeriesTraits['readValue']> = (spec, table) => {
  const [f0, f1] = rangeFields(spec);
  const a = table.col(f0);
  const b = table.col(f1);
  return (i) => rangeMidpoint(a(i), b(i));
};

export const formatRangeCell: NonNullable<SeriesTraits['formatCell']> = (
  spec,
  table,
  index,
  fmt,
  format,
) => {
  const [f0, f1] = rangeFields(spec);
  const lo = table.col(f0)(index);
  const hi = table.col(f1)(index);
  return lo === null || hi === null ? '—' : `${format(lo, fmt)}–${format(hi, fmt)}`;
};

export function rangeMidpoint(rawLo: unknown, rawHi: unknown): number | null {
  const a = toNum(rawLo);
  const b = toNum(rawHi);
  return a !== null && b !== null ? (a + b) / 2 : null;
}

export function parseRangeSource(
  ctx: Parameters<NonNullable<SeriesNormalizer['parseSource']>>[0],
  opts: { readonly allowColor: boolean; readonly horizontal: boolean },
): ReturnType<NonNullable<SeriesNormalizer['parseSource']>> {
  const { raw, path, axes, axis } = ctx;
  const p = (k: string) => joinPath(path, k);
  const dataPath = p('data');
  const encodePath = p('encode');

  const valAxisId = opts.horizontal ? axis!.x : axis!.y;
  const valAxisType = axes[valAxisId]?.type;
  if (valAxisType === 'category') {
    invalidOption('Range values require numeric or time axes', `axes.${valAxisId}.type`);
  }
  const allowDate = valAxisType === undefined || valAxisType === 'time';
  const allowIso = valAxisType === 'time';

  const makeEncode = (x: string, low: string, high: string, color?: string) =>
    opts.horizontal
      ? { x: low, x2: high, y: x, ...(color !== undefined && { color }) }
      : { x, y: low, y2: high, ...(color !== undefined && { color }) };

  if (raw['encode'] !== undefined) {
    const { rows, dataKey, field, sourcePath, encoding } = ctx.readRecords(
      opts.allowColor ? RANGE_BAR_ENCODE_KEYS : RANGE_AREA_ENCODE_KEYS,
    );
    const xField = field('x');
    const loField = field('low');
    const hiField = field('high');
    const colorField =
      opts.allowColor && encoding['color'] !== undefined ? field('color') : undefined;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      checkCategory(row[xField], `${sourcePath}[${i}].${xField}`);
      validateRangePair(
        row[loField],
        row[hiField],
        `${sourcePath}[${i}].${loField}`,
        `${sourcePath}[${i}].${hiField}`,
        allowDate,
        allowIso,
      );
    }

    return {
      source: defined({ kind: 'records', rows, dataKey }) as NormalizedDataSource,
      encode: makeEncode(xField, loField, hiField, colorField),
    };
  }

  const dataArr = ctx.readArray();
  if (dataArr.length > 0 && isPlainObject(dataArr[0])) {
    invalidOption("Record data requires 'encode'", encodePath);
  }
  for (let i = 0; i < dataArr.length; i++) {
    const el = dataArr[i];
    if (!Array.isArray(el) || el.length !== 3) {
      invalidOption('Expected [x, low, high] tuple', `${dataPath}[${i}]`);
    }
    checkCategory(el[0], `${dataPath}[${i}][0]`);
    validateRangePair(el[1], el[2], `${dataPath}[${i}][1]`, `${dataPath}[${i}][2]`, false, false);
  }

  return {
    source: { kind: 'points', points: dataArr as RangePointData },
    encode: makeEncode('__x', '__y', '__y2'),
  };
}
