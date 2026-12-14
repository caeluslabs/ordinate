import { OrdinateError } from '../diagnostics/errors.js';
import type { CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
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

  // 1. Dodge groups for visible unstacked bar series sharing orientation + axes.
  const dodgeLists = new Map<string, string[]>();
  for (const s of options.series) {
    if (hidden?.has(s.id) || s.spec.type !== 'bar' || s.spec.stack || !s.axis) continue;
    const key = `${s.spec.orientation ?? 'vertical'}:${s.axis.x}:${s.axis.y}`;
    const list = dodgeLists.get(key) ?? [];
    list.push(s.id);
    dodgeLists.set(key, list);
  }
  const dodgeBySeries = new Map<string, DodgeGroup>();
  for (const peers of dodgeLists.values()) {
    peers.forEach((id, index) => {
      dodgeBySeries.set(id, { peers, index, count: Math.max(1, peers.length) });
    });
  }

  // 2. Stack totals (full & visible) + outer-cap tracking across stacked bar/line series.
  const fullStackPos = new Map<string, Map<string, Map<string | number, number>>>();
  const fullStackNeg = new Map<string, Map<string, Map<string | number, number>>>();
  const visStackPos = new Map<string, Map<string, Map<string | number, number>>>();
  const visStackNeg = new Map<string, Map<string, Map<string | number, number>>>();
  const visPercentTotals = new Map<string, Map<string | number, number>>();
  const stackOuterPos = new Map<string, Map<string, string>>();
  const stackOuterNeg = new Map<string, Map<string, string>>();
  const stackAxisExtents = new Map<
    string,
    {
      fullMin: number;
      fullMax: number;
      visMin: number;
      visMax: number;
      hasPercent: boolean;
      hasFullPercent: boolean;
    }
  >();

  const ensureExtent = (axisId: string) => {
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
      stackAxisExtents.set(axisId, ext);
    }
    return ext;
  };

  const addAccum = (
    root: Map<string, Map<string, Map<string | number, number>>>,
    axisId: string,
    stackId: string,
    group: string | number,
    delta: number,
  ) => {
    let byStack = root.get(axisId);
    if (!byStack) {
      byStack = new Map();
      root.set(axisId, byStack);
    }
    let map = byStack.get(stackId);
    if (!map) {
      map = new Map();
      byStack.set(stackId, map);
    }
    map.set(group, (map.get(group) ?? 0) + delta);
  };

  function axisError(axisId: string, message: string): never {
    throw new OrdinateError('invalid-option', message, { path: `axes.${axisId}` });
  }

  const stackedSeries: Array<{
    s: NormalizedSeries;
    table: SeriesTable;
    catF: string;
    valF: string;
    stackId: string;
    mode: 'normal' | 'percent';
    active: boolean;
  }> = [];

  for (const s of options.series) {
    if (s.spec.type === 'pie' || !s.spec.stack || !s.axis) continue;
    const table = tables.get(s.id);
    if (!table) continue;
    const len = table.rawData.length;
    const horiz = s.spec.type === 'bar' && s.spec.orientation === 'horizontal';
    const valAxisId = horiz ? s.axis.x : s.axis.y;
    const axisType = axisTypes.get(valAxisId) ?? 'linear';
    const catF = horiz ? s.spec.encode.y : s.spec.encode.x;
    const valF = horiz ? s.spec.encode.x : s.spec.encode.y;
    const stackId = s.spec.stack;
    const mode = s.spec.stackMode ?? 'normal';
    const active = !hasVisible || !hidden.has(s.id);
    const visActive = !hidden?.has(s.id);

    stackedSeries.push({
      s,
      table,
      catF,
      valF,
      stackId,
      mode,
      active: visActive,
    });

    const percent = mode === 'percent';
    const totals = percent
      ? (visPercentTotals.get(stackId) ?? new Map<string | number, number>())
      : undefined;
    const ext = percent ? ensureExtent(valAxisId) : undefined;
    const getCat = table.col ? table.col(catF) : (i: number) => table.rows[i]?.[catF];
    const getVal = table.col ? table.col(valF) : (i: number) => table.rows[i]?.[valF];
    for (let i = 0; i < len; i++) {
      const val = getVal(i);
      if (val === null || val === undefined) continue;
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        axisError(
          valAxisId,
          `Axis '${valAxisId}' (${axisType}) requires finite numeric values, got '${String(val)}'`,
        );
      }
      const rawCat = getCat(i);
      const g = typeof rawCat === 'number' ? rawCat : categoryKey(rawCat);
      if (totals) {
        if (val < 0) {
          axisError(valAxisId, `Percentage stack '${stackId}' requires non-negative values`);
        }
        if (visActive && val > 0) {
          totals.set(g, (totals.get(g) ?? 0) + val);
        }
      } else {
        if (axisType === 'log' && val <= 0) {
          axisError(valAxisId, `Log axis '${valAxisId}' requires strictly positive values`);
        }
        addAccum(val >= 0 ? fullStackPos : fullStackNeg, valAxisId, stackId, g, val);
        if (active) addAccum(val >= 0 ? visStackPos : visStackNeg, valAxisId, stackId, g, val);
      }
    }
    if (totals && visActive) visPercentTotals.set(stackId, totals);
    if (ext && len > 0) {
      ext.hasFullPercent = true;
      if (active) ext.hasPercent = true;
    }
  }

  // Normal stacks accumulate monotonically away from zero on each sign branch.
  // Zero plus the final totals bounds every intermediate interval on linear axes.
  for (const visible of [false, true]) {
    const min = visible ? 'visMin' : 'fullMin';
    const max = visible ? 'visMax' : 'fullMax';
    const roots = visible ? [...visStackPos, ...visStackNeg] : [...fullStackPos, ...fullStackNeg];
    for (const [axisId, byStack] of roots) {
      const ext = ensureExtent(axisId);
      const axisType = axisTypes.get(axisId) ?? 'linear';
      if (axisTypes.get(axisId) === 'linear' || (visible && axisType === 'linear')) {
        ext[min] = Math.min(ext[min], 0);
        ext[max] = Math.max(ext[max], 0);
      }
      for (const map of byStack.values()) {
        for (const total of map.values()) {
          if (visible && axisType === 'log' && total <= 0) {
            axisError(axisId, `Log axis '${axisId}' requires strictly positive values`);
          }
          if (total < ext[min]) ext[min] = total;
          if (total > ext[max]) ext[max] = total;
        }
      }
    }
  }

  // 3. Assign deterministic [start, end] intervals and outer bar cap markers for visible series.
  const stackRanges = new Map<string, Float64Array>();
  const runPosAcc = new Map<string, Map<string | number, number>>();
  const runNegAcc = new Map<string, Map<string | number, number>>();

  const getMap = (root: Map<string, Map<string | number, number>>, id: string) => {
    let m = root.get(id);
    if (!m) root.set(id, (m = new Map()));
    return m;
  };

  for (const item of stackedSeries) {
    if (!item.active) continue;
    const { s, table, catF, valF, stackId, mode } = item;
    const len = table.rawData.length;
    const isBar = s.spec.type === 'bar';
    const posOuter = isBar ? (stackOuterPos.get(stackId) ?? new Map<string, string>()) : null;
    const negOuter = isBar ? (stackOuterNeg.get(stackId) ?? new Map<string, string>()) : null;
    const ranges = new Float64Array(len * 2).fill(Number.NaN);
    stackRanges.set(s.id, ranges);

    const pctTotals = mode === 'percent' ? visPercentTotals.get(stackId) : undefined;
    const posMap = getMap(runPosAcc, stackId);
    const negMap = mode === 'percent' ? posMap : getMap(runNegAcc, stackId);
    const getCat = table.col ? table.col(catF) : (i: number) => table.rows[i]?.[catF];
    const getVal = table.col ? table.col(valF) : (i: number) => table.rows[i]?.[valF];
    for (let i = 0; i < len; i++) {
      const v = getVal(i);
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      const rawCat = getCat(i);
      const g = typeof rawCat === 'number' ? rawCat : categoryKey(rawCat);
      if (mode === 'percent') {
        const total = pctTotals?.get(g) ?? 0;
        if (total <= 0) continue;
        const start = posMap.get(g) ?? 0;
        const end = start + (v / total) * 100;
        posMap.set(g, end);
        ranges[i * 2] = start;
        ranges[i * 2 + 1] = end;
      } else {
        const map = v >= 0 ? posMap : negMap;
        const start = map.get(g) ?? 0;
        const end = start + v;
        map.set(g, end);
        ranges[i * 2] = start;
        ranges[i * 2 + 1] = end;
      }
      if (posOuter && negOuter && v !== 0) {
        const outerKey = categoryKey(rawCat);
        if (v > 0) posOuter.set(outerKey, `${s.id}:${i}`);
        else negOuter.set(outerKey, `${s.id}:${i}`);
      }
    }

    if (posOuter) stackOuterPos.set(stackId, posOuter);
    if (negOuter) stackOuterNeg.set(stackId, negOuter);
  }

  return { dodgeBySeries, stackRanges, stackOuterPos, stackOuterNeg, stackAxisExtents };
}
