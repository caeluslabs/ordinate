import type { AxisType, Key } from '../api/ordinate-api.js';
import { invalidOption, OrdinateError } from '../diagnostics/errors.js';
import type { DataTransform } from '../model/composition.js';
import type { CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import { computeChartAdjustments } from './adjustments.js';
import { categoryKey } from './category.js';
import type { DataEngineResult, DataRow, InferredAxis, SeriesTable } from './types.js';

const ISO_DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

const ROW_INDEX = Symbol('rowIndex');

function parseIsoDate(value: string): number {
  const m = ISO_DATE_RE.exec(value);
  if (!m) return Number.NaN;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return Number.NaN;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return Number.NaN;
  }
  if (m[4] !== undefined) {
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = m[6] === undefined ? 0 : Number(m[6]);
    if (hour > 23 || minute > 59 || second > 59) return Number.NaN;
  }
  return Date.parse(value);
}

function toTimestamp(value: unknown, allowIsoString: boolean, path: string): number {
  if (value instanceof Date) {
    const ms = value.getTime();
    if (Number.isFinite(ms)) return ms;
    invalidOption('Invalid Date value', path);
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (allowIsoString && typeof value === 'string') {
    const ms = parseIsoDate(value);
    if (Number.isFinite(ms)) return ms;
  }
  invalidOption(`Expected a valid time value, got '${String(value)}'`, path);
}

function compareValues(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

/**
 * Row-to-row data transforms run in the data engine before scales (Amendment A4).
 * Never mutates input rows.
 */
export function applyTransforms(
  rows: readonly DataRow[],
  transforms?: readonly DataTransform<DataRow>[],
): DataRow[] {
  let current: DataRow[] = rows.map((row) => ({ ...row }));
  if (!transforms || transforms.length === 0) return current;

  for (const transform of transforms) {
    switch (transform.type) {
      case 'sort': {
        const dir = transform.order === 'desc' ? -1 : 1;
        current = [...current].sort(
          (a, b) => compareValues(a[transform.by], b[transform.by]) * dir,
        );
        break;
      }
      case 'cumulative': {
        let sum = 0;
        current = current.map((row) => {
          const val = row[transform.field];
          if (typeof val === 'number' && Number.isFinite(val)) {
            sum += val;
            return { ...row, [transform.field]: sum };
          }
          return row;
        });
        break;
      }
      case 'normalize': {
        const totals = new Map<string, number>();
        for (const row of current) {
          const group = transform.groupBy ? categoryKey(row[transform.groupBy]) : '__all';
          const val = row[transform.field];
          if (typeof val === 'number' && Number.isFinite(val)) {
            totals.set(group, (totals.get(group) ?? 0) + Math.abs(val));
          }
        }
        current = current.map((row) => {
          const group = transform.groupBy ? categoryKey(row[transform.groupBy]) : '__all';
          const total = totals.get(group) ?? 0;
          const val = row[transform.field];
          if (typeof val === 'number' && Number.isFinite(val)) {
            return { ...row, [transform.field]: total === 0 ? 0 : val / total };
          }
          return row;
        });
        break;
      }
      case 'bin': {
        const nums: number[] = [];
        for (const row of current) {
          const val = row[transform.field];
          if (typeof val === 'number' && Number.isFinite(val)) nums.push(val);
        }
        if (nums.length === 0) {
          current = [];
          break;
        }
        let cuts: number[];
        if (typeof transform.thresholds === 'number' || transform.thresholds === undefined) {
          const count = Math.max(1, Math.floor(transform.thresholds ?? 10));
          const min = Math.min(...nums);
          const max = Math.max(...nums);
          const step = min === max ? 1 : (max - min) / count;
          cuts = Array.from({ length: count + 1 }, (_, i) => min + i * step);
        } else {
          cuts = [...transform.thresholds].sort((a, b) => a - b);
        }
        const bins: { x0: number; x1: number; count: number }[] = [];
        for (let i = 0; i < cuts.length - 1; i++) {
          bins.push({ x0: cuts[i]!, x1: cuts[i + 1]!, count: 0 });
        }
        for (const n of nums) {
          for (let i = 0; i < bins.length; i++) {
            const bin = bins[i]!;
            const isLast = i === bins.length - 1;
            if (n >= bin.x0 && (isLast ? n <= bin.x1 : n < bin.x1)) {
              bin.count++;
              break;
            }
          }
        }
        current = bins.map((b) => ({ x0: b.x0, x1: b.x1, count: b.count }));
        break;
      }
    }
  }
  return current;
}

/** Materializes any `NormalizedSeries` data source into a uniform `SeriesTable`. */
export function materializeSeries(series: NormalizedSeries): SeriesTable {
  const { source } = series;
  let baseRows: DataRow[];
  let rawData: readonly unknown[];
  let keyed = false;

  switch (source.kind) {
    case 'records': {
      baseRows = source.rows.map((r) => ({ ...r }));
      keyed = source.dataKey !== undefined;
      rawData = source.rows;
      break;
    }
    case 'numeric': {
      const catField = series.type === 'pie' ? '__name' : '__category';
      baseRows = source.values.map((val, i) => ({
        [catField]: source.labels ? source.labels[i] : String(i),
        __value: val,
        ...(series.type === 'heatmap' && { __row: series.name }),
      }));
      rawData = source.values;
      break;
    }
    case 'points': {
      baseRows = source.points.map(([x, y]) => ({ __x: x, __y: y }));
      rawData = source.points;
      break;
    }
    case 'pie': {
      baseRows = source.items.map((item) => ({ name: item.name, value: item.value }));
      rawData = source.items;
      break;
    }
  }

  const keys: Key[] =
    source.kind === 'records' && source.dataKey !== undefined
      ? source.rows.map((r) => r[source.dataKey!] as Key)
      : rawData.map((_, i) => i);
  const transforms = series.composition.transforms;
  if (!transforms?.length) {
    return { seriesId: series.id, rows: baseRows, keys, ...(keyed && { keyed: true }), rawData };
  }

  // Track original row index across row-preserving transforms (e.g. sort) so keys & rawData stay aligned.
  const tagged: DataRow[] = baseRows.map((row, i) => ({ ...row, [ROW_INDEX]: i }));
  const transformed = applyTransforms(tagged, transforms);
  const preserved = transformed.every(
    (row) => typeof (row as Record<symbol, unknown>)[ROW_INDEX] === 'number',
  );

  if (preserved) {
    const alignedKeys: Key[] = [];
    const alignedRaw: unknown[] = [];
    const cleanRows: DataRow[] = transformed.map((row) => {
      const idx = (row as Record<symbol, unknown>)[ROW_INDEX] as number;
      alignedKeys.push(keys[idx]!);
      alignedRaw.push(rawData[idx]);
      const copy = { ...row };
      delete (copy as Record<symbol, unknown>)[ROW_INDEX];
      return copy;
    });
    return {
      seriesId: series.id,
      rows: cleanRows,
      keys: alignedKeys,
      ...(keyed && { keyed: true }),
      rawData: alignedRaw,
    };
  }

  return {
    seriesId: series.id,
    rows: transformed,
    keys: transformed.map((_, i) => i),
    rawData: transformed,
  };
}

/**
 * Infers an axis scale type from sample values per `docs/design/api-spec.md`:
 * - Explicit `declaredType` wins.
 * - `Date` -> `'time'`; `string` -> `'category'`; `number` -> `'linear'`.
 * - ISO date strings stay `'category'` unless `declaredType: 'time'` is explicitly configured.
 */
export function inferScaleType(values: Iterable<unknown>, declaredType?: AxisType): AxisType {
  if (declaredType !== undefined) return declaredType;
  for (const value of values) {
    if (value === null || value === undefined) continue;
    if (value instanceof Date) return 'time';
    if (typeof value === 'string') return 'category';
    if (typeof value === 'number') return 'linear';
  }
  return 'linear';
}

/** A finite extent of raw values, epoch times, or stack endpoints. */
class Extent {
  min = Infinity;
  max = -Infinity;

  include(low: number, high = low): void {
    if (Number.isFinite(low) && low < this.min) this.min = low;
    if (Number.isFinite(high) && high > this.max) this.max = high;
  }
}

function resolveDomain(
  axisId: string,
  min: number | undefined,
  max: number | undefined,
  visible: boolean,
  shown: Extent,
  full: Extent,
): readonly [number, number] {
  let lo =
    min ?? (Number.isFinite(shown.min) ? shown.min : Number.isFinite(full.min) ? full.min : 0);
  let hi =
    max ?? (Number.isFinite(shown.max) ? shown.max : Number.isFinite(full.max) ? full.max : lo);
  if (visible && lo > hi) {
    if (min !== undefined && max === undefined && Number.isFinite(full.max)) hi = full.max;
    if (max !== undefined && min === undefined && Number.isFinite(full.min)) lo = full.min;
  }
  if (lo > hi) {
    invalidOption(`Axis '${axisId}' min exceeds max`, `axes.${axisId}`);
  }
  return [lo, hi];
}

interface AxisBindingEntry {
  readonly series: NormalizedSeries;
  readonly table: SeriesTable;
  readonly isValue: boolean;
  readonly visible: boolean;
  readonly field: string;
}

function* boundValues(bindings: readonly AxisBindingEntry[]): Iterable<unknown> {
  for (const { table, field } of bindings) {
    for (const row of table.rows) yield row[field];
  }
}

/**
 * Runs the data engine over a `CanonicalOptions` model:
 * materializes all series tables, infers axis scale types, and computes axis domains
 * (including bar zero-baseline, stacked extents, and explicit min/max bounds).
 */
export function prepareData(
  options: CanonicalOptions,
  hiddenSeries?: ReadonlySet<string>,
  // Only reuse tables materialized from these exact candidate options in this operation.
  tables: ReadonlyMap<string, SeriesTable> = new Map(
    options.series.map((series) => [series.id, materializeSeries(series)]),
  ),
): DataEngineResult {
  const axisBindings = new Map<string, AxisBindingEntry[]>();

  for (const series of options.series) {
    if (series.spec.type === 'pie' || !series.axis) continue;
    const table = tables.get(series.id)!;
    const valueChannel =
      series.spec.type === 'bar' && series.spec.orientation === 'horizontal' ? 'x' : 'y';
    const visible = !hiddenSeries?.has(series.id);
    for (const channel of ['x', 'y'] as const) {
      const id = series.axis[channel];
      const bindings = axisBindings.get(id) ?? [];
      bindings.push({
        series,
        table,
        visible,
        field: series.spec.encode[channel],
        isValue: channel === valueChannel,
      });
      axisBindings.set(id, bindings);
    }
  }

  const resolvedAxes = new Map<string, InferredAxis>();
  const numericAxisTypes = new Map<string, AxisType>();
  const hasVisibleBindings = (bindings: readonly AxisBindingEntry[]) =>
    Boolean(hiddenSeries?.size) && bindings.some((b) => b.visible);

  for (const [axisId, bindings] of axisBindings) {
    const axisCfg = options.axes[axisId];
    const type = inferScaleType(boundValues(bindings), axisCfg?.type);
    if (type !== 'linear' && bindings.some((b) => b.series.type === 'scatter')) {
      invalidOption('Scatter requires linear axes', `axes.${axisId}.type`);
    }
    if (type !== 'linear' && bindings.some((b) => b.isValue && b.series.type === 'bar')) {
      invalidOption(`Bar values require a linear axis, got '${type}'`, `axes.${axisId}.type`);
    }

    if (type === 'category') {
      for (const key of ['min', 'max'] as const) {
        if (axisCfg?.[key] !== undefined) {
          invalidOption(
            `Category axis '${axisId}' does not support '${key}'`,
            `axes.${axisId}.${key}`,
          );
        }
      }
      const categories = new Set<string>();
      for (const val of boundValues(bindings)) {
        if (val === null || val === undefined) continue;
        categories.add(categoryKey(val));
      }
      resolvedAxes.set(axisId, { id: axisId, type, categories: [...categories] });
      continue;
    }

    if (type === 'time') {
      const hasVisible = hasVisibleBindings(bindings);
      const shown = new Extent();
      const full = new Extent();
      const allowIso = axisCfg?.type === 'time';
      for (const b of bindings) {
        const active = !hasVisible || b.visible;
        for (let i = 0; i < b.table.rows.length; i++) {
          const val = b.table.rows[i]?.[b.field];
          if (val === null || val === undefined) continue;
          const ms = toTimestamp(val, allowIso, `axes.${axisId}`);
          full.include(ms);
          if (active) shown.include(ms);
        }
      }
      const cfgMin =
        axisCfg?.min !== undefined
          ? toTimestamp(axisCfg.min, true, `axes.${axisId}.min`)
          : undefined;
      const cfgMax =
        axisCfg?.max !== undefined
          ? toTimestamp(axisCfg.max, true, `axes.${axisId}.max`)
          : undefined;
      const [lo, hi] = resolveDomain(axisId, cfgMin, cfgMax, hasVisible, shown, full);
      resolvedAxes.set(axisId, {
        id: axisId,
        type,
        timeDomain: [new Date(lo), new Date(hi)],
      });
      continue;
    }

    numericAxisTypes.set(axisId, type);
  }

  const adjustments = computeChartAdjustments(options, tables, numericAxisTypes, hiddenSeries);

  for (const [axisId, type] of numericAxisTypes) {
    const bindings = axisBindings.get(axisId)!;
    const axisCfg = options.axes[axisId];
    const hasVisible = hasVisibleBindings(bindings);
    const shown = new Extent();
    const full = new Extent();
    let hasBarValueAxis = false;

    const requireFiniteNumber = (val: unknown): number => {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        invalidOption(
          `Axis '${axisId}' (${type}) requires finite numeric values, got '${String(val)}'`,
          `axes.${axisId}`,
        );
      }
      return val;
    };

    const recordVal = (n: number, active: boolean) => {
      if (type === 'log' && n <= 0) {
        invalidOption(`Log axis '${axisId}' requires strictly positive values`, `axes.${axisId}`);
      }
      full.include(n);
      if (active) shown.include(n);
    };

    for (const b of bindings) {
      const { spec } = b.series;
      if (spec.type === 'pie') continue;
      const active = !hasVisible || b.visible;
      if (spec.type === 'bar' && b.isValue) hasBarValueAxis = true;
      if (spec.stack && b.isValue) continue;

      for (const row of b.table.rows) {
        const val = row[b.field];
        if (val === null || val === undefined) continue;
        recordVal(requireFiniteNumber(val), active);
      }
    }

    const stackExt = adjustments.stackAxisExtents.get(axisId);
    if (stackExt) {
      full.include(stackExt.fullMin, stackExt.fullMax);
      // If every binding on this axis is hidden, use its full extent even when another axis is visible.
      shown.include(
        hasVisible ? stackExt.visMin : stackExt.fullMin,
        hasVisible ? stackExt.visMax : stackExt.fullMax,
      );
      if (stackExt.hasFullPercent) {
        recordVal(0, !hasVisible || stackExt.hasPercent);
        recordVal(100, !hasVisible || stackExt.hasPercent);
      }
    }
    if (hasBarValueAxis && type === 'linear') {
      if (Number.isFinite(full.min)) full.include(0);
      if (Number.isFinite(shown.min)) shown.include(0);
    }

    const checkNumericBound = (
      bound: number | Date | undefined,
      key: 'min' | 'max',
    ): number | undefined => {
      if (bound === undefined) return undefined;
      if (typeof bound !== 'number' || !Number.isFinite(bound)) {
        invalidOption(
          `Axis '${axisId}' (${type}) requires numeric ${key}`,
          `axes.${axisId}.${key}`,
        );
      }
      if (type === 'log' && bound <= 0) {
        invalidOption(`Log axis '${axisId}' ${key} must be > 0`, `axes.${axisId}.${key}`);
      }
      return bound;
    };
    const cfgMin = checkNumericBound(axisCfg?.min, 'min');
    const cfgMax = checkNumericBound(axisCfg?.max, 'max');
    const domain = resolveDomain(axisId, cfgMin, cfgMax, hasVisible, shown, full);
    resolvedAxes.set(axisId, { id: axisId, type, domain });
  }

  // Preserve original axisBindings encounter order across category/time/numeric axes.
  const axes = new Map(Array.from(axisBindings.keys(), (id) => [id, resolvedAxes.get(id)!]));

  options.zoom.axes?.forEach((id, i) => {
    const axis = axes.get(id);
    if (!axis || axis.type === 'category')
      throw new OrdinateError('unsupported', 'Zoom needs a bound time or linear axis', {
        path: `zoom.axes[${i}]`,
      });
  });
  return { tables, axes, adjustments };
}
