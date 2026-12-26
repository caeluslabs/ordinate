import { isFiniteNum } from '../normalize/validate.js';
import type { TextMeasurer } from '../text/measurer.js';
import type { SeriesOrigin } from '../animate/reconciler.js';
import type {
  AxisOptions,
  Category,
  Color,
  Format,
  GraphicStyle,
  Key,
  ThemeOptions,
} from '../api/ordinate-api.js';
import type { ChartAdjustments } from '../data/adjustments.js';
import { categoryKey } from '../data/category.js';
import type { DataRow, SeriesTable } from '../data/types.js';
import type { Rect } from '../layout/types.js';
import type { Composition } from '../model/composition.js';
import type { SeriesSpec } from '../model/from-series.js';
import type {
  AnyRow,
  CanonicalOptions,
  NormalizedDataSource,
  NormalizedLegend,
  NormalizedSeries,
  NormalizedTooltip,
} from '../normalize/types.js';
import type { BandScale } from '../scales/band.js';
import type { LinearScale } from '../scales/linear.js';
import type { LogScale } from '../scales/log.js';
import type { TimeScale } from '../scales/time.js';
import type { GroupNode, NodeRef, SceneNode, SceneStyle } from '../scene/types.js';
import { resolveColor, type ResolvedTheme } from '../theme/theme.js';

export const round = (n: number): number => Math.round(n * 100) / 100;

export type BarCornerMask = readonly [0 | 1, 0 | 1, 0 | 1, 0 | 1];

export function barRadii(mask: BarCornerMask | undefined, radius: number | undefined) {
  if (!mask || radius === undefined || radius <= 0) return undefined;
  return [mask[0] * radius, mask[1] * radius, mask[2] * radius, mask[3] * radius] as const;
}

export type BuiltAxisScale =
  | {
      readonly kind: 'band';
      readonly scale: BandScale;
      readonly ticks: readonly string[];
      readonly format: Format | undefined;
    }
  | {
      readonly kind: 'linear';
      readonly scale: LinearScale;
      readonly ticks: readonly number[];
      readonly format: Format | undefined;
    }
  | {
      readonly kind: 'log';
      readonly scale: LogScale;
      readonly ticks: readonly number[];
      readonly format: Format | undefined;
    }
  | {
      readonly kind: 'time';
      readonly scale: TimeScale;
      readonly ticks: readonly Date[];
      readonly format: Format | undefined;
    };

export interface ResolvedSeriesStates {
  readonly hover?: SceneStyle;
  readonly selected?: SceneStyle;
  readonly dimmed?: SceneStyle;
  readonly hoverRadius?: number;
  readonly selectedRadius?: number;
  readonly dimmedRadius?: number;
}

export interface LinkHitTarget {
  readonly seriesId: string;
  readonly linkIndex: number;
  readonly sourceIndex: number;
  readonly targetIndex: number;
  readonly sourceLabel: string;
  readonly targetLabel: string;
  readonly value: number;
  readonly color: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly height: number;
}

export interface SeriesInteractionMeta {
  readonly seriesId: string;
  readonly type: string;
  readonly states: ResolvedSeriesStates;
  readonly borderRadius?: number;
  readonly outerBarMasks?: ReadonlyMap<number, BarCornerMask>;
  readonly baseAreaOpacity?: number;
  readonly baseLineStroke?: string;
  readonly backgroundColor?: string;
  readonly markerlessAnchors?: Pick<
    ReadonlyMap<number, { readonly x: number; readonly y: number; readonly color?: string }>,
    'size' | 'get' | 'has'
  >;
  readonly applyInteraction?: (
    group: GroupNode,
    textColor: string,
    interaction: {
      readonly hovered: number | null;
      readonly hoveredLink: number | null;
      readonly active: ReadonlySet<number>;
    },
  ) => GroupNode;
}

export interface CompiledInteractionMeta {
  readonly textColor: string;
  readonly series: ReadonlyMap<string, SeriesInteractionMeta>;
}

export interface DrillTarget {
  readonly seriesId: string;
  readonly path: readonly string[];
  readonly bounds: Rect;
  readonly circle?: { readonly cx: number; readonly cy: number; readonly r: number };
}

export interface SeriesCompilerContext {
  readonly previous?: SeriesCompilerResult | undefined;
  readonly drillPath?: readonly string[];
  readonly nodeOffsets?: ReadonlyMap<number, readonly [number, number]>;
  readonly series: NormalizedSeries;
  readonly seriesIndex: number;
  readonly table: SeriesTable;
  readonly baseColor: string;
  readonly states: ResolvedSeriesStates;
  readonly theme: ResolvedTheme;
  readonly plot: Rect;
  readonly measurer: TextMeasurer;
  readonly scales: ReadonlyMap<string, BuiltAxisScale>;
  readonly hidden?: ReadonlySet<string>;
  readonly showLegend?: boolean;
  readonly nodeRef: (dataIndex: number) => NodeRef;
  readonly encodeColor: (row: DataRow, field: string | undefined, fallback: string) => string;
  readonly paletteColor: (index: number) => string;
  readonly adjustments: ChartAdjustments;
  readonly fullResolution?: boolean;
  readonly cullToPlot?: boolean;
  readonly stackContext: {
    readonly series: readonly NormalizedSeries[];
    readonly tables: ReadonlyMap<string, SeriesTable>;
    readonly samples: Map<string, ReadonlySet<number> | undefined>;
  };
}

export interface DatumAnchor {
  readonly seriesId: string;
  readonly dataIndex: number;
  readonly key: Key;
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly kind: 'rect' | 'circle' | 'arc';
  readonly value: number | null;
  readonly pieTotal?: number;
}

export interface SeriesAnchorColumns {
  readonly seriesId: string;
  readonly color: string;
  readonly kindCode: 0 | 1 | 2;
  readonly count: number;
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly values: Float64Array;
  readonly dataIndices: Int32Array;
  /** Single uninterrupted series in source order. */
  readonly identity?: boolean;
  /** Computed during coordinate rounding against the current plot. */
  readonly overflows?: boolean;
  /** Projected x coordinates are monotone across the entire series. */
  readonly ordered?: boolean;
  readonly keys?: readonly Key[];
  readonly keyOffset?: number;
  readonly colors?: readonly string[];
}

export interface AnchorColumns {
  readonly count: number;
  readonly allCircle: boolean;
  readonly kindCode?: 0 | 1 | 2;
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly values: Float64Array;
  readonly dataIndices: Int32Array;
  /** Single uninterrupted series in source order. */
  readonly identity?: boolean;
  /** Projected x coordinates are monotone across the entire series. */
  readonly ordered?: boolean;
  readonly seriesIndices?: Uint32Array;
  readonly kinds?: Uint8Array;
  readonly seriesIds: readonly string[];
  readonly seriesColors: readonly string[];
  readonly colors?: readonly (string | undefined)[];
  readonly keys?: readonly (Key | undefined)[];
  readonly keyOffset?: number;
  readonly pieTotals?: Float64Array;
}

export type AnchorChunk = SeriesAnchorColumns | readonly DatumAnchor[];

export interface SeriesCompilerResult {
  readonly nodes: readonly SceneNode[];
  readonly anchors: AnchorChunk;
  readonly origin?: SeriesOrigin;
  readonly meta?: SeriesInteractionMeta;
  readonly legendColors?: ReadonlyArray<readonly [string, string]>;
  readonly drillTargets?: readonly DrillTarget[];
  readonly linkTargets?: readonly LinkHitTarget[];
}

export interface ChartNormalizeContext {
  readonly input: AnyRow;
  readonly labels?: readonly Category[] | undefined;
  readonly sharedData?: readonly AnyRow[] | undefined;
  readonly legend: NormalizedLegend;
  readonly tooltip: NormalizedTooltip;
  readonly types?: readonly string[];
}

export interface SeriesNormalizeContext {
  readonly raw: AnyRow;
  readonly path: string;
  readonly index: number;
  readonly id: string;
  readonly explicitId: boolean;
  readonly axes: Record<string, AxisOptions>;
  readonly axis?: { readonly x: string; readonly y: string } | undefined;
  readonly stack?: string | undefined;
  readonly chartState: unknown;
}

export interface SeriesParseResult {
  readonly specFields?: AnyRow;
  readonly name?: string | undefined;
  readonly area?: { readonly enabled: boolean; readonly style?: GraphicStyle } | undefined;
  readonly decimation?: 'auto' | 'off' | undefined;
  readonly numericMax?: number | undefined;
  readonly numericEncode?: Record<string, string>;
  readonly onNumeric?: (value: number) => void;
}

export interface PendingSeries {
  readonly base: Omit<NormalizedSeries, 'spec' | 'composition' | 'heatmap' | 'radar' | 'size'>;
  readonly spec: SeriesSpec;
  readonly path: string;
  readonly normalizer: SeriesNormalizer;
}

export interface SeriesTraits {
  readonly dodge?: boolean;
  readonly includeZero?: boolean;
  readonly linearValue?: boolean;
  readonly clipBounded?: boolean;
  readonly acceptsLabels?: boolean;
  readonly namedNumeric?: boolean;
  readonly hideChartLegend?: boolean;
  readonly valueHeader?: string;
  readonly readValue?: (spec: SeriesSpec, table: SeriesTable) => (i: number) => number | null;
  readonly formatCell?: (
    spec: SeriesSpec,
    table: SeriesTable,
    index: number,
    fmt: Format | undefined,
    format: (value: unknown, fmt: Format | undefined) => string,
  ) => string;
}

export interface SeriesNormalizer {
  readonly extraKeys: readonly string[];
  readonly traits?: SeriesTraits;
  readonly cartesian?: boolean;
  readonly stackable?: boolean;
  readonly exclusiveMessage?: string;
  readonly encodeKeys?: readonly string[];
  readonly reqChannels?: readonly [string, string];
  readonly allowPoints?: boolean;
  readonly scatterPoints?: boolean;
  readonly numericMin?: number;
  readonly allowNullNumeric?: boolean;
  readonly numericEncode?: Record<string, string>;
  readonly checkStyle?: (value: unknown, path: string) => unknown;
  readonly checkStateStyle?: (value: unknown, path: string) => unknown;
  readonly checkEncode?: (encode: Record<string, string>, encodePath: string) => void;
  readonly validateRow?: (
    row: AnyRow,
    encode: Record<string, string>,
    prefix: string,
    chartState: unknown,
  ) => void;
  readonly parseItems?: (localData: readonly unknown[], dataPath: string) => NormalizedDataSource;
  readonly parseSource?: (ctx: {
    readonly raw: AnyRow;
    readonly path: string;
    readonly sharedData?: readonly AnyRow[] | undefined;
    readonly sharedKey?: string | undefined;
    readonly readArray: () => readonly unknown[];
    readonly readRecords: (
      allowed: readonly string[],
      inheritKey?: boolean,
    ) => {
      rows: readonly AnyRow[];
      encoding: AnyRow;
      dataKey: string | undefined;
      field: (channel: string) => string;
      sourcePath: string;
    };
    readonly recordKey: (value: unknown, path: string, rows?: readonly AnyRow[]) => string;
    readonly keysFor: (rows: readonly AnyRow[]) => readonly string[];
    readonly parsed: SeriesParseResult;
    readonly axes: Record<string, AxisOptions>;
    readonly axis?: { readonly x: string; readonly y: string } | undefined;
    readonly labels?: readonly Category[] | undefined;
  }) => {
    readonly source: NormalizedDataSource;
    readonly encode: Record<string, string>;
    readonly specFields?: AnyRow;
  };
  readonly extraDomainFields?: (spec: SeriesSpec, isValue: boolean) => readonly string[];
  normalizeAppearance?(
    theme: string | ThemeOptions,
    palette: readonly Color[] | undefined,
  ): { readonly theme: string | ThemeOptions; readonly palette?: readonly Color[] | undefined };
  initChart?(ctx: ChartNormalizeContext): unknown;
  parseSeries?(ctx: SeriesNormalizeContext): SeriesParseResult;
  finalizeSeries?(pending: PendingSeries, chartState: unknown): Partial<NormalizedSeries> | void;
  compose(spec: SeriesSpec): Composition<AnyRow>;
}

/** Strategy interface registered under `'series'` in `Registry` for modular chart compilation. */
export interface SeriesCompiler {
  readonly type: string;
  readonly normalizer?: SeriesNormalizer;
  compile(ctx: SeriesCompilerContext): SeriesCompilerResult;
  hitLink?(targets: readonly LinkHitTarget[], x: number, y: number): LinkHitTarget | null;
  resolveDrill?(rows: readonly unknown[], path: readonly string[]): number;
  nextDrill?(
    rows: readonly unknown[],
    currentIndex: number,
    clickedIndex: number,
  ): readonly string[] | null;
}

export function resolveStyleColors(
  style: GraphicStyle | undefined,
  theme: ResolvedTheme,
  path: string,
): SceneStyle {
  if (!style) return {};
  const result: { -readonly [K in keyof SceneStyle]: SceneStyle[K] } = {};
  for (const key of ['fill', 'stroke'] as const) {
    const value = style[key];
    if (value !== undefined) result[key] = resolveColor(value, theme.tokens, `${path}.${key}`);
  }
  if (style.strokeWidth !== undefined) result.strokeWidth = style.strokeWidth;
  if (style.opacity !== undefined) result.opacity = style.opacity;
  if (style.lineDash !== undefined) result.lineDash = style.lineDash;
  return result;
}

export function mapCoord(built: BuiltAxisScale, raw: unknown): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (built.kind === 'band') {
    return built.scale.center(categoryKey(raw));
  }
  if (built.kind === 'time') {
    const ms =
      raw instanceof Date ? raw.getTime() : typeof raw === 'number' ? raw : Date.parse(String(raw));
    return Number.isFinite(ms) ? built.scale(ms) : undefined;
  }
  if (!isFiniteNum(raw) || (built.kind === 'log' && raw <= 0)) return undefined;
  return built.scale(raw);
}

// Validation and scene construction resolve exactly the same state and grid tokens.
export function gridStyleFor(axis: AxisOptions | undefined, id: string, theme: ResolvedTheme) {
  const grid = axis?.grid;
  if (typeof grid === 'object' && grid.style)
    return resolveStyleColors(grid.style, theme, `axes.${id}.grid.style`);
}

const STYLE_COLOR_KEYS = [
  'risingColor',
  'fallingColor',
  'positiveColor',
  'negativeColor',
  'totalColor',
  'medianColor',
  'trackColor',
  'targetColor',
  'progressColor',
  'dependencyColor',
  'startColor',
  'endColor',
  'lineColor',
  'axisColor',
  'linkColor',
  'emptyColor',
] as const;

/** Eagerly resolves all option color tokens so constructor/update/replace/SSR fail synchronously & atomically. */
export function validateCanonicalTokens(options: CanonicalOptions, theme: ResolvedTheme): void {
  for (const [id, cfg] of Object.entries(options.axes)) {
    gridStyleFor(cfg, id, theme);
  }
  options.series.forEach((s, i) => {
    const p = `series[${i}]`;
    if (s.color !== undefined) resolveColor(s.color, theme.tokens, `${p}.color`);
    if (s.style) {
      resolveStyleColors(s.style, theme, `${p}.style`);
      const rec = s.style as Record<string, unknown>;
      for (const k of STYLE_COLOR_KEYS) {
        if (typeof rec[k] === 'string') resolveColor(rec[k], theme.tokens, `${p}.style.${k}`);
      }
      if (Array.isArray(rec['rangeColors'])) {
        rec['rangeColors'].forEach((c, ci) => {
          if (typeof c === 'string') resolveColor(c, theme.tokens, `${p}.style.rangeColors[${ci}]`);
        });
      }
      if (Array.isArray(rec['colorRange'])) {
        rec['colorRange'].forEach((c, ci) => {
          if (typeof c === 'string') resolveColor(c, theme.tokens, `${p}.style.colorRange[${ci}]`);
        });
      }
      if (rec['connector'] && typeof rec['connector'] === 'object') {
        resolveStyleColors(rec['connector'] as GraphicStyle, theme, `${p}.style.connector`);
      }
    }
    if (s.area?.style) resolveStyleColors(s.area.style, theme, `${p}.area.style`);
    if (s.dataLabels?.style?.color !== undefined) {
      resolveColor(s.dataLabels.style.color, theme.tokens, `${p}.dataLabels.style.color`);
    }
    if (s.dataLabels?.style?.background !== undefined) {
      resolveColor(s.dataLabels.style.background, theme.tokens, `${p}.dataLabels.style.background`);
    }
    if (s.states) resolveStates(s, i, theme);
  });
}

export function resolveStates(
  s: NormalizedSeries,
  idx: number,
  theme: ResolvedTheme,
): ResolvedSeriesStates {
  const out: { -readonly [K in keyof ResolvedSeriesStates]: ResolvedSeriesStates[K] } = {};
  for (const key of ['hover', 'selected', 'dimmed'] as const) {
    const style = s.states?.[key];
    if (!style) continue;
    out[key] = resolveStyleColors(style, theme, `series[${idx}].states.${key}`);
    if ('borderRadius' in style && style.borderRadius !== undefined) {
      out[`${key}Radius`] = style.borderRadius;
    }
  }
  return out;
}
