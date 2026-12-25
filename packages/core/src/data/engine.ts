import { isFiniteNum } from '../normalize/validate.js';
import type { AxisType, Key } from '../api/ordinate-api.js';
import { invalidOption, fail } from '../diagnostics/errors.js';
import type { CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import { computeChartAdjustments } from './adjustments.js';
import { categoryKey } from './category.js';
import { toTimestamp } from './time.js';
import type { DataEngineResult, DataRow, InferredAxis, SeriesTable } from './types.js';

// Dense line compilers read columns directly. Retain two numbers per point
// instead of a second set of row objects when the records have that shape.
function snapshotRecords(
  rows: readonly DataRow[],
  compact: boolean,
): {
  buildRows: () => readonly DataRow[];
  col: SeriesTable['col'];
  numericColumn?: NonNullable<SeriesTable['numericColumn']>;
} {
  const count = rows.length;
  const first = 0 in rows ? { ...rows[0] } : undefined;
  const fields = compact && first ? Object.keys(first) : [];
  const a = fields[0]!;
  const b = fields[1]!;
  if (
    !first ||
    fields.length !== 2 ||
    typeof first[a] !== 'number' ||
    typeof first[b] !== 'number'
  ) {
    return finish([], first);
  }

  const left = new Float64Array(count);
  const right = new Float64Array(count);
  left[0] = first[a];
  right[0] = first[b];
  const unpack = (length: number) =>
    Array.from({ length }, (_, i) => ({ [a]: left[i], [b]: right[i] }));

  for (let i = 1; i < count; i++) {
    if (!(i in rows)) return finish(unpack(i), undefined);
    // Snapshot before inspecting fields. A later row can introduce getters.
    const row = { ...rows[i] };
    let field = 0;
    for (const key in row) {
      const value = row[key];
      if (key !== (field === 0 ? a : b) || typeof value !== 'number') return finish(unpack(i), row);
      if (field++ === 0) left[i] = value;
      else right[i] = value;
    }
    if (field !== 2) return finish(unpack(i), row);
  }
  const numericColumn = (field: string) => (field === a ? left : field === b ? right : undefined);
  return {
    numericColumn,
    buildRows: () => unpack(count),
    col: (field) => {
      const column = numericColumn(field);
      return (i) => column?.[i];
    },
  };

  // Preserve all fields and sparse holes without rereading the prefix.
  function finish(records: DataRow[], current: DataRow | undefined) {
    const i = records.length;
    records.length = count;
    if (current) records[i] = current;
    for (let j = i + 1; j < count; j++) {
      if (j in rows) records[j] = { ...rows[j] };
    }
    return { buildRows: () => records, col: (f: string) => (i: number) => records[i]?.[f] };
  }
}

/** Materializes any `NormalizedSeries` data source into a uniform `SeriesTable`. */
export function materializeSeries(series: NormalizedSeries): SeriesTable {
  const { source } = series;
  let buildRows: () => readonly DataRow[];
  let numericColumn: SeriesTable['numericColumn'];
  let col: SeriesTable['col'];
  let rawData: readonly unknown[];
  let dataKey: string | undefined;

  switch (source.kind) {
    case 'records': {
      rawData = source.rawData ?? source.rows;
      dataKey = source.dataKey;
      // Derived rows (summaries, OHLC, running totals) are already private snapshots.
      if (source.rawData && source.rawData !== source.rows) {
        buildRows = () => source.rows;
        col = (field) => (i) => source.rows[i]?.[field];
        break;
      }
      const records = snapshotRecords(
        source.rows,
        series.spec.type === 'line' && dataKey === undefined,
      );
      buildRows = records.buildRows;
      col = records.col;
      numericColumn = records.numericColumn;
      break;
    }
    case 'numeric': {
      const { values, labels } = source;
      const catF =
        series.type === 'pie' ||
        series.type === 'funnel' ||
        series.type === 'polarBar' ||
        series.type === 'radialBar' ||
        series.type === 'waffle'
          ? '__name'
          : '__category';
      const hm = series.type === 'heatmap';
      const name = series.name;
      rawData = values;
      buildRows = () =>
        values.map((v, i) => ({
          [catF]: labels ? labels[i] : String(i),
          __value: v,
          ...(hm && { __row: name }),
        }));
      col = (f) =>
        f === '__value'
          ? (i) => values[i]
          : f === catF
            ? labels
              ? (i) => labels[i]
              : (i) => String(i)
            : hm && f === '__row'
              ? () => name
              : () => undefined;
      break;
    }
    case 'points': {
      const { points, columns } = source;
      rawData = points;
      if (columns)
        numericColumn = (field) =>
          field === '__x' ? columns[0] : field === '__y' ? columns[1] : undefined;
      col = (field) => {
        const axis = ['__x', '__y', '__y2'].indexOf(field);
        if (axis < 0) return () => undefined;
        const values = columns?.[axis];
        return values ? (i) => values[i] : (i) => points[i]?.[axis];
      };
      buildRows = () => {
        const x = col('__x');
        const y = col('__y');
        return points.map((p, i) =>
          p.length > 2 ? { __x: x(i), __y: y(i), __y2: p[2] } : { __x: x(i), __y: y(i) },
        );
      };
      break;
    }
    case 'pie': {
      const { items } = source;
      rawData = items;
      buildRows = () => items.map((it) => ({ name: it.name, value: it.value }));
      col = (f) => (f === 'name' || f === 'value' ? (i) => items[i]?.[f] : () => undefined);
      break;
    }
    case 'bins': {
      const { bins } = source;
      rawData = bins;
      buildRows = () => bins.map((b) => ({ __x0: b.x0, __x1: b.x1, __count: b.count }));
      col = (f) => {
        const field = f.slice(2);
        return f.startsWith('__') && (field === 'x0' || field === 'x1' || field === 'count')
          ? (i) => bins[i]?.[field]
          : () => undefined;
      };
      break;
    }
  }

  let cachedRows: readonly DataRow[] | undefined;
  let cachedKeys: readonly Key[] | undefined;
  return {
    col,
    ...(numericColumn && { numericColumn }),
    seriesId: series.id,
    get rows(): readonly DataRow[] {
      return (cachedRows ??= buildRows());
    },
    get keys(): readonly Key[] {
      return (cachedKeys ??=
        dataKey !== undefined ? this.rows.map((r) => r[dataKey] as Key) : rawData.map((_, i) => i));
    },
    ...(dataKey !== undefined && { keyed: true }),
    rawData,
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
    if (isFiniteNum(low) && low < this.min) this.min = low;
    if (isFiniteNum(high) && high > this.max) this.max = high;
  }
}

function numericExtent(table: SeriesTable, field: string, axisId: string, type: AxisType) {
  const column = table.numericColumn?.(field);
  const getVal = table.col(field);
  const count = table.rawData.length;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < count; i++) {
    const val = column ? column[i] : getVal(i);
    if (val === null || val === undefined) continue;
    if (!isFiniteNum(val)) {
      invalidOption(
        `Axis '${axisId}' (${type}) requires finite numeric values, got '${String(val)}'`,
        `axes.${axisId}`,
      );
    }
    if (type === 'log' && val <= 0) {
      invalidOption(`Log axis '${axisId}' requires strictly positive values`, `axes.${axisId}`);
    }
    if (val < low) low = val;
    if (val > high) high = val;
  }
  return [low, high] as const;
}

function resolveDomain(
  axisId: string,
  min: number | undefined,
  max: number | undefined,
  visible: boolean,
  shown: Extent,
  full: Extent,
  fallback = 0,
): readonly [number, number] {
  let lo =
    min ?? (isFiniteNum(shown.min) ? shown.min : isFiniteNum(full.min) ? full.min : fallback);
  let hi = max ?? (isFiniteNum(shown.max) ? shown.max : isFiniteNum(full.max) ? full.max : lo);
  if (visible && lo > hi) {
    if (min !== undefined && max === undefined && isFiniteNum(full.max)) hi = full.max;
    if (max !== undefined && min === undefined && isFiniteNum(full.min)) lo = full.min;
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
    const getVal = table.col(field);
    for (let i = 0; i < table.rawData.length; i++) yield getVal(i);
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
    if (
      series.spec.type === 'pie' ||
      series.spec.type === 'funnel' ||
      series.spec.type === 'polarBar' ||
      series.spec.type === 'bullet' ||
      series.spec.type === 'calendar' ||
      series.spec.type === 'gantt' ||
      series.spec.type === 'tree' ||
      series.spec.type === 'parallel' ||
      series.spec.type === 'network' ||
      series.spec.type === 'chord' ||
      series.spec.type === 'pack' ||
      series.spec.type === 'icicle' ||
      series.spec.type === 'timeline' ||
      series.spec.type === 'radialBar' ||
      series.spec.type === 'waffle' ||
      series.spec.type === 'streamgraph' ||
      series.spec.type === 'marimekko' ||
      series.spec.type === 'venn' ||
      !series.axis
    )
      continue;
    const table = tables.get(series.id)!;
    const valueChannel =
      'orientation' in series.spec && series.spec.orientation === 'horizontal' ? 'x' : 'y';
    const visible = !hiddenSeries?.has(series.id);
    for (const channel of ['x', 'y'] as const) {
      const id = series.axis[channel];
      const isValue = channel === valueChannel;
      const bindings = axisBindings.get(id) ?? [];
      const add = (field: string) => bindings.push({ series, table, visible, field, isValue });
      add(series.spec.encode[channel]);
      series.extraDomainFields?.(series.spec, isValue).forEach(add);
      axisBindings.set(id, bindings);
    }
  }

  const resolvedAxes = new Map<string, InferredAxis>();
  const numericAxisTypes = new Map<string, AxisType>();
  const hasVisibleBindings = (bindings: readonly AxisBindingEntry[]) =>
    Boolean(hiddenSeries?.size) && bindings.some((b) => b.visible);

  for (const [axisId, bindings] of axisBindings) {
    const axisCfg = options.axes[axisId];
    const type =
      axisCfg?.type !== undefined ? axisCfg.type : inferScaleType(boundValues(bindings), undefined);
    if (type !== 'linear' && type !== 'log' && bindings.some((b) => b.series.type === 'scatter')) {
      invalidOption('Scatter requires linear or log axes', `axes.${axisId}.type`);
    }
    if (type !== 'linear' && bindings.some((b) => b.isValue && b.series.traits?.linearValue)) {
      invalidOption(`Series values require a linear axis, got '${type}'`, `axes.${axisId}.type`);
    }
    if (type !== 'linear' && bindings.some((b) => b.series.type === 'histogram')) {
      invalidOption(`Histogram requires linear axes, got '${type}'`, `axes.${axisId}.type`);
    }
    if (
      type !== 'linear' &&
      type !== 'log' &&
      bindings.some((b) => b.isValue && b.series.type === 'line')
    ) {
      invalidOption(
        `Line values require a linear or log axis, got '${type}'`,
        `axes.${axisId}.type`,
      );
    }
    if (
      type === 'log' &&
      bindings.some((b) => b.isValue && b.series.spec.type !== 'pie' && b.series.spec.stack)
    ) {
      fail('unsupported', 'Log scale is not supported for stacked series', `axes.${axisId}.type`);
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
      for (const b of bindings) {
        const getVal = b.table.col(b.field);
        for (let i = 0; i < b.table.rawData.length; i++) {
          const val = getVal(i);
          if (val === null || val === undefined) continue;
          categories.add(categoryKey(val));
        }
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
        const getVal = b.table.col(b.field);
        for (let i = 0; i < b.table.rawData.length; i++) {
          const val = getVal(i);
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

    for (const b of bindings) {
      const { spec } = b.series;
      if (spec.type === 'pie') continue;
      const active = !hasVisible || b.visible;
      if (b.series.traits?.includeZero && b.isValue) hasBarValueAxis = true;
      if (spec.stack && b.isValue) continue;

      // Tuple columns are finite by construction. Fixed linear axes need
      // neither an inferred extent nor the positivity check of log axes.
      const { source } = b.series;
      if (
        type === 'linear' &&
        axisCfg?.min !== undefined &&
        axisCfg.max !== undefined &&
        source.kind === 'points' &&
        source.columns &&
        (b.field === '__x' || b.field === '__y')
      )
        continue;
      const [low, high] = numericExtent(b.table, b.field, axisId, type);
      full.include(low, high);
      if (active) shown.include(low, high);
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
        if (type === 'log') {
          invalidOption(`Log axis '${axisId}' requires strictly positive values`, `axes.${axisId}`);
        }
        full.include(0, 100);
        if (!hasVisible || stackExt.hasPercent) shown.include(0, 100);
      }
    }
    if (hasBarValueAxis && type === 'linear') {
      if (isFiniteNum(full.min)) full.include(0);
      if (isFiniteNum(shown.min)) shown.include(0);
    }

    const checkNumericBound = (
      bound: number | Date | undefined,
      key: 'min' | 'max',
    ): number | undefined => {
      if (bound === undefined) return undefined;
      if (!isFiniteNum(bound)) {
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
    const fallback = type === 'log' ? (cfgMax !== undefined && cfgMax < 1 ? cfgMax / 10 : 1) : 0;
    const domain = resolveDomain(axisId, cfgMin, cfgMax, hasVisible, shown, full, fallback);
    resolvedAxes.set(axisId, { id: axisId, type, domain });
  }

  // Preserve original axisBindings encounter order across category/time/numeric axes.
  const axes = new Map(Array.from(axisBindings.keys(), (id) => [id, resolvedAxes.get(id)!]));

  options.zoom.axes?.forEach((id, i) => {
    const axis = axes.get(id);
    if (!axis || axis.type === 'category')
      fail('unsupported', 'Zoom needs a bound time, linear, or log axis', `zoom.axes[${i}]`);
  });
  options.annotations.forEach((ann, i) => {
    if (axes.get(ann.axis)?.type === 'category') {
      fail(
        'unsupported',
        `Line annotations are not supported on category axis '${ann.axis}'`,
        `annotations[${i}].axis`,
      );
    }
  });
  return { tables, axes, adjustments };
}
