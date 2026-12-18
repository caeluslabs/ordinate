import { isFiniteNum } from '../normalize/validate.js';
import { invalidOption } from '../diagnostics/errors.js';
import type { CanonicalOptions } from '../normalize/types.js';
import type { AxisType } from '../api/ordinate-api.js';
import { categoryKey } from './category.js';
import type { SeriesTable } from './types.js';

export interface StackRange {
  readonly start: number;
  readonly end: number;
}

export interface DodgeGroup {
  readonly peers: readonly string[];
  readonly index: number;
  readonly count: number;
}

export interface AxisStackExtent {
  readonly fullMin: number;
  readonly fullMax: number;
  readonly visMin: number;
  readonly visMax: number;
  readonly hasPercent: boolean;
  readonly hasFullPercent: boolean;
}

export interface ChartAdjustments {
  readonly dodgeBySeries: ReadonlyMap<string, DodgeGroup>;
  readonly stackRanges: ReadonlyMap<string, Float64Array>;
  readonly stackOuterPos: ReadonlyMap<string, ReadonlyMap<string, string>>;
  readonly stackOuterNeg: ReadonlyMap<string, ReadonlyMap<string, string>>;
  readonly stackAxisExtents: ReadonlyMap<string, AxisStackExtent>;
}

/**
 * Shared pure adjustment pass for cartesian dodge groups, stacked `[start, end]` intervals,
 * outer stacked bar cap keys, and per-axis stacked domain extents (Amendment A4).
 */
export function computeChartAdjustments(
  options: Pick<CanonicalOptions, 'series'>,
  tables: ReadonlyMap<string, SeriesTable>,
  axisTypes: ReadonlyMap<string, AxisType>,
  hidden?: ReadonlySet<string>,
): ChartAdjustments {
  const hasVisible =
    hidden !== undefined &&
    hidden.size > 0 &&
    options.series.some((s) => s.spec.type !== 'pie' && !hidden.has(s.id));

  // 1. Dodge groups for visible unstacked series with dodge trait sharing type + orientation + axes.
  const dodgeLists = new Map<string, string[]>();
  for (const s of options.series) {
    const { spec } = s;
    if (hidden?.has(s.id) || !s.traits?.dodge || ('stack' in spec && spec.stack) || !s.axis) {
      continue;
    }
    const orient = 'orientation' in spec ? (spec.orientation ?? 'vertical') : 'vertical';
    const key = `${spec.type}:${orient}:${s.axis.x}:${s.axis.y}`;
    const list = dodgeLists.get(key) ?? [];
    list.push(s.id);
    dodgeLists.set(key, list);
  }
  const dodgeBySeries = new Map<string, DodgeGroup>();
  for (const peers of dodgeLists.values()) {
    peers.forEach((id, index) => {
      dodgeBySeries.set(id, { peers, index, count: peers.length });
    });
  }

  // Normalization guarantees one axis pair, orientation and mode per stack.
  // A signed running sum gives both the interval and the outermost extent.
  // Without hidden series the visible and full sums are identical.
  type Totals = Map<string | number, number>;
  const totals = () => new Map<string, Totals>();
  const positive = totals(),
    negative = totals();
  const fullPositive = hasVisible ? totals() : positive,
    fullNegative = hasVisible ? totals() : negative;
  const stackRanges = new Map<string, Float64Array>();
  const stackOuterPos = new Map<string, Map<string, string>>();
  const stackOuterNeg = new Map<string, Map<string, string>>();
  const stackAxisExtents = new Map<
    string,
    { -readonly [K in keyof AxisStackExtent]: AxisStackExtent[K] }
  >();
  const percentages: Array<() => void> = [];
  function group<K, V>(root: Map<string, Map<K, V>>, id: string) {
    let values = root.get(id);
    if (!values) root.set(id, (values = new Map()));
    return values;
  }
  for (const { id, spec, axis } of options.series) {
    if (spec.type === 'pie' || !spec.stack || !axis) continue;
    const table = tables.get(id);
    if (!table) continue;
    const { stack, encode } = spec;
    const percent = spec.stackMode === 'percent';
    const bar = spec.type === 'bar';
    const horizontal = bar && spec.orientation === 'horizontal';
    const axisId = horizontal ? axis.x : axis.y;
    const type = axisTypes.get(axisId);
    const path = `axes.${axisId}`;
    const value = table.col(horizontal ? encode.x : encode.y);
    const category = table.col(horizontal ? encode.y : encode.x);
    const len = table.rawData.length;
    const visible = !hidden?.has(id);
    const active = visible || !hasVisible;
    const ranges = visible ? new Float64Array(2 * len).fill(NaN) : undefined;
    if (ranges) stackRanges.set(id, ranges);
    const pos = group(positive, stack),
      neg = group(negative, stack);
    const allPos = group(fullPositive, stack),
      allNeg = group(fullNegative, stack);
    const posCap = bar && visible ? group(stackOuterPos, stack) : undefined;
    const negCap = bar && visible ? group(stackOuterNeg, stack) : undefined;
    let ext = stackAxisExtents.get(axisId);
    if (!ext) {
      ext = {
        fullMin: Infinity,
        fullMax: -Infinity,
        visMin: Infinity,
        visMax: -Infinity,
        hasPercent: false,
        hasFullPercent: false,
      };
    }
    let hasValues = percent;
    if (percent && len) {
      ext.hasFullPercent = true;
      if (active) ext.hasPercent = true;
    }
    for (let i = 0; i < len; i++) {
      const v = value(i);
      if (v == null) continue;
      if (!isFiniteNum(v))
        invalidOption(
          `Axis '${axisId}' (${type ?? 'linear'}) requires finite numeric values, got '${String(v)}'`,
          path,
        );
      if (percent && v < 0)
        invalidOption(`Percentage stack '${stack}' requires non-negative values`, path);
      if (!percent && type === 'log' && v <= 0)
        invalidOption(`Log axis '${axisId}' requires strictly positive values`, path);
      const raw = category(i);
      const key = typeof raw === 'number' ? raw : categoryKey(raw);
      const sums = v < 0 ? neg : pos;
      const start = sums.get(key) ?? 0;
      const end = start + v;
      if (active) sums.set(key, end);
      if (!percent) {
        const full = v < 0 ? allNeg : allPos;
        const total = hasVisible ? (full.get(key) ?? 0) + v : end;
        if (hasVisible) full.set(key, total);
        hasValues = true;
        const base = type === 'linear' ? 0 : total;
        ext.fullMin = Math.min(ext.fullMin, base, total);
        ext.fullMax = Math.max(ext.fullMax, base, total);
        if (active) {
          const origin = !type || type === 'linear' ? 0 : end;
          ext.visMin = Math.min(ext.visMin, origin, end);
          ext.visMax = Math.max(ext.visMax, origin, end);
        }
        if (ranges) {
          ranges[2 * i] = start;
          ranges[2 * i + 1] = end;
        }
      }
      if (v) (v > 0 ? posCap : negCap)?.set(categoryKey(raw), `${id}:${i}`);
    }
    if (hasValues) stackAxisExtents.set(axisId, ext);
    // Percent intervals need the final denominator. Reuse the otherwise
    // unused negative branch for their cumulative percentage.
    if (percent && ranges) {
      const cumulative = neg;
      percentages.push(() => {
        for (let i = 0; i < len; i++) {
          const v = value(i);
          if (!isFiniteNum(v)) continue;
          const raw = category(i);
          const key = typeof raw === 'number' ? raw : categoryKey(raw);
          const total = pos.get(key);
          if (!total) continue;
          const start = cumulative.get(key) ?? 0;
          const end = start + (v / total) * 100;
          cumulative.set(key, end);
          ranges[2 * i] = start;
          ranges[2 * i + 1] = end;
        }
      });
    }
  }
  for (const finish of percentages) finish();

  return { dodgeBySeries, stackRanges, stackOuterPos, stackOuterNeg, stackAxisExtents };
}
