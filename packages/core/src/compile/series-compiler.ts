import type { TextMeasurer } from '../text/measurer.js';
import type { SeriesOrigin } from '../animate/reconciler.js';
import type { Format, GraphicStyle, Key } from '../api/ordinate-api.js';
import type { ChartAdjustments } from '../data/adjustments.js';
import { categoryKey } from '../data/category.js';
import type { DataRow, SeriesTable } from '../data/types.js';
import type { Rect } from '../layout/types.js';
import type { NormalizedSeries } from '../normalize/types.js';
import type { BandScale } from '../scales/band.js';
import type { LinearScale } from '../scales/linear.js';
import type { TimeScale } from '../scales/time.js';
import type { NodeRef, SceneNode, SceneStyle } from '../scene/types.js';
import { resolveColor, type ResolvedTheme } from '../theme/theme.js';

export const TAU = Math.PI * 2;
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
    ReadonlyMap<number, { readonly x: number; readonly y: number }>,
    'size' | 'get' | 'has'
  >;
}

export interface CompiledInteractionMeta {
  readonly textColor: string;
  readonly series: ReadonlyMap<string, SeriesInteractionMeta>;
}

export interface SeriesCompilerContext {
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
  readonly nodeRef: (dataIndex: number) => NodeRef;
  readonly encodeColor: (row: DataRow, field: string | undefined, fallback: string) => string;
  readonly paletteColor: (index: number) => string;
  readonly adjustments: ChartAdjustments;
  readonly fullResolution?: boolean;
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
  readonly keys?: readonly Key[];
}

export interface AnchorColumns {
  readonly count: number;
  readonly allCircle: boolean;
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly values: Float64Array;
  readonly dataIndices: Int32Array;
  readonly seriesIndices: Uint32Array;
  readonly kinds: Uint8Array;
  readonly seriesIds: readonly string[];
  readonly seriesColors: readonly string[];
  readonly colors?: readonly (string | undefined)[];
  readonly keys?: readonly (Key | undefined)[];
  readonly pieTotals?: Float64Array;
}

export interface SeriesCompilerResult {
  readonly nodes: readonly SceneNode[];
  readonly anchors: readonly DatumAnchor[];
  readonly anchorCols?: SeriesAnchorColumns;
  readonly origin?: SeriesOrigin;
  readonly meta?: SeriesInteractionMeta;
  readonly legendColors?: ReadonlyArray<readonly [string, string]>;
}

/** Strategy interface registered under `'series'` in `Registry` for modular chart compilation. */
export interface SeriesCompiler {
  readonly type: string;
  compile(ctx: SeriesCompilerContext): SeriesCompilerResult;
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
  return typeof raw === 'number' && Number.isFinite(raw) ? built.scale(raw) : undefined;
}

export function profileStyles({
  series: s,
  seriesIndex: idx,
  baseColor,
  theme,
}: SeriesCompilerContext) {
  const explicitLineStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);
  const strokeColor = explicitLineStyle.stroke ?? baseColor;
  const explicitAreaStyle = s.area?.style
    ? resolveStyleColors(s.area.style, theme, `series[${idx}].area.style`)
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

  return { strokeColor, baseLineStyle, baseAreaStyle };
}
