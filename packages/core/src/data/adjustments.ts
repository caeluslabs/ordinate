import { OrdinateError } from '../diagnostics/errors.js';
import type { CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import type { AxisType } from '../api/ordinate-api.js';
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
  readonly stackRanges: ReadonlyMap<string, StackRange>;
  readonly stackOuterPos: ReadonlyMap<string, ReadonlyMap<string, string>>;
  readonly stackOuterNeg: ReadonlyMap<string, ReadonlyMap<string, string>>;
  readonly stackAxisExtents: ReadonlyMap<string, AxisStackExtent>;
}

const catKey = (value: unknown): string =>
  value instanceof Date ? value.toISOString() : String(value);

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
  const fullStackPos = new Map<string, Map<string, Map<string, number>>>();
  const fullStackNeg = new Map<string, Map<string, Map<string, number>>>();
  const visStackPos = new Map<string, Map<string, Map<string, number>>>();
  const visStackNeg = new Map<string, Map<string, Map<string, number>>>();
  const visPercentTotals = new Map<string, Map<string, number>>();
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
    root: Map<string, Map<string, Map<string, number>>>,
    axisId: string,
    stackId: string,
    group: string,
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

  const stackedSeries: Array<{
    s: NormalizedSeries;
    table: SeriesTable;
    horiz: boolean;
    catF: string;
    valF: string;
    valAxisId: string;
    stackId: string;
    mode: 'normal' | 'percent';
    active: boolean;
  }> = [];

  for (const s of options.series) {
    if (s.spec.type === 'pie' || !s.spec.stack || !s.axis) continue;
    const table = tables.get(s.id);
    if (!table) continue;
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
      horiz,
      catF,
      valF,
      valAxisId,
      stackId,
      mode,
      active: visActive,
    });

    if (mode === 'percent') {
      const ext = ensureExtent(valAxisId);
      const totals = visPercentTotals.get(stackId) ?? new Map<string, number>();
      for (const row of table.rows) {
        const val = row[valF];
        if (val === null || val === undefined) continue;
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          throw new OrdinateError(
            'invalid-option',
            `Axis '${valAxisId}' (${axisType}) requires finite numeric values, got '${String(val)}'`,
            { path: `axes.${valAxisId}` },
          );
        }
        if (val < 0) {
          throw new OrdinateError(
            'invalid-option',
            `Percentage stack '${stackId}' requires non-negative values`,
            { path: `axes.${valAxisId}` },
          );
        }
        if (visActive && val > 0) {
          const g = catKey(row[catF]);
          totals.set(g, (totals.get(g) ?? 0) + val);
        }
      }
      if (visActive) visPercentTotals.set(stackId, totals);
      if (table.rows.length > 0) {
        ext.hasFullPercent = true;
        if (active) ext.hasPercent = true;
      }
    } else {
      for (const row of table.rows) {
        const val = row[valF];
        if (val === null || val === undefined) continue;
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          throw new OrdinateError(
            'invalid-option',
            `Axis '${valAxisId}' (${axisType}) requires finite numeric values, got '${String(val)}'`,
            { path: `axes.${valAxisId}` },
          );
        }
        if (axisType === 'log' && val <= 0) {
          throw new OrdinateError(
            'invalid-option',
            `Log axis '${valAxisId}' requires strictly positive values`,
            { path: `axes.${valAxisId}` },
          );
        }
        const g = catKey(row[catF]);
        addAccum(val >= 0 ? fullStackPos : fullStackNeg, valAxisId, stackId, g, val);
        if (active) addAccum(val >= 0 ? visStackPos : visStackNeg, valAxisId, stackId, g, val);
      }
    }
  }

  // Normal stacks accumulate monotonically away from zero on each sign branch.
  // Zero plus the final totals bounds every intermediate interval on linear axes.
  for (const [axisId, byStack] of [...fullStackPos, ...fullStackNeg]) {
    const ext = ensureExtent(axisId);
    if (axisTypes.get(axisId) === 'linear') {
      ext.fullMin = Math.min(ext.fullMin, 0);
      ext.fullMax = Math.max(ext.fullMax, 0);
    }
    for (const map of byStack.values()) {
      for (const total of map.values()) {
        if (total < ext.fullMin) ext.fullMin = total;
        if (total > ext.fullMax) ext.fullMax = total;
      }
    }
  }
  for (const [axisId, byStack] of [...visStackPos, ...visStackNeg]) {
    const ext = ensureExtent(axisId);
    const axisType = axisTypes.get(axisId) ?? 'linear';
    if (axisType === 'linear') {
      ext.visMin = Math.min(ext.visMin, 0);
      ext.visMax = Math.max(ext.visMax, 0);
    }
    for (const map of byStack.values()) {
      for (const total of map.values()) {
        if (axisType === 'log' && total <= 0) {
          throw new OrdinateError(
            'invalid-option',
            `Log axis '${axisId}' requires strictly positive values`,
            { path: `axes.${axisId}` },
          );
        }
        if (total < ext.visMin) ext.visMin = total;
        if (total > ext.visMax) ext.visMax = total;
      }
    }
  }

  // 3. Assign deterministic [start, end] intervals and outer bar cap markers for visible series.
  const stackRanges = new Map<string, StackRange>();
  const runPosAcc = new Map<string, Map<string, number>>();
  const runNegAcc = new Map<string, Map<string, number>>();

  for (const item of stackedSeries) {
    if (!item.active) continue;
    const { s, table, catF, valF, stackId, mode } = item;
    const posOuter =
      s.spec.type === 'bar' ? (stackOuterPos.get(stackId) ?? new Map<string, string>()) : null;
    const negOuter =
      s.spec.type === 'bar' ? (stackOuterNeg.get(stackId) ?? new Map<string, string>()) : null;

    table.rows.forEach((row, i) => {
      const v = row[valF];
      if (typeof v !== 'number' || !Number.isFinite(v)) return;
      const g = catKey(row[catF]);
      if (mode === 'percent') {
        const total = visPercentTotals.get(stackId)?.get(g) ?? 0;
        if (total <= 0) return;
        const map = runPosAcc.get(stackId) ?? new Map<string, number>();
        const start = map.get(g) ?? 0;
        const end = start + (v / total) * 100;
        map.set(g, end);
        runPosAcc.set(stackId, map);
        stackRanges.set(`${s.id}:${i}`, { start, end });
      } else {
        const root = v >= 0 ? runPosAcc : runNegAcc;
        const map = root.get(stackId) ?? new Map<string, number>();
        const start = map.get(g) ?? 0;
        const end = start + v;
        map.set(g, end);
        root.set(stackId, map);
        stackRanges.set(`${s.id}:${i}`, { start, end });
      }
      if (posOuter && negOuter && v !== 0) {
        if (v > 0) posOuter.set(g, `${s.id}:${i}`);
        else negOuter.set(g, `${s.id}:${i}`);
      }
    });

    if (posOuter) stackOuterPos.set(stackId, posOuter);
    if (negOuter) stackOuterNeg.set(stackId, negOuter);
  }

  return { dodgeBySeries, stackRanges, stackOuterPos, stackOuterNeg, stackAxisExtents };
}
