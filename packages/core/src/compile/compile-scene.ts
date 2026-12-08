import type { SeriesOrigin } from '../animate/reconciler.js';
import type { GraphicStyle } from '../api/ordinate-api.js';
import type { DataEngineResult, DataRow, InferredAxis } from '../data/types.js';
import { OrdinateError } from '../diagnostics/errors.js';
import {
  formatValue,
  layoutChart,
  pieLegendId,
  resolveAxisFormat,
  resolveAxisTicks,
} from '../layout/layout.js';
import type { ChartLayout, Padding } from '../layout/types.js';
import type { Curve } from '../model/composition.js';
import type { CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import { createBandScale, type BandScale } from '../scales/band.js';
import { createLinearScale, type LinearScale } from '../scales/linear.js';
import { createTimeScale, type TimeScale } from '../scales/time.js';
import type {
  CornerRadii,
  GroupNode,
  NodeRef,
  Scene,
  SceneNode,
  SceneStyle,
} from '../scene/types.js';
import type { TextMeasurer } from '../text/measurer.js';
import { resolveColor, resolveTheme, type ResolvedTheme } from '../theme/theme.js';

const FONT = 'Inter, system-ui, sans-serif';
const TAU = Math.PI * 2;
const round = (n: number): number => Math.round(n * 100) / 100;

type AnyPoint = readonly [number, number];

/** Builds an SVG path string from points using the resolved composition `Curve` (Amendment A8). */
export function buildCurvePath(points: readonly AnyPoint[], curve: Curve): string {
  const n = points.length;
  if (n === 0) return '';
  const p0 = points[0]!;
  if (n === 1) return `M ${round(p0[0])} ${round(p0[1])}`;

  const parts = [`M ${round(p0[0])} ${round(p0[1])}`];

  if (curve === 'linear') {
    for (let i = 1; i < n; i++) parts.push(`L ${round(points[i]![0])} ${round(points[i]![1])}`);
    return parts.join(' ');
  }

  if (curve === 'step' || curve === 'stepBefore' || curve === 'stepAfter') {
    for (let i = 1; i < n; i++) {
      const [x0, y0] = points[i - 1]!;
      const [x1, y1] = points[i]!;
      if (curve === 'stepBefore') {
        parts.push(`L ${round(x0)} ${round(y1)} L ${round(x1)} ${round(y1)}`);
      } else if (curve === 'stepAfter') {
        parts.push(`L ${round(x1)} ${round(y0)} L ${round(x1)} ${round(y1)}`);
      } else {
        const xm = (x0 + x1) / 2;
        parts.push(
          `L ${round(xm)} ${round(y0)} L ${round(xm)} ${round(y1)} L ${round(x1)} ${round(y1)}`,
        );
      }
    }
    return parts.join(' ');
  }

  if (curve === 'monotone') {
    // Fritsch-Carlson monotone cubic Hermite interpolation (never overshoots data).
    const dx: number[] = [];
    const slope: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const h = points[i + 1]![0] - points[i]![0];
      dx.push(h);
      slope.push(h === 0 ? 0 : (points[i + 1]![1] - points[i]![1]) / h);
    }
    const tangents: number[] = new Array<number>(n).fill(0);
    tangents[0] = slope[0]!;
    tangents[n - 1] = slope[n - 2]!;
    for (let i = 1; i < n - 1; i++) {
      const s0 = slope[i - 1]!;
      const s1 = slope[i]!;
      if (s0 * s1 <= 0) {
        tangents[i] = 0;
      } else {
        const w1 = 2 * dx[i]! + dx[i - 1]!;
        const w2 = dx[i]! + 2 * dx[i - 1]!;
        tangents[i] = (w1 + w2) / (w1 / s0 + w2 / s1);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const [x0, y0] = points[i]!;
      const [x1, y1] = points[i + 1]!;
      const h = (x1 - x0) / 3;
      parts.push(
        `C ${round(x0 + h)} ${round(y0 + tangents[i]! * h)} ${round(x1 - h)} ${round(y1 - tangents[i + 1]! * h)} ${round(x1)} ${round(y1)}`,
      );
    }
    return parts.join(' ');
  }

  // Smooth bezier factor (0..1]
  const t = curve.smoothing * 0.5;
  for (let i = 0; i < n - 1; i++) {
    const prev = points[Math.max(0, i - 1)]!;
    const curr = points[i]!;
    const next = points[i + 1]!;
    const after = points[Math.min(n - 1, i + 2)]!;
    const cp1x = curr[0] + (next[0] - prev[0]) * (t / 3);
    const cp1y = curr[1] + (next[1] - prev[1]) * (t / 3);
    const cp2x = next[0] - (after[0] - curr[0]) * (t / 3);
    const cp2y = next[1] - (after[1] - curr[1]) * (t / 3);
    parts.push(
      `C ${round(cp1x)} ${round(cp1y)} ${round(cp2x)} ${round(cp2y)} ${round(next[0])} ${round(next[1])}`,
    );
  }
  return parts.join(' ');
}

type BuiltAxisScale =
  | {
      readonly kind: 'band';
      readonly scale: BandScale;
      readonly ticks: readonly string[];
      readonly format: CanonicalOptions['axes'][string]['format'];
    }
  | {
      readonly kind: 'linear';
      readonly scale: LinearScale;
      readonly ticks: readonly number[];
      readonly format: CanonicalOptions['axes'][string]['format'];
    }
  | {
      readonly kind: 'time';
      readonly scale: TimeScale;
      readonly ticks: readonly Date[];
      readonly format: CanonicalOptions['axes'][string]['format'];
    };

function resolveStyleColors(
  style: GraphicStyle | undefined,
  theme: ResolvedTheme,
  path: string,
): SceneStyle {
  if (!style) return {};
  return {
    ...(style.fill !== undefined && {
      fill: resolveColor(style.fill, theme.tokens, `${path}.fill`),
    }),
    ...(style.stroke !== undefined && {
      stroke: resolveColor(style.stroke, theme.tokens, `${path}.stroke`),
    }),
    ...(style.strokeWidth !== undefined && { strokeWidth: style.strokeWidth }),
    ...(style.opacity !== undefined && { opacity: style.opacity }),
    ...(style.lineDash !== undefined && { lineDash: style.lineDash }),
  };
}

function mapCoord(built: BuiltAxisScale, raw: unknown): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (built.kind === 'band') {
    const key = raw instanceof Date ? raw.toISOString() : String(raw);
    return built.scale.center(key);
  }
  if (built.kind === 'time') {
    const ms =
      raw instanceof Date ? raw.getTime() : typeof raw === 'number' ? raw : Date.parse(String(raw));
    return Number.isFinite(ms) ? built.scale(ms) : undefined;
  }
  return typeof raw === 'number' && Number.isFinite(raw) ? built.scale(raw) : undefined;
}

function resolveRadiusPx(
  spec: number | `${number}%` | undefined,
  maxR: number,
  fallback: number,
): number {
  if (spec === undefined) return fallback;
  if (typeof spec === 'number') return Math.min(maxR, Math.max(0, spec));
  return (parseFloat(spec) / 100) * maxR;
}

const ALIGN_TO_ANCHOR = { left: 'start', center: 'middle', right: 'end' } as const;

function categoryKey(val: unknown): string {
  return val instanceof Date ? val.toISOString() : String(val);
}

/** Rounds only the leading outer corners of a bar based on physical orientation and direction. */
function barCornerRadii(
  r: number | undefined,
  horiz: boolean,
  p0: number,
  p1: number,
): CornerRadii | undefined {
  if (r === undefined || r <= 0 || p0 === p1) return undefined;
  if (horiz) return p1 > p0 ? [0, r, r, 0] : [r, 0, 0, r];
  return p1 < p0 ? [r, r, 0, 0] : [0, 0, r, r];
}

/** Stable key identifying a single compiled data mark for transient interaction states. */
export const markStateKey = (seriesId: string, dataIndex: number): string =>
  `${seriesId}:${dataIndex}`;

/** Transient pointer/selection state applied via `series[].states` overrides during compilation. */
export interface CompileInteractionState {
  readonly hovered?: { readonly seriesId: string; readonly dataIndex: number } | null;
  readonly selected?: ReadonlySet<string>;
}

const DEFAULT_DIMMED_OPACITY = 0.45;

export interface ResolvedSeriesStates {
  readonly hover?: SceneStyle;
  readonly selected?: SceneStyle;
  readonly dimmed?: SceneStyle;
  readonly hoverRadius?: number;
  readonly selectedRadius?: number;
  readonly dimmedRadius?: number;
}

export interface SeriesInteractionMeta {
  readonly seriesId: string;
  readonly type: 'bar' | 'line' | 'pie';
  readonly states: ResolvedSeriesStates;
  readonly borderRadius?: number;
  readonly outerBarMasks?: ReadonlyMap<number, readonly [0 | 1, 0 | 1, 0 | 1, 0 | 1]>;
  readonly baseAreaOpacity?: number;
}

export interface CompiledInteractionMeta {
  readonly textColor: string;
  readonly series: ReadonlyMap<string, SeriesInteractionMeta>;
}

export interface CompileSceneConfig {
  readonly width: number;
  readonly height: number;
  readonly measurer: TextMeasurer;
  readonly padding?: number | Padding;
  readonly targetTicks?: number;
  readonly layout?: ChartLayout;
  /** Transient hidden legend item ids (`series.id` or `pieLegendId(...)`). */
  readonly hidden?: ReadonlySet<string>;
  /** Transient hover/selection state for `series[].states` styling. */
  readonly interaction?: CompileInteractionState;
}

export interface CompiledScene {
  readonly scene: Scene;
  readonly layout: ChartLayout;
  readonly theme: ResolvedTheme;
  readonly origins: ReadonlyMap<string, SeriesOrigin>;
  readonly interactionMeta: CompiledInteractionMeta;
}

/**
 * Pure, DOM-free Scene IR compiler: resolves theme tokens, builds scales, computes layout
 * (or uses a precomputed layout), and generates nodes for axes, gridlines, annotations,
 * title/subtitle, legend, and `line` / `area` / `bar` / `pie` marks from each `Composition`.
 */
export function compileScene(
  options: CanonicalOptions,
  data: DataEngineResult,
  config: CompileSceneConfig,
): CompiledScene {
  const theme = resolveTheme(options.theme, options.palette);
  const tickCount = config.targetTicks ?? 5;
  const layout =
    config.layout ??
    layoutChart(options, data, {
      width: config.width,
      height: config.height,
      measurer: config.measurer,
      targetTicks: tickCount,
      ...(config.padding !== undefined && { padding: config.padding }),
    });
  const { plot } = layout;
  const textColor = theme.tokens['text'] ?? '#334155';
  const borderColor = theme.tokens['border'] ?? '#e2e8f0';

  const nodes: SceneNode[] = [];
  const origins = new Map<string, SeriesOrigin>();
  const seriesMeta = new Map<string, SeriesInteractionMeta>();
  // Resolve vertical centering to an explicit alphabetic baseline once per font so Canvas 2D
  // and SVG (plus standalone SVG viewers) place every label at the exact same y coordinate.
  const baselineOffsets = new Map<string, number>();
  const baselineOffset = (size: number, weight?: number | string): number => {
    const key = `${weight ?? 400}:${size}`;
    let offset = baselineOffsets.get(key);
    if (offset === undefined) {
      const metrics = config.measurer.measure('H', {
        family: FONT,
        size,
        ...(weight !== undefined && { weight }),
      });
      offset =
        metrics.ascent !== undefined && metrics.ascent > 0 ? metrics.ascent / 2 : size * 0.35;
      baselineOffsets.set(key, offset);
    }
    return offset;
  };
  const centeredBaselineY = (centerY: number, size: number, weight?: number | string): number =>
    round(centerY + baselineOffset(size, weight));

  // 1. Title & Subtitle
  if (layout.title) {
    nodes.push({
      kind: 'text',
      x: round(layout.title.x),
      y: centeredBaselineY(layout.title.y, 16, 600),
      text: layout.title.text,
      anchor: ALIGN_TO_ANCHOR[layout.title.align],
      baseline: 'alphabetic',
      fontSize: 16,
      fontWeight: 600,
      fontFamily: FONT,
      style: { fill: textColor },
    });
  }
  if (layout.subtitle) {
    nodes.push({
      kind: 'text',
      x: round(layout.subtitle.x),
      y: centeredBaselineY(layout.subtitle.y, 12),
      text: layout.subtitle.text,
      anchor: ALIGN_TO_ANCHOR[layout.subtitle.align],
      baseline: 'alphabetic',
      fontSize: 12,
      fontFamily: FONT,
      style: { fill: theme.mutedText },
    });
  }

  // 2. Build scales for all inferred cartesian axes
  const scales = new Map<string, BuiltAxisScale>();
  const buildAxisScale = (id: string, inferred: InferredAxis): BuiltAxisScale => {
    const axisLayout = layout.axes.get(id);
    const pos = axisLayout?.position ?? (id.startsWith('x') ? 'bottom' : 'left');
    const isHoriz = pos === 'top' || pos === 'bottom';
    const range: readonly [number, number] = isHoriz
      ? [plot.x, plot.x + plot.width]
      : [plot.y + plot.height, plot.y];

    if (inferred.type === 'log') {
      throw new OrdinateError('unsupported', 'Log scale is not yet implemented', {
        path: `axes.${id}.type`,
      });
    }
    const cfg = options.axes[id];
    const resolved = resolveAxisTicks(inferred, cfg, tickCount);
    const format = resolveAxisFormat(resolved, cfg?.format, options.locale);
    if (resolved.kind === 'category') {
      // Reverse vertical category axes so first category appears at the top (standard horizontal bar chart).
      const bandRange: readonly [number, number] = isHoriz
        ? [plot.x, plot.x + plot.width]
        : [plot.y, plot.y + plot.height];
      const scale = createBandScale(resolved.ticks, bandRange, {
        paddingInner: 0.28,
        paddingOuter: 0.14,
      });
      return { kind: 'band', scale, ticks: scale.domain, format };
    }
    if (resolved.kind === 'time') {
      const scale = createTimeScale(resolved.domain, range);
      return { kind: 'time', scale, ticks: resolved.ticks, format };
    }
    const scale = createLinearScale(resolved.domain, range);
    return { kind: 'linear', scale, ticks: resolved.ticks, format };
  };

  for (const [id, inferred] of data.axes) {
    scales.set(id, buildAxisScale(id, inferred));
  }

  // 3. Axes, Gridlines & Tick Labels
  if (plot.width > 0 && plot.height > 0) {
    const gridNodes: SceneNode[] = [];
    const axisNodes: SceneNode[] = [];

    for (const [id, built] of scales) {
      const axisLayout = layout.axes.get(id);
      if (!axisLayout) continue;
      const cfg = options.axes[id];
      const pos = axisLayout.position;
      const isHoriz = pos === 'top' || pos === 'bottom';
      const showGrid = cfg?.grid === undefined ? id === 'y' : cfg.grid !== false;
      const customGridStyle =
        typeof cfg?.grid === 'object' && cfg.grid.style
          ? resolveStyleColors(cfg.grid.style, theme, `axes.${id}.grid.style`)
          : {};
      const gridStyle: SceneStyle = { stroke: borderColor, strokeWidth: 1, ...customGridStyle };

      for (const tick of built.ticks) {
        const coord = mapCoord(built, tick);
        if (coord === undefined) continue;
        const label = formatValue(tick, built.format, options.locale);
        if (isHoriz) {
          if (showGrid) {
            gridNodes.push({
              kind: 'path',
              d: `M ${round(coord)} ${round(plot.y)} L ${round(coord)} ${round(plot.y + plot.height)}`,
              style: gridStyle,
            });
          }
          axisNodes.push({
            kind: 'text',
            x: round(coord),
            y: centeredBaselineY(pos === 'bottom' ? plot.y + plot.height + 12 : plot.y - 12, 11),
            text: label,
            anchor: 'middle',
            baseline: 'alphabetic',
            fontSize: 11,
            fontFamily: FONT,
            style: { fill: theme.mutedText },
          });
        } else {
          if (showGrid) {
            gridNodes.push({
              kind: 'path',
              d: `M ${round(plot.x)} ${round(coord)} L ${round(plot.x + plot.width)} ${round(coord)}`,
              style: gridStyle,
            });
          }
          axisNodes.push({
            kind: 'text',
            x: round(pos === 'left' ? plot.x - 8 : plot.x + plot.width + 8),
            y: centeredBaselineY(coord, 11),
            text: label,
            anchor: pos === 'left' ? 'end' : 'start',
            baseline: 'alphabetic',
            fontSize: 11,
            fontFamily: FONT,
            style: { fill: theme.mutedText },
          });
        }
      }

      // Subtle axis line on bottom/left/right/top plot edge
      const lineD =
        pos === 'bottom'
          ? `M ${round(plot.x)} ${round(plot.y + plot.height)} L ${round(plot.x + plot.width)} ${round(plot.y + plot.height)}`
          : pos === 'top'
            ? `M ${round(plot.x)} ${round(plot.y)} L ${round(plot.x + plot.width)} ${round(plot.y)}`
            : pos === 'left'
              ? `M ${round(plot.x)} ${round(plot.y)} L ${round(plot.x)} ${round(plot.y + plot.height)}`
              : `M ${round(plot.x + plot.width)} ${round(plot.y)} L ${round(plot.x + plot.width)} ${round(plot.y + plot.height)}`;
      axisNodes.push({ kind: 'path', d: lineD, style: { stroke: borderColor, strokeWidth: 1 } });

      if (cfg?.title && axisLayout.titlePos) {
        const rotation = axisLayout.titlePos.rotated
          ? pos === 'left'
            ? -Math.PI / 2
            : Math.PI / 2
          : 0;
        const offset = baselineOffset(12, 500);
        axisNodes.push({
          kind: 'text',
          x: round(axisLayout.titlePos.x - offset * Math.sin(rotation)),
          y: round(axisLayout.titlePos.y + offset * Math.cos(rotation)),
          text: cfg.title,
          anchor: 'middle',
          baseline: 'alphabetic',
          fontSize: 12,
          fontWeight: 500,
          fontFamily: FONT,
          ...(rotation !== 0 && { rotation }),
          style: { fill: theme.mutedText },
        });
      }
    }

    if (gridNodes.length) nodes.push({ kind: 'group', id: 'grid', children: gridNodes });
    if (axisNodes.length) nodes.push({ kind: 'group', id: 'axes', children: axisNodes });

    // 4. Annotations (line)
    for (const ann of options.annotations) {
      const built = scales.get(ann.axis);
      const axisLayout = layout.axes.get(ann.axis);
      if (!built || !axisLayout) continue;
      const coord = mapCoord(built, ann.value);
      if (coord === undefined) continue;
      const isHoriz = axisLayout.position === 'top' || axisLayout.position === 'bottom';
      const d = isHoriz
        ? `M ${round(coord)} ${round(plot.y)} L ${round(coord)} ${round(plot.y + plot.height)}`
        : `M ${round(plot.x)} ${round(coord)} L ${round(plot.x + plot.width)} ${round(coord)}`;
      nodes.push({
        kind: 'path',
        id: `annotation-${ann.id}`,
        d,
        style: { stroke: theme.mutedText, strokeWidth: 1.5, lineDash: [4, 4] },
      });
      if (ann.label) {
        nodes.push({
          kind: 'text',
          x: round(isHoriz ? coord + 4 : plot.x + plot.width - 4),
          y: centeredBaselineY(isHoriz ? plot.y + 10 : coord - 8, 11),
          text: ann.label,
          anchor: isHoriz ? 'start' : 'end',
          baseline: 'alphabetic',
          fontSize: 11,
          fontFamily: FONT,
          style: { fill: theme.mutedText },
        });
      }
    }

    // 5. Series geometry (precompute unstacked bar dodge counts + stack accumulators)
    const hidden = config.hidden;
    const dodgeLists = new Map<string, string[]>();
    const stackTotals = new Map<string, Map<string, number>>();
    const stackOuterPos = new Map<string, Map<string, string>>();
    const stackOuterNeg = new Map<string, Map<string, string>>();
    for (const s of options.series) {
      if (hidden?.has(s.id)) continue;
      if (s.spec.type === 'bar' && !s.spec.stack && s.axis) {
        const key = `${s.spec.orientation ?? 'vertical'}:${s.axis.x}:${s.axis.y}`;
        const list = dodgeLists.get(key) ?? [];
        list.push(s.id);
        dodgeLists.set(key, list);
      }
      if (s.spec.type === 'bar' && s.spec.stack) {
        const table = data.tables.get(s.id);
        if (table) {
          const horiz = s.spec.orientation === 'horizontal';
          const catF = horiz ? s.spec.encode.y : s.spec.encode.x;
          const valF = horiz ? s.spec.encode.x : s.spec.encode.y;
          const posMap = stackOuterPos.get(s.spec.stack) ?? new Map<string, string>();
          const negMap = stackOuterNeg.get(s.spec.stack) ?? new Map<string, string>();
          table.rows.forEach((r, rowIdx) => {
            const v = r[valF];
            if (typeof v !== 'number' || !Number.isFinite(v) || v === 0) return;
            const g = categoryKey(r[catF]);
            if (v > 0) posMap.set(g, `${s.id}:${rowIdx}`);
            else negMap.set(g, `${s.id}:${rowIdx}`);
          });
          stackOuterPos.set(s.spec.stack, posMap);
          stackOuterNeg.set(s.spec.stack, negMap);
        }
      }
      if (s.spec.type !== 'pie' && s.spec.stack && s.spec.stackMode === 'percent') {
        const table = data.tables.get(s.id);
        if (!table) continue;
        const horiz = s.spec.type === 'bar' && s.spec.orientation === 'horizontal';
        const catF = horiz ? s.spec.encode.y : s.spec.encode.x;
        const valF = horiz ? s.spec.encode.x : s.spec.encode.y;
        const totals = stackTotals.get(s.spec.stack) ?? new Map<string, number>();
        for (const r of table.rows) {
          const v = r[valF];
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
            const g = categoryKey(r[catF]);
            totals.set(g, (totals.get(g) ?? 0) + v);
          }
        }
        stackTotals.set(s.spec.stack, totals);
      }
    }
    const stackPosAcc = new Map<string, Map<string, number>>();
    const stackNegAcc = new Map<string, Map<string, number>>();
    const colorMap = new Map<string, string>();
    const paletteColor = (i: number): string =>
      theme.palette[i % theme.palette.length] ?? '#6366f1';
    const encodeColorFor = (row: DataRow, field: string | undefined, fallback: string): string => {
      if (!field) return fallback;
      const key = categoryKey(row[field]);
      let c = colorMap.get(key);
      if (!c) {
        c = paletteColor(colorMap.size);
        colorMap.set(key, c);
      }
      return c;
    };

    const nextStackRange = (
      stackId: string,
      mode: 'normal' | 'percent',
      group: string,
      rawVal: number,
    ): [number, number] | null => {
      if (mode === 'percent') {
        const total = stackTotals.get(stackId)?.get(group) ?? 0;
        if (total <= 0) return null; // zero-total categories remain empty (api-spec.md)
        const map = stackPosAcc.get(stackId) ?? new Map<string, number>();
        const prev = map.get(group) ?? 0;
        const next = prev + (rawVal / total) * 100;
        map.set(group, next);
        stackPosAcc.set(stackId, map);
        return [prev, next];
      }
      const target = rawVal >= 0 ? stackPosAcc : stackNegAcc;
      const map = target.get(stackId) ?? new Map<string, number>();
      const prev = map.get(group) ?? 0;
      const next = prev + rawVal;
      map.set(group, next);
      target.set(stackId, map);
      return [prev, next];
    };

    const seriesColors: string[] = [];
    const colorByLegendId = new Map<string, string>();
    const stateRadius = (style: NormalizedSeries['style'] | undefined): number | undefined =>
      style && 'borderRadius' in style ? style.borderRadius : undefined;
    const resolveStates = (s: NormalizedSeries, idx: number): ResolvedSeriesStates => {
      const hoverRadius = stateRadius(s.states?.hover);
      const selectedRadius = stateRadius(s.states?.selected);
      const dimmedRadius = stateRadius(s.states?.dimmed);
      return {
        ...(s.states?.hover && {
          hover: resolveStyleColors(s.states.hover, theme, `series[${idx}].states.hover`),
        }),
        ...(s.states?.selected && {
          selected: resolveStyleColors(s.states.selected, theme, `series[${idx}].states.selected`),
        }),
        ...(s.states?.dimmed && {
          dimmed: resolveStyleColors(s.states.dimmed, theme, `series[${idx}].states.dimmed`),
        }),
        ...(hoverRadius !== undefined && { hoverRadius }),
        ...(selectedRadius !== undefined && { selectedRadius }),
        ...(dimmedRadius !== undefined && { dimmedRadius }),
      };
    };

    options.series.forEach((s: NormalizedSeries, seriesIdx: number) => {
      const baseColor = s.color
        ? resolveColor(s.color, theme.tokens, `series[${seriesIdx}].color`)
        : paletteColor(seriesIdx);
      seriesColors.push(baseColor);
      colorByLegendId.set(s.id, baseColor);
      const table = data.tables.get(s.id);
      if (!table || table.rows.length === 0) return;
      const states = resolveStates(s, seriesIdx);
      const nodeRef = (i: number): NodeRef =>
        table.keyed
          ? { seriesId: s.id, dataIndex: i, key: table.keys[i]! }
          : { seriesId: s.id, dataIndex: i };

      const seriesNodes: SceneNode[] = [];

      if (s.composition.coordinate.type === 'polar' && s.spec.type === 'pie') {
        const valField = s.spec.encode.value;
        const colorField = s.spec.encode.color;
        let total = 0;
        let visibleSlices = 0;
        const sliceColors: string[] = [];
        table.rows.forEach((r, i) => {
          const sliceId = pieLegendId(s.id, table.keys[i] ?? i);
          const sc = colorField
            ? encodeColorFor(r, colorField, paletteColor(i))
            : s.color
              ? baseColor
              : paletteColor(i);
          sliceColors.push(sc);
          colorByLegendId.set(sliceId, sc);
          if (hidden?.has(sliceId)) return;
          const v = r[valField];
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
            total += v;
            visibleSlices++;
          }
        });
        if (total <= 0) return; // all-zero or all-hidden pie produces an empty state

        const cx = plot.x + plot.width / 2;
        const cy = plot.y + plot.height / 2;
        const maxR = Math.max(0, Math.min(plot.width, plot.height) / 2 - 4);
        const outerR = resolveRadiusPx(s.composition.coordinate.outerRadius, maxR, maxR);
        const innerR = resolveRadiusPx(s.composition.coordinate.innerRadius, maxR, 0);
        if (maxR > 0 && innerR >= outerR) {
          throw new OrdinateError(
            'invalid-option',
            'Resolved pie innerRadius must be less than outerRadius',
            { path: `series[${seriesIdx}].innerRadius` },
          );
        }
        const explicitStyle = resolveStyleColors(s.style, theme, `series[${seriesIdx}].style`);

        let angle = 0;
        table.rows.forEach((row, i) => {
          if (hidden?.has(pieLegendId(s.id, table.keys[i] ?? i))) return;
          const v = row[valField];
          if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return;
          const sweep = (v / total) * TAU;
          seriesNodes.push({
            kind: 'arc',
            cx: round(cx),
            cy: round(cy),
            innerRadius: round(innerR),
            outerRadius: round(outerR),
            startAngle: angle,
            endAngle: angle + sweep,
            style: {
              fill: sliceColors[i] ?? paletteColor(i),
              stroke: theme.background,
              strokeWidth: visibleSlices > 1 ? 2 : 0,
              ...explicitStyle,
            },
            ref: nodeRef(i),
          });
          angle += sweep;
        });
        seriesMeta.set(s.id, { seriesId: s.id, type: 'pie', states });
      } else if (hidden?.has(s.id)) {
        return;
      } else if (s.spec.type === 'bar' && s.axis) {
        const barSpec = s.spec;
        const xBuilt = scales.get(s.axis.x);
        const yBuilt = scales.get(s.axis.y);
        if (!xBuilt || !yBuilt) return;
        const horiz =
          s.composition.coordinate.type === 'cartesian' &&
          s.composition.coordinate.transpose === true;
        const catBuilt = horiz ? yBuilt : xBuilt;
        const valBuilt = horiz ? xBuilt : yBuilt;
        if (valBuilt.kind !== 'linear') return;
        const catField = horiz ? barSpec.encode.y : barSpec.encode.x;
        const valField = horiz ? barSpec.encode.x : barSpec.encode.y;
        const dodgeKey = `${barSpec.orientation ?? 'vertical'}:${s.axis.x}:${s.axis.y}`;
        const dodgePeers = !barSpec.stack ? (dodgeLists.get(dodgeKey) ?? [s.id]) : [s.id];
        const dodgeIdx = dodgePeers.indexOf(s.id);
        const dodgeCount = Math.max(1, dodgePeers.length);

        const rawBand =
          catBuilt.kind === 'band'
            ? catBuilt.scale.bandwidth
            : Math.max(
                4,
                ((horiz ? plot.height : plot.width) / Math.max(1, table.rows.length)) * 0.65,
              );
        const slotGap = dodgeCount > 1 ? 2 : 0;
        const barThickness = Math.max(1, (rawBand - slotGap * (dodgeCount - 1)) / dodgeCount);
        const explicitStyle = resolveStyleColors(s.style, theme, `series[${seriesIdx}].style`);
        const borderRadius =
          s.style && 'borderRadius' in s.style ? s.style.borderRadius : undefined;
        const baseVal = Math.min(Math.max(0, valBuilt.scale.domain[0]), valBuilt.scale.domain[1]);
        origins.set(s.id, { horiz, basePx: round(valBuilt.scale(baseVal)) });

        const outerBarMasks = new Map<number, readonly [0 | 1, 0 | 1, 0 | 1, 0 | 1]>();
        table.rows.forEach((row, i) => {
          const v = row[valField];
          if (typeof v !== 'number' || !Number.isFinite(v)) return;
          const g = categoryKey(row[catField]);
          let startV = baseVal;
          let endV = v;
          if (s.spec.type === 'bar' && s.spec.stack) {
            const range = nextStackRange(s.spec.stack, s.spec.stackMode ?? 'normal', g, v);
            if (!range) return;
            [startV, endV] = range;
          }
          const cStart =
            catBuilt.kind === 'band'
              ? catBuilt.scale(g)
              : (() => {
                  const center = mapCoord(catBuilt, row[catField]);
                  return center === undefined ? undefined : center - rawBand / 2;
                })();
          if (cStart === undefined) return;
          const pos = cStart + dodgeIdx * (barThickness + slotGap);
          const p0 = valBuilt.scale(startV);
          const p1 = valBuilt.scale(endV);
          const fill = encodeColorFor(row, barSpec.encode.color, baseColor);
          const rectX = horiz ? Math.min(p0, p1) : pos;
          const rectY = horiz ? pos : Math.min(p0, p1);
          const rectW = horiz ? Math.abs(p1 - p0) : barThickness;
          const rectH = horiz ? barThickness : Math.abs(p1 - p0);
          const isOuter =
            !barSpec.stack ||
            (v > 0
              ? stackOuterPos.get(barSpec.stack)?.get(g) === `${s.id}:${i}`
              : v < 0
                ? stackOuterNeg.get(barSpec.stack)?.get(g) === `${s.id}:${i}`
                : false);
          if (isOuter && p0 !== p1) {
            outerBarMasks.set(
              i,
              horiz
                ? p1 > p0
                  ? [0, 1, 1, 0]
                  : [1, 0, 0, 1]
                : p1 < p0
                  ? [1, 1, 0, 0]
                  : [0, 0, 1, 1],
            );
          }
          const radius = isOuter ? barCornerRadii(borderRadius, horiz, p0, p1) : undefined;

          seriesNodes.push({
            kind: 'rect',
            x: round(rectX),
            y: round(rectY),
            width: round(rectW),
            height: round(rectH),
            ...(radius !== undefined && { radius }),
            style: { fill, ...explicitStyle },
            ref: nodeRef(i),
          });
        });
        seriesMeta.set(s.id, {
          seriesId: s.id,
          type: 'bar',
          states,
          ...(borderRadius !== undefined && { borderRadius }),
          ...(outerBarMasks.size > 0 && { outerBarMasks }),
        });
      } else if (s.spec.type === 'line' && s.axis) {
        const lineSpec = s.spec;
        const xBuilt = scales.get(s.axis.x);
        const yBuilt = scales.get(s.axis.y);
        if (!xBuilt || !yBuilt) return;
        const lineMark = s.composition.marks.find((m) => m.type === 'line');
        const curve: Curve =
          lineMark && 'curve' in lineMark && lineMark.curve ? lineMark.curve : 'linear';
        const areaMark = s.composition.marks.find((m) => m.type === 'area');

        const baseYVal =
          yBuilt.kind === 'linear'
            ? Math.min(Math.max(0, yBuilt.scale.domain[0]), yBuilt.scale.domain[1])
            : 0;
        const baseYPx = yBuilt.kind === 'linear' ? yBuilt.scale(baseYVal) : plot.y + plot.height;
        origins.set(s.id, { horiz: false, basePx: round(baseYPx) });

        // Split into contiguous non-null segments for gap handling.
        type SegPoint = { x: number; y: number; y0: number; dataIndex: number };
        const segments: SegPoint[][] = [];
        let current: SegPoint[] = [];

        table.rows.forEach((row, i) => {
          const rawX = row[lineSpec.encode.x];
          const rawY = row[lineSpec.encode.y];
          const px = mapCoord(xBuilt, rawX);
          if (px === undefined || typeof rawY !== 'number' || !Number.isFinite(rawY)) {
            if (current.length > 0) {
              segments.push(current);
              current = [];
            }
            return;
          }
          let y0Px = baseYPx;
          let y1Val = rawY;
          if (lineSpec.stack && yBuilt.kind === 'linear') {
            const range = nextStackRange(
              lineSpec.stack,
              lineSpec.stackMode ?? 'normal',
              categoryKey(rawX),
              rawY,
            );
            if (!range) {
              if (current.length > 0) {
                segments.push(current);
                current = [];
              }
              return;
            }
            y0Px = yBuilt.scale(range[0]);
            y1Val = range[1];
          }
          const py = mapCoord(yBuilt, y1Val);
          if (py === undefined) return;
          current.push({ x: px, y: py, y0: y0Px, dataIndex: i });
        });
        if (current.length > 0) segments.push(current);

        const explicitLineStyle = resolveStyleColors(s.style, theme, `series[${seriesIdx}].style`);
        const strokeColor = explicitLineStyle.stroke ?? baseColor;
        const explicitAreaStyle = s.area?.style
          ? resolveStyleColors(s.area.style, theme, `series[${seriesIdx}].area.style`)
          : {};
        const baseLineStyle: SceneStyle = {
          stroke: strokeColor,
          strokeWidth: 2,
          ...explicitLineStyle,
        };
        const baseAreaStyle: SceneStyle = {
          fill: strokeColor,
          opacity: 0.15,
          ...explicitAreaStyle,
        };

        segments.forEach((seg, segIdx) => {
          const topPts: AnyPoint[] = seg.map((pt) => [pt.x, pt.y]);
          const topD = buildCurvePath(topPts, curve);
          if (areaMark && seg.length > 1) {
            const bottomPts: AnyPoint[] = [...seg].reverse().map((pt) => [pt.x, pt.y0]);
            const revCurve: Curve =
              curve === 'stepBefore' ? 'stepAfter' : curve === 'stepAfter' ? 'stepBefore' : curve;
            const bottomD = buildCurvePath(bottomPts, revCurve).replace(/^M/, 'L');
            seriesNodes.push({
              kind: 'path',
              id: `area-${segIdx}`,
              d: `${topD} ${bottomD} Z`,
              style: baseAreaStyle,
            });
          }
          if (seg.length > 1) {
            seriesNodes.push({
              kind: 'path',
              id: `line-${segIdx}`,
              d: topD,
              style: baseLineStyle,
            });
          }
          const ptBaseR = seg.length === 1 ? 4 : 3.5;
          const ptBaseStyle: SceneStyle = {
            fill: strokeColor,
            stroke: theme.background,
            strokeWidth: 1.5,
          };
          for (const pt of seg) {
            seriesNodes.push({
              kind: 'circle',
              cx: round(pt.x),
              cy: round(pt.y),
              r: ptBaseR,
              style: ptBaseStyle,
              ref: nodeRef(pt.dataIndex),
            });
          }
        });
        seriesMeta.set(s.id, {
          seriesId: s.id,
          type: 'line',
          states,
          baseAreaOpacity: baseAreaStyle.opacity ?? 0.15,
        });
      }

      if (seriesNodes.length > 0) {
        nodes.push({ kind: 'group', id: `series-${s.id}`, children: seriesNodes });
      }
    });

    // 6. Legend
    if (layout.legend) {
      const legendNodes: SceneNode[] = [];
      const isPie = options.series.some((s) => s.spec.type === 'pie');
      const labelToColor = new Map<string, string>();
      options.series.forEach((s, idx) => {
        const label = s.name ?? s.id;
        labelToColor.set(label, seriesColors[idx] ?? paletteColor(idx));
      });
      layout.legend.items.forEach((item, i) => {
        const itemId = item.id ?? item.label;
        const isHidden = hidden?.has(itemId) === true;
        const swatchColor =
          colorByLegendId.get(itemId) ??
          (isPie
            ? paletteColor(i)
            : (labelToColor.get(item.label) ?? seriesColors[i] ?? paletteColor(i)));
        const cy = item.y + item.height / 2;
        const itemNodes: SceneNode[] = [
          {
            kind: 'rect',
            x: round(item.x),
            y: round(item.y + (item.height - 10) / 2),
            width: 10,
            height: 10,
            radius: 3,
            style: { fill: swatchColor },
          },
          {
            kind: 'text',
            x: round(item.x + 16),
            y: centeredBaselineY(cy, 12),
            text: item.label,
            anchor: 'start',
            baseline: 'alphabetic',
            fontSize: 12,
            fontFamily: FONT,
            style: { fill: textColor },
          },
        ];
        if (isHidden) {
          itemNodes.push({
            kind: 'path',
            d: `M ${round(item.x + 16)} ${round(cy)} L ${round(item.x + item.width)} ${round(cy)}`,
            style: { stroke: textColor, strokeWidth: 1 },
          });
        }
        legendNodes.push({
          kind: 'group',
          ...(isHidden && { style: { opacity: 0.4 } }),
          children: itemNodes,
        });
      });
      nodes.push({ kind: 'group', id: 'legend', children: legendNodes });
    }
  }

  const baseScene: Scene = {
    width: config.width,
    height: config.height,
    background: theme.background,
    root: { kind: 'group', children: nodes },
  };
  const interactionMeta: CompiledInteractionMeta = { textColor, series: seriesMeta };
  const scene = applyInteractionStates(baseScene, interactionMeta, config.interaction);
  return { scene, layout, theme, origins, interactionMeta };
}

function applyMarkStateStyle(
  base: SceneStyle,
  states: ResolvedSeriesStates,
  textColor: string,
  hasSelection: boolean,
  isHovered: boolean,
  isSelected: boolean,
  lineStroke = false,
): SceneStyle {
  if (!isHovered && !isSelected) {
    if (states.dimmed) return { ...base, ...states.dimmed };
    if (hasSelection) {
      return { ...base, opacity: round((base.opacity ?? 1) * DEFAULT_DIMMED_OPACITY) };
    }
    return base;
  }
  let out = base;
  if (isSelected) {
    out = states.selected
      ? { ...out, ...states.selected }
      : lineStroke
        ? { ...out, strokeWidth: Math.max(3, (out.strokeWidth ?? 2) + 1) }
        : { ...out, stroke: textColor, strokeWidth: Math.max(2, (out.strokeWidth ?? 0) + 1) };
  }
  if (isHovered && states.hover) {
    out = { ...out, ...states.hover };
  }
  return out;
}

/**
 * Pure, DOM-free interaction pass over a cached neutral base `Scene`.
 * Retains exact object identity (`===`) for all unaffected groups and nodes so hover and selection
 * commits bypass scale resolution, text measurement, and series geometry compilation.
 */
export function applyInteractionStates(
  baseScene: Scene,
  meta: CompiledInteractionMeta,
  interaction: CompileInteractionState | undefined,
): Scene {
  const hoveredRef = interaction?.hovered ?? null;
  const selectedSet = interaction?.selected;
  const hasSelection = (selectedSet?.size ?? 0) > 0;
  if (hoveredRef === null && !hasSelection) return baseScene;

  let rootChanged = false;
  const nextRootChildren = baseScene.root.children.map((topNode) => {
    if (topNode.kind !== 'group' || !topNode.id?.startsWith('series-')) return topNode;
    const seriesId = topNode.id.slice(7);
    const sMeta = meta.series.get(seriesId);
    if (!sMeta) return topNode;

    const { states } = sMeta;
    const seriesHovered = hoveredRef?.seriesId === seriesId;
    let seriesSelected = false;
    if (selectedSet) {
      const prefix = `${seriesId}:`;
      for (const k of selectedSet) {
        if (k.startsWith(prefix)) {
          seriesSelected = true;
          break;
        }
      }
    }

    // Fast skip for series completely unaffected by current hover + selection state.
    if (!hasSelection && !seriesHovered && !states.dimmed) return topNode;

    let groupChanged = false;
    const nextChildren = topNode.children.map((child): SceneNode => {
      if (sMeta.type === 'line') {
        if (child.kind === 'path' && child.id?.startsWith('area-')) {
          if (seriesHovered || seriesSelected) return child;
          const baseOp = sMeta.baseAreaOpacity ?? child.style?.opacity ?? 0.15;
          const nextOp =
            states.dimmed?.opacity !== undefined
              ? round(baseOp * states.dimmed.opacity)
              : hasSelection
                ? round(baseOp * DEFAULT_DIMMED_OPACITY)
                : undefined;
          if (nextOp === undefined || nextOp === child.style?.opacity) return child;
          groupChanged = true;
          return { ...child, style: { ...child.style, opacity: nextOp } };
        }
        if (child.kind === 'path' && child.id?.startsWith('line-')) {
          const baseStyle = child.style ?? {};
          const nextStyle = applyMarkStateStyle(
            baseStyle,
            states,
            meta.textColor,
            hasSelection,
            seriesHovered,
            seriesSelected,
            true,
          );
          if (nextStyle === baseStyle) return child;
          groupChanged = true;
          return { ...child, style: nextStyle };
        }
        if (child.kind === 'circle' && child.ref) {
          const isHovered = seriesHovered && hoveredRef!.dataIndex === child.ref.dataIndex;
          const isSelected = selectedSet?.has(markStateKey(seriesId, child.ref.dataIndex)) === true;
          const nextR = isSelected
            ? child.r + 1.5
            : isHovered && states.hover
              ? child.r + 1
              : child.r;
          let ptStyle = child.style ?? {};
          if (!isHovered && !isSelected) {
            if (states.dimmed) {
              ptStyle = {
                ...ptStyle,
                ...(states.dimmed.stroke !== undefined && { fill: states.dimmed.stroke }),
                ...(states.dimmed.opacity !== undefined && { opacity: states.dimmed.opacity }),
              };
            } else if (hasSelection) {
              ptStyle = { ...ptStyle, opacity: DEFAULT_DIMMED_OPACITY };
            }
          } else {
            if (isSelected) {
              ptStyle = states.selected
                ? {
                    ...ptStyle,
                    ...(states.selected.stroke !== undefined && { fill: states.selected.stroke }),
                    ...(states.selected.strokeWidth !== undefined && {
                      strokeWidth: states.selected.strokeWidth,
                    }),
                    ...(states.selected.opacity !== undefined && {
                      opacity: states.selected.opacity,
                    }),
                  }
                : { ...ptStyle, stroke: meta.textColor, strokeWidth: 2 };
            }
            if (isHovered && states.hover) {
              ptStyle = {
                ...ptStyle,
                ...(states.hover.stroke !== undefined && { fill: states.hover.stroke }),
                ...(states.hover.strokeWidth !== undefined && {
                  strokeWidth: states.hover.strokeWidth,
                }),
                ...(states.hover.opacity !== undefined && { opacity: states.hover.opacity }),
              };
            }
          }
          if (nextR === child.r && ptStyle === child.style) return child;
          groupChanged = true;
          return { ...child, r: nextR, style: ptStyle };
        }
        return child;
      }

      // Bar rects and Pie arcs
      if (!child.ref || (child.kind !== 'rect' && child.kind !== 'arc')) return child;
      const isHovered = seriesHovered && hoveredRef!.dataIndex === child.ref.dataIndex;
      const isSelected = selectedSet?.has(markStateKey(seriesId, child.ref.dataIndex)) === true;
      const baseStyle = child.style ?? {};
      const nextStyle = applyMarkStateStyle(
        baseStyle,
        states,
        meta.textColor,
        hasSelection,
        isHovered,
        isSelected,
      );

      if (child.kind === 'rect') {
        const mask = sMeta.outerBarMasks?.get(child.ref.dataIndex);
        const activeRadius =
          !isHovered && !isSelected
            ? (states.dimmedRadius ?? sMeta.borderRadius)
            : isHovered && states.hoverRadius !== undefined
              ? states.hoverRadius
              : isSelected && states.selectedRadius !== undefined
                ? states.selectedRadius
                : sMeta.borderRadius;
        const radiusChanged = mask !== undefined && activeRadius !== sMeta.borderRadius;
        if (nextStyle === baseStyle && !radiusChanged) return child;
        const nextRadius: CornerRadii | undefined =
          radiusChanged && activeRadius !== undefined && activeRadius > 0
            ? [
                mask[0] * activeRadius,
                mask[1] * activeRadius,
                mask[2] * activeRadius,
                mask[3] * activeRadius,
              ]
            : radiusChanged
              ? undefined
              : child.radius;
        groupChanged = true;
        if (nextRadius === undefined) {
          const rest = { ...child, style: nextStyle };
          delete (rest as { radius?: CornerRadii }).radius;
          return rest;
        }
        return { ...child, radius: nextRadius, style: nextStyle };
      }

      if (nextStyle === baseStyle) return child;
      groupChanged = true;
      return { ...child, style: nextStyle };
    });

    if (!groupChanged) return topNode;
    rootChanged = true;
    return { ...(topNode as GroupNode), children: nextChildren };
  });

  if (!rootChanged) return baseScene;
  return { ...baseScene, root: { ...baseScene.root, children: nextRootChildren } };
}
