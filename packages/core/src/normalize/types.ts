import type {
  AnimationPhase,
  AxisOptions,
  BarStyle,
  BoxplotStyle,
  CandlestickStyle,
  Category,
  Color,
  DataLabelPosition,
  DataLabelShow,
  Easing,
  Format,
  GaugeStyle,
  GraphicStyle,
  HistogramBin,
  LineStyle,
  PieStyle,
  RangePointData,
  ScatterStyle,
  TextStyle,
  ThemeOptions,
  TooltipContext,
  WaterfallStyle,
} from '../api/ordinate-api.js';
import type { SeriesTraits } from '../compile/series-compiler.js';
import type { Composition } from '../model/composition.js';
import type { SeriesSpec } from '../model/from-series.js';

export type AnyRow = Record<string, unknown>;

export interface ParsedColorToken {
  readonly name: string;
  readonly opacity?: number;
}

export interface NormalizedTitle {
  readonly text: string;
  readonly align: 'left' | 'center' | 'right';
}

export interface NormalizedLegend {
  readonly enabled: boolean | 'auto';
  readonly position: 'top' | 'bottom' | 'left' | 'right';
  readonly interactive: boolean;
}

export interface NormalizedTooltip {
  readonly enabled: boolean;
  readonly trigger: 'auto' | 'item' | 'axis';
  readonly formatter?: (items: readonly TooltipContext<AnyRow>[]) => string;
}

export interface NormalizedAnimation {
  readonly enabled: boolean;
  readonly duration: number;
  readonly easing: Easing;
  readonly reducedMotion: 'system' | 'always' | 'never';
  readonly enter?: AnimationPhase;
  readonly update?: AnimationPhase;
  readonly exit?: AnimationPhase;
  readonly stagger?: number;
}

export interface NormalizedResponsive {
  readonly enabled: boolean;
  readonly aspectRatio?: number;
  readonly minHeight?: number;
}

export interface NormalizedAria {
  readonly enabled: boolean;
  readonly description?: string;
  readonly keyboard: boolean;
  readonly dataTable: boolean;
}

export interface NormalizedZoom {
  readonly enabled: boolean;
  readonly axes?: readonly string[];
  readonly wheel: boolean;
  readonly pan: boolean;
  readonly slider?: { readonly height: number };
}

export interface NormalizedStream {
  readonly maxPoints: number;
}

export interface NormalizedInteraction {
  readonly hover: boolean;
  readonly selection: 'none' | 'single' | 'multiple';
}

export interface NormalizedAnnotation {
  readonly id: string;
  readonly type: 'line';
  readonly axis: string;
  readonly value: number;
  readonly label?: string;
}

export type NormalizedDataSource =
  | {
      readonly kind: 'records';
      readonly rows: readonly AnyRow[];
      /** For derived rows owned by the normalizer, retain the separate original event data. */
      readonly rawData?: readonly unknown[];
      readonly dataKey?: string;
    }
  | {
      readonly kind: 'numeric';
      readonly values: readonly (number | null)[];
      readonly labels?: readonly Category[];
    }
  | {
      readonly kind: 'points';
      readonly columns?: readonly [Float64Array, Float64Array];
      readonly points: readonly (readonly [Category, number | null])[] | RangePointData;
    }
  | {
      readonly kind: 'pie';
      readonly items: readonly { readonly name: string; readonly value: number }[];
    }
  | {
      readonly kind: 'bins';
      readonly bins: readonly HistogramBin[];
    };

export interface NormalizedDataLabels {
  readonly position: DataLabelPosition;
  readonly format?: Format;
  readonly show: DataLabelShow;
  readonly style?: TextStyle;
}

export interface NormalizedSeries {
  readonly id: string;
  readonly explicitId: boolean;
  readonly dataLabels?: NormalizedDataLabels;
  readonly drilldown?: boolean;
  readonly draggable?: boolean;
  readonly name?: string;
  readonly heatmap?: {
    readonly min: number;
    readonly max: number;
    readonly legend: false | 'top' | 'bottom';
  };
  readonly radar?: { readonly max: number; readonly grid: boolean };
  readonly size?: { readonly field: string; readonly max: number };
  readonly type: SeriesSpec['type'];
  readonly color?: Color;
  readonly style?:
    | BarStyle
    | LineStyle
    | PieStyle
    | ScatterStyle
    | CandlestickStyle
    | WaterfallStyle
    | BoxplotStyle
    | GaugeStyle;
  readonly states?: {
    readonly hover?: Partial<
      | BarStyle
      | LineStyle
      | PieStyle
      | CandlestickStyle
      | WaterfallStyle
      | BoxplotStyle
      | GaugeStyle
    >;
    readonly selected?: Partial<
      | BarStyle
      | LineStyle
      | PieStyle
      | CandlestickStyle
      | WaterfallStyle
      | BoxplotStyle
      | GaugeStyle
    >;
    readonly dimmed?: Partial<
      | BarStyle
      | LineStyle
      | PieStyle
      | CandlestickStyle
      | WaterfallStyle
      | BoxplotStyle
      | GaugeStyle
    >;
  };
  readonly axis?: { readonly x: string; readonly y: string };
  readonly area?: { readonly enabled: boolean; readonly style?: GraphicStyle };
  readonly decimation?: 'auto' | 'off';
  readonly source: NormalizedDataSource;
  readonly spec: SeriesSpec;
  readonly composition: Composition<AnyRow>;
  readonly extraDomainFields?: (spec: SeriesSpec, isValue: boolean) => readonly string[];
  readonly traits?: SeriesTraits;
}

export interface CanonicalOptions {
  readonly axisPointer?: 'x' | 'y' | 'cross';
  readonly brush?: 'x' | 'y' | 'xy';
  readonly mode: 'shorthand' | 'canonical';
  readonly title?: NormalizedTitle;
  readonly subtitle?: NormalizedTitle;
  readonly locale?: string;
  readonly axes: Readonly<Record<string, AxisOptions>>;
  readonly legend: NormalizedLegend;
  readonly tooltip: NormalizedTooltip;
  readonly theme: string | ThemeOptions;
  readonly palette?: readonly Color[] | undefined;
  readonly animation: NormalizedAnimation;
  readonly responsive: NormalizedResponsive;
  readonly aria: NormalizedAria;
  readonly zoom: NormalizedZoom;
  readonly stream?: NormalizedStream;
  readonly interaction: NormalizedInteraction;
  readonly annotations: readonly NormalizedAnnotation[];
  readonly series: readonly [NormalizedSeries, ...NormalizedSeries[]];
}

export interface NormalizedInit {
  readonly renderer: 'canvas' | 'svg' | 'webgl';
  readonly width: number | 'auto';
  readonly height: number | 'auto';
  readonly devicePixelRatio?: number;
}
