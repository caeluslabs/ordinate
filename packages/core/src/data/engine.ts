import type { AxisType, Key } from '../api/ordinate-api.js';
import { OrdinateError } from '../diagnostics/errors.js';
import type { DataTransform } from '../model/composition.js';
import type { CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import type { DataEngineResult, DataRow, InferredAxis, SeriesTable } from './types.js';

const ISO_DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

const ROW_INDEX = Symbol('rowIndex');

function categoryLabel(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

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
    throw new OrdinateError('invalid-option', 'Invalid Date value', { path });
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (allowIsoString && typeof value === 'string') {
    const ms = parseIsoDate(value);
    if (Number.isFinite(ms)) return ms;
  }
  throw new OrdinateError('invalid-option', `Expected a valid time value, got '${String(value)}'`, {
    path,
  });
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
          const group = transform.groupBy ? categoryLabel(row[transform.groupBy]) : '__all';
          const val = row[transform.field];
          if (typeof val === 'number' && Number.isFinite(val)) {
            totals.set(group, (totals.get(group) ?? 0) + Math.abs(val));
          }
        }
        current = current.map((row) => {
          const group = transform.groupBy ? categoryLabel(row[transform.groupBy]) : '__all';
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
  let keys: Key[];
  let rawData: readonly unknown[];
  let keyed = false;

  switch (source.kind) {
    case 'records': {
      baseRows = source.rows.map((r) => ({ ...r }));
      keyed = source.dataKey !== undefined;
      keys = keyed
        ? source.rows.map((r) => r[source.dataKey!] as Key)
        : source.rows.map((_, i) => i);
      rawData = source.rows;
      break;
    }
    case 'numeric': {
      const catField = series.type === 'pie' ? '__name' : '__category';
      baseRows = source.values.map((val, i) => ({
        [catField]: source.labels ? source.labels[i] : String(i),
        __value: val,
      }));
      keys = source.values.map((_, i) => i);
      rawData = source.values;
      break;
    }
    case 'points': {
      baseRows = source.points.map(([x, y]) => ({ __x: x, __y: y }));
      keys = source.points.map((_, i) => i);
      rawData = source.points;
      break;
    }
    case 'pie': {
      baseRows = source.items.map((item) => ({ name: item.name, value: item.value }));
      keys = source.items.map((_, i) => i);
      rawData = source.items;
      break;
    }
  }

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
export function inferScaleType(values: readonly unknown[], declaredType?: AxisType): AxisType {
  if (declaredType !== undefined) return declaredType;
  for (const value of values) {
    if (value === null || value === undefined) continue;
    if (value instanceof Date) return 'time';
    if (typeof value === 'string') return 'category';
    if (typeof value === 'number') return 'linear';
  }
  return 'linear';
}

interface AxisBindingEntry {
  readonly series: NormalizedSeries;
  readonly table: SeriesTable;
  readonly channel: 'x' | 'y';
  readonly field: string;
}

/**
 * Runs the data engine over a `CanonicalOptions` model:
 * materializes all series tables, infers axis scale types, and computes axis domains
 * (including bar zero-baseline, stacked extents, and explicit min/max bounds).
 */
export function prepareData(
  options: CanonicalOptions,
  hiddenSeries?: ReadonlySet<string>,
): DataEngineResult {
  const tables = new Map<string, SeriesTable>();
  const axisBindings = new Map<string, AxisBindingEntry[]>();

  for (const series of options.series) {
    const table = materializeSeries(series);
    tables.set(series.id, table);

    if (series.spec.type === 'pie' || !series.axis) continue;
    const addBinding = (axisId: string, channel: 'x' | 'y', field: string) => {
      let list = axisBindings.get(axisId);
      if (!list) {
        list = [];
        axisBindings.set(axisId, list);
      }
      list.push({ series, table, channel, field });
    };
    addBinding(series.axis.x, 'x', series.spec.encode.x);
    addBinding(series.axis.y, 'y', series.spec.encode.y);
  }

  const axes = new Map<string, InferredAxis>();

  for (const [axisId, bindings] of axisBindings) {
    const axisCfg = options.axes[axisId];
    const allValues: unknown[] = [];
    for (const b of bindings) {
      for (const row of b.table.rows) allValues.push(row[b.field]);
    }

    const type = inferScaleType(allValues, axisCfg?.type);

    if (type === 'category') {
      if (axisCfg?.min !== undefined) {
        throw new OrdinateError(
          'invalid-option',
          `Category axis '${axisId}' does not support 'min'`,
          {
            path: `axes.${axisId}.min`,
          },
        );
      }
      if (axisCfg?.max !== undefined) {
        throw new OrdinateError(
          'invalid-option',
          `Category axis '${axisId}' does not support 'max'`,
          {
            path: `axes.${axisId}.max`,
          },
        );
      }
      const seen = new Set<string>();
      const categories: string[] = [];
      for (const val of allValues) {
        if (val === null || val === undefined) continue;
        const label = categoryLabel(val);
        if (!seen.has(label)) {
          seen.add(label);
          categories.push(label);
        }
      }
      axes.set(axisId, { id: axisId, type, categories });
      continue;
    }

    if (type === 'time') {
      const hasVisible =
        hiddenSeries !== undefined &&
        hiddenSeries.size > 0 &&
        bindings.some((b) => !hiddenSeries.has(b.series.id));
      let minMs = Infinity;
      let maxMs = -Infinity;
      let fullMinMs = Infinity;
      let fullMaxMs = -Infinity;
      const allowIso = axisCfg?.type === 'time';
      for (const b of bindings) {
        const active = !hasVisible || !hiddenSeries.has(b.series.id);
        for (let i = 0; i < b.table.rows.length; i++) {
          const val = b.table.rows[i]?.[b.field];
          if (val === null || val === undefined) continue;
          const ms = toTimestamp(val, allowIso, `axes.${axisId}`);
          if (ms < fullMinMs) fullMinMs = ms;
          if (ms > fullMaxMs) fullMaxMs = ms;
          if (active) {
            if (ms < minMs) minMs = ms;
            if (ms > maxMs) maxMs = ms;
          }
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
      let lo =
        cfgMin ?? (Number.isFinite(minMs) ? minMs : Number.isFinite(fullMinMs) ? fullMinMs : 0);
      let hi =
        cfgMax ?? (Number.isFinite(maxMs) ? maxMs : Number.isFinite(fullMaxMs) ? fullMaxMs : lo);
      if (hasVisible && lo > hi) {
        if (cfgMin !== undefined && cfgMax === undefined && Number.isFinite(fullMaxMs))
          hi = fullMaxMs;
        if (cfgMax !== undefined && cfgMin === undefined && Number.isFinite(fullMinMs))
          lo = fullMinMs;
      }
      if (lo > hi) {
        throw new OrdinateError('invalid-option', `Axis '${axisId}' min exceeds max`, {
          path: `axes.${axisId}`,
        });
      }
      axes.set(axisId, { id: axisId, type, timeDomain: [new Date(lo), new Date(hi)] });
      continue;
    }

    // Numeric domain ('linear' | 'log')
    const hasVisible =
      hiddenSeries !== undefined &&
      hiddenSeries.size > 0 &&
      bindings.some((b) => !hiddenSeries.has(b.series.id));
    let minVal = Infinity;
    let maxVal = -Infinity;
    let fullMin = Infinity;
    let fullMax = -Infinity;
    let hasBarValueAxis = false;

    const requireFiniteNumber = (val: unknown): number => {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        throw new OrdinateError(
          'invalid-option',
          `Axis '${axisId}' (${type}) requires finite numeric values, got '${String(val)}'`,
          { path: `axes.${axisId}` },
        );
      }
      return val;
    };

    const validateLog = (n: number) => {
      if (type === 'log' && n <= 0) {
        throw new OrdinateError(
          'invalid-option',
          `Log axis '${axisId}' requires strictly positive values`,
          { path: `axes.${axisId}` },
        );
      }
    };

    const recordVal = (n: number, active: boolean) => {
      validateLog(n);
      if (n < fullMin) fullMin = n;
      if (n > fullMax) fullMax = n;
      if (active) {
        if (n < minVal) minVal = n;
        if (n > maxVal) maxVal = n;
      }
    };

    // Group stacked value bindings so stacked extents sum positive and negative contributions.
    const stackPos = new Map<string, Map<string, number>>();
    const stackNeg = new Map<string, Map<string, number>>();
    const fullStackPos = new Map<string, Map<string, number>>();
    const fullStackNeg = new Map<string, Map<string, number>>();
    let hasPercentStack = false;
    let hasFullPercentStack = false;

    for (const b of bindings) {
      const { spec } = b.series;
      if (spec.type === 'pie') continue;
      const active = !hasVisible || !hiddenSeries.has(b.series.id);
      const horizontal = spec.type === 'bar' && spec.orientation === 'horizontal';
      const isValueChannel = horizontal ? b.channel === 'x' : b.channel === 'y';
      if (spec.type === 'bar' && isValueChannel) hasBarValueAxis = true;

      if (spec.stack && isValueChannel) {
        const mode = spec.stackMode ?? 'normal';
        if (mode === 'percent') {
          for (const row of b.table.rows) {
            const val = row[b.field];
            if (val === null || val === undefined) continue;
            const n = requireFiniteNumber(val);
            if (n < 0) {
              throw new OrdinateError(
                'invalid-option',
                `Percentage stack '${spec.stack}' requires non-negative values`,
                { path: `axes.${axisId}` },
              );
            }
          }
          if (b.table.rows.length > 0) {
            hasFullPercentStack = true;
            if (active) hasPercentStack = true;
          }
          continue;
        }
        const catField = horizontal ? spec.encode.y : spec.encode.x;
        const addStack = (
          posRoot: Map<string, Map<string, number>>,
          negRoot: Map<string, Map<string, number>>,
          group: string,
          n: number,
        ) => {
          const root = n >= 0 ? posRoot : negRoot;
          let map = root.get(spec.stack!);
          if (!map) {
            map = new Map();
            root.set(spec.stack!, map);
          }
          map.set(group, (map.get(group) ?? 0) + n);
        };
        for (const row of b.table.rows) {
          const val = row[b.field];
          if (val === null || val === undefined) continue;
          const n = requireFiniteNumber(val);
          const group = categoryLabel(row[catField]);
          addStack(fullStackPos, fullStackNeg, group, n);
          if (active) addStack(stackPos, stackNeg, group, n);
        }
      } else {
        for (const row of b.table.rows) {
          const val = row[b.field];
          if (val === null || val === undefined) continue;
          recordVal(requireFiniteNumber(val), active);
        }
      }
    }

    for (const map of [...fullStackPos.values(), ...fullStackNeg.values()]) {
      for (const total of map.values()) recordVal(total, false);
    }
    for (const map of [...stackPos.values(), ...stackNeg.values()]) {
      for (const total of map.values()) {
        validateLog(total);
        if (total < minVal) minVal = total;
        if (total > maxVal) maxVal = total;
      }
    }
    if (hasFullPercentStack) {
      recordVal(0, hasPercentStack);
      recordVal(100, hasPercentStack);
    }
    if (hasBarValueAxis && type === 'linear') {
      if (Number.isFinite(fullMin)) {
        if (fullMin > 0) fullMin = 0;
        if (fullMax < 0) fullMax = 0;
      }
      if (Number.isFinite(minVal)) {
        if (minVal > 0) minVal = 0;
        if (maxVal < 0) maxVal = 0;
      }
    }

    const checkNumericBound = (
      bound: number | Date | undefined,
      key: 'min' | 'max',
    ): number | undefined => {
      if (bound === undefined) return undefined;
      if (typeof bound !== 'number' || !Number.isFinite(bound)) {
        throw new OrdinateError(
          'invalid-option',
          `Axis '${axisId}' (${type}) requires numeric ${key}`,
          {
            path: `axes.${axisId}.${key}`,
          },
        );
      }
      if (type === 'log' && bound <= 0) {
        throw new OrdinateError('invalid-option', `Log axis '${axisId}' ${key} must be > 0`, {
          path: `axes.${axisId}.${key}`,
        });
      }
      return bound;
    };
    const cfgMin = checkNumericBound(axisCfg?.min, 'min');
    const cfgMax = checkNumericBound(axisCfg?.max, 'max');
    let lo = cfgMin ?? (Number.isFinite(minVal) ? minVal : Number.isFinite(fullMin) ? fullMin : 0);
    let hi = cfgMax ?? (Number.isFinite(maxVal) ? maxVal : Number.isFinite(fullMax) ? fullMax : lo);
    if (hasVisible && lo > hi) {
      if (cfgMin !== undefined && cfgMax === undefined && Number.isFinite(fullMax)) hi = fullMax;
      if (cfgMax !== undefined && cfgMin === undefined && Number.isFinite(fullMin)) lo = fullMin;
    }
    if (lo > hi) {
      throw new OrdinateError('invalid-option', `Axis '${axisId}' min exceeds max`, {
        path: `axes.${axisId}`,
      });
    }
    axes.set(axisId, { id: axisId, type, domain: [lo, hi] });
  }

  return { tables, axes };
}
