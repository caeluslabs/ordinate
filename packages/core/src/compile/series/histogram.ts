import { rectMarks } from './rect-marks.js';
import type { HistogramBin } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import { isFiniteNum, checkNumber, fail, joinPath, words } from '../../normalize/validate.js';
import { prepareTicks, scaleTick } from '../../scales/ticks.js';
import type { SeriesCompiler } from '../series-compiler.js';
import { linearBaseline, cartesianCompiler, checkBarPieStyle } from './helpers.js';

const MAX_BINS = 10_000;
const ENCODE_KEYS = /* @__PURE__ */ words('value');

/** Nice bin boundaries covering [min, max]: edges[0] <= min, edges[last] >= max, strictly increasing. */
function niceEdges(lo: number, hi: number, targetCount: number): number[] {
  const prep = prepareTicks(lo, hi, targetCount, true);
  if (!prep || prep.last - prep.first > 1000) return [lo, hi];
  const edges: number[] = [];
  for (let i = prep.first; i <= prep.last; i++) {
    const v = scaleTick(i, prep.nice, prep.exp);
    if (Number.isFinite(v) && (edges.length === 0 || v > edges[edges.length - 1]!)) {
      edges.push(v);
    }
  }
  // prepareTicks applies a 1e-9 tolerance; extend by one step when lo or hi falls just outside.
  if (edges.length > 0 && edges[0]! > lo) {
    const prev = scaleTick(prep.first - 1, prep.nice, prep.exp);
    if (Number.isFinite(prev) && prev < edges[0]!) edges.unshift(prev);
  }
  if (edges.length > 0 && edges[edges.length - 1]! < hi) {
    const next = scaleTick(prep.last + 1, prep.nice, prep.exp);
    if (Number.isFinite(next) && next > edges[edges.length - 1]!) edges.push(next);
  }
  if (edges.length < 2 || edges[0]! > lo || edges[edges.length - 1]! < hi) return [lo, hi];
  return edges;
}

function validateEdges(
  rawEdges: readonly unknown[],
  onLengthError: () => never,
  onNumberError: (v: unknown, idx: number) => number,
  onOrderError: (idx: number) => never,
): number[] {
  if (rawEdges.length < 2) onLengthError();
  const edges: number[] = [];
  for (let i = 0; i < rawEdges.length; i++) {
    const v = onNumberError(rawEdges[i], i);
    if (i > 0 && v <= edges[i - 1]!) onOrderError(i);
    edges.push(v);
  }
  return edges;
}

function binValues(values: readonly number[], edges: readonly number[]): readonly HistogramBin[] {
  const m = edges.length - 1;
  const counts = new Int32Array(m);
  const first = edges[0]!;
  const last = edges[m]!;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v) || v < first || v > last) continue;
    // Search lower edges only, so the final upper bound stays in the last bin.
    let lo = 0;
    let hi = m - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (edges[mid]! <= v) lo = mid;
      else hi = mid - 1;
    }
    counts[lo]!++;
  }
  return Array.from({ length: m }, (_, i) => ({
    x0: edges[i]!,
    x1: edges[i + 1]!,
    count: counts[i]!,
  }));
}

function constantBin(value: number, count: number): readonly HistogramBin[] {
  let width = value === 0 ? 1 : Number(`1e${Math.floor(Math.log10(Math.abs(value)))}`);
  if (!(width > 0) || !Number.isFinite(width)) width = 1e-323;
  const hi = value + width;
  if (Number.isFinite(hi) && hi > value) return [{ x0: value, x1: hi, count }];
  const lo = value - width;
  if (Number.isFinite(lo) && lo < value) return [{ x0: lo, x1: value, count }];
  return [{ x0: value, x1: value, count }];
}

/**
 * Bins finite numeric observations into contiguous `[x0, x1)` (last bin `[x0, x1]`) counts.
 * - Array `bins`: explicit sorted cut points (`length >= 2`); preserves empty bins, drops outliers.
 * - Integer `bins`: equal-width partition across `[min, max]`.
 * - Omitted `bins`: Sturges target count with decimal-nice boundaries covering `[min, max]`.
 */
export function computeHistogramBins(
  values: readonly number[],
  bins?: number | readonly number[],
): readonly HistogramBin[] {
  if (Array.isArray(bins)) {
    const edges = validateEdges(
      bins,
      () => {
        throw new RangeError('Histogram bins array requires at least 2 thresholds');
      },
      (v) => {
        if (!isFiniteNum(v)) {
          throw new RangeError('Histogram bin thresholds must be finite numbers');
        }
        return v;
      },
      () => {
        throw new RangeError('Histogram bin thresholds must be strictly increasing');
      },
    );
    return binValues(values, edges);
  }
  return automaticBins(values, typeof bins === 'number' ? bins : undefined);
}

function automaticBins(values: readonly number[], bins?: number): readonly HistogramBin[] {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (min > max) return [];
  if (min === 0) min = 0;
  if (max === 0) max = 0;
  if (min === max) return constantBin(min, values.length);

  if (typeof bins === 'number') {
    if (!Number.isInteger(bins) || bins < 1 || bins > MAX_BINS) {
      throw new RangeError(`Histogram bins count must be an integer between 1 and ${MAX_BINS}`);
    }
    const step = max / bins - min / bins;
    const scaleMax = Math.max(1, Math.abs(min), Math.abs(max));
    const relSpan = step > 0 && Number.isFinite(step) ? step / scaleMax : 0;
    const edges = [min];
    for (let i = 1; i < bins; i++) {
      // Weight before dividing so exact zero crossings stay on the right bin.
      const sum = min * (bins - i) + max * i;
      const raw = Number.isFinite(sum) ? sum / bins : min * ((bins - i) / bins) + max * (i / bins);
      const v = relSpan >= 1e-8 ? Number(raw.toPrecision(12)) : raw;
      if (Number.isFinite(v) && v > edges[edges.length - 1]! && v < max) {
        edges.push(v === 0 ? 0 : v);
      }
    }
    edges.push(max);
    return binValues(values, edges);
  }

  const target = Math.min(50, Math.ceil(Math.log2(values.length)) + 1);
  return binValues(values, niceEdges(min, max, target));
}

function parseBinsOption(rawBins: unknown, path: string): number | readonly number[] | undefined {
  if (rawBins === undefined) return undefined;
  if (typeof rawBins === 'number') {
    if (!Number.isInteger(rawBins) || rawBins < 1 || rawBins > MAX_BINS) {
      invalidOption(`Expected an integer between 1 and ${MAX_BINS}`, path);
    }
    return rawBins;
  }
  if (Array.isArray(rawBins)) {
    return validateEdges(
      rawBins,
      () => invalidOption('Histogram bins array must have at least 2 thresholds', path),
      (v, i) => checkNumber(v, `${path}[${i}]`),
      (i) => invalidOption('Histogram bin thresholds must be strictly increasing', `${path}[${i}]`),
    );
  }
  invalidOption('Expected a positive integer or array of thresholds', path);
}

/** Registered Scene IR compiler for `histogram` series (auto/explicit binning, rect bars). */
export const histogramSeriesCompiler: SeriesCompiler = {
  type: 'histogram',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis bins'),
    traits: { includeZero: true },
    cartesian: true,
    checkStyle: checkBarPieStyle,
    extraDomainFields: (spec, isValue) =>
      !isValue && spec.type === 'histogram' ? [spec.encode.x2] : [],
    parseSeries({ raw, path, axes, axis }) {
      if (axes[axis!.x]?.type === 'log' || axes[axis!.y]?.type === 'log') {
        fail(
          'unsupported',
          "Log scale is not supported for 'histogram' series",
          joinPath(path, 'axis'),
        );
      }
      const bins = parseBinsOption(raw['bins'], joinPath(path, 'bins'));
      return { specFields: bins !== undefined ? { bins } : {} };
    },
    parseSource({ raw, path, readArray, readRecords, parsed }) {
      const p = (k: string) => joinPath(path, k);
      if (raw['dataKey'] !== undefined) {
        invalidOption("'dataKey' is not supported on 'histogram' series", p('dataKey'));
      }
      let values: readonly unknown[];
      let field: string | undefined;
      let dataPath = p('data');
      if (raw['encode'] !== undefined) {
        // Binning aggregates observations, so a shared row key does not identify a bin.
        const records = readRecords(ENCODE_KEYS, false);
        field = records.field('value');
        values = records.rows;
        dataPath = records.sourcePath;
      } else {
        values = readArray();
        if (isPlainObject(values[0])) invalidOption("Record data requires 'encode'", p('encode'));
      }
      const observations = new Array<number>(values.length);
      for (let i = 0; i < values.length; i++) {
        const v = field === undefined ? values[i] : (values[i] as Record<string, unknown>)[field];
        observations[i] = isFiniteNum(v)
          ? v
          : checkNumber(v, `${dataPath}[${i}]${field === undefined ? '' : '.' + field}`);
      }
      // Explicit edges were validated and snapshotted in parseSeries.
      const config = parsed.specFields?.['bins'] as number | readonly number[] | undefined;
      const bins =
        config === undefined || typeof config === 'number'
          ? automaticBins(observations, config)
          : binValues(observations, config);
      return {
        source: { kind: 'bins', bins },
        encode: { x: '__x0', x2: '__x1', y: '__count' },
        specFields: { valueField: field ?? '__value' },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'histogram' }>;
      return {
        coordinate: { type: 'cartesian' },
        transforms: [
          {
            type: 'bin',
            field: spec.valueField,
            ...(spec.bins !== undefined && { thresholds: spec.bins }),
          },
        ],
        adjustments: [],
        marks: [
          {
            type: 'rect',
            encode: { x: spec.encode.x, x2: spec.encode.x2, y: spec.encode.y },
          },
        ],
      };
    },
  },
  compile: /* @__PURE__ */ cartesianCompiler('histogram', (ctx, spec, xBuilt, yBuilt) => {
    const { table } = ctx;
    if (xBuilt.kind !== 'linear' || yBuilt.kind !== 'linear') return;
    const len = table.rawData.length;
    const getX0 = table.col(spec.encode.x);
    const getX1 = table.col(spec.encode.x2);
    const getCount = table.col(spec.encode.y);
    const basePx = linearBaseline(yBuilt.scale);
    const marks = rectMarks(ctx, false, basePx);
    for (let i = 0; i < len; i++) {
      const x0 = getX0(i);
      const x1 = getX1(i);
      const count = getCount(i);
      if (!isFiniteNum(x0) || !isFiniteNum(x1) || !isFiniteNum(count)) {
        continue;
      }
      const px0 = xBuilt.scale(x0);
      const px1 = xBuilt.scale(x1);
      const p1 = yBuilt.scale(count);
      const left = Math.min(px0, px1);
      const span = Math.abs(px1 - px0);
      const gap = span > 3 ? 1 : 0;
      marks.add(i, left + gap / 2, Math.max(1, span - gap), basePx, p1, count);
    }
    return marks.finish();
  }),
};
