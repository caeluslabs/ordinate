import type { SeriesOrigin } from '../animate/reconciler.js';
import type { Format, GraphicStyle, Key } from '../api/ordinate-api.js';
import type { ChartAdjustments } from '../data/adjustments.js';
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
  readonly outerBarMasks?: ReadonlyMap<number, readonly [0 | 1, 0 | 1, 0 | 1, 0 | 1]>;
  readonly baseAreaOpacity?: number;
  readonly baseLineStroke?: string;
  readonly backgroundColor?: string;
  readonly markerlessAnchors?: ReadonlyMap<number, { readonly x: number; readonly y: number }>;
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

export interface SeriesCompilerResult {
  readonly nodes: readonly SceneNode[];
  readonly anchors: readonly DatumAnchor[];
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

export function mapCoord(built: BuiltAxisScale, raw: unknown): number | undefined {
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

export function categoryKey(val: unknown): string {
  return val instanceof Date ? val.toISOString() : String(val);
}
