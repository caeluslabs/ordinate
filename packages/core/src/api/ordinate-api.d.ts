/**
 * Ordinate public API contract (v0.4, v1.0 stabilization). Declarations only.
 *
 * Changes from v0.3 (all additive):
 *  - `subtitle` option.
 *  - Animation: `easing`, per-phase `enter`/`update`/`exit`, `stagger`.
 *  - Axis `grid` accepts `{ style }`. Grid lives on axes only; there is no top-level `grid`.
 *  - Line `step` ('before' | 'middle' | 'after'), mutually exclusive with `smooth`.
 *    `smooth: true` = monotone cubic (no overshoot); `smooth: number` = bezier smoothing 0..1.
 *  - No `chart.off()`: `on()` returns the unsubscribe function.
 */
export type RegistrationKind =
  | 'series' | 'component' | 'renderer' | 'theme'
  | 'transform' | 'adjustment' | 'coordinate' | 'scale' | 'layout' | 'preset';
export interface Registration<T = unknown> {
  readonly kind: RegistrationKind;
  readonly id: string;
  readonly definition: T;
}
/** Named theme extending light; register with Chart.use before selecting its ID. */
export interface ThemeRegistration extends Registration<ThemeOptions> {
  readonly kind: 'theme';
}
export interface Plugin {
  readonly id: string;
  install(registry: never): void;
}
export type Usable = Registration | Plugin;

export type ErrorCode =
  | 'invalid-option' | 'unknown-type' | 'unknown-field' | 'duplicate-id'
  | 'invalid-binding' | 'unsupported' | 'not-rendered' | 'disposed' | 'render-failed';
export declare class OrdinateError extends Error {
  readonly code: ErrorCode;
  readonly path: string | undefined;
  constructor(code: ErrorCode, message: string, options?: { path?: string; cause?: unknown });
}
export type Field<Row> = Extract<keyof Row, string>;
export type Key = string | number;
export type Category = string | number | Date;
export type NumericData = readonly (number | null)[];
export type PointData = readonly (readonly [Category, number | null])[];
export type RangePointData = readonly (readonly [Category, number, number] | readonly [Category, null, null])[];
export type CandlestickDatum = readonly [Category, number, number, number, number];
export type WaterfallItem = { readonly name?: string; readonly value?: number | null; readonly total?: boolean };
export type BoxplotSummary = { readonly min: number; readonly q1: number; readonly median: number; readonly q3: number; readonly max: number; readonly outliers?: readonly number[] };
export type GaugeItem = { readonly name?: string; readonly value: number };
export type GaugeData = readonly [number] | readonly GaugeItem[];
export type ScatterData = readonly (readonly [number, number])[];
export type PieData = readonly { readonly name: string; readonly value: number }[];
export type Color = string; // CSS color or $theme-token[/0..100]; checked at runtime.
export interface ThemeTokens {
  'accent-1': string;
  'accent-2': string;
  background: string;
  text: string;
  border: string;
}
export declare function token(name: keyof ThemeTokens, opacity?: number): Color;
export type Format = Intl.NumberFormatOptions | { date: Intl.DateTimeFormatOptions } |
  string | ((value: unknown) => string);
export interface GraphicStyle {
  fill?: Color;
  stroke?: Color;
  strokeWidth?: number;
  opacity?: number;
  lineDash?: readonly number[];
}
export interface TextStyle {
  color?: Color;
  background?: Color;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: number | string;
}
export type DataLabelPosition = 'auto' | 'top' | 'inside' | 'outside';
export type DataLabelShow = 'value' | 'percent' | 'both';
export interface DataLabelOptions {
  position?: DataLabelPosition;
  format?: Format;
  show?: DataLabelShow;
  style?: TextStyle;
}
export interface BarStyle extends GraphicStyle { borderRadius?: number; }
export interface LineStyle extends Omit<GraphicStyle, 'fill'> {}
/** Radius in CSS pixels. With encode.size this is the maximum radius (20 px by default). */
export interface ScatterStyle extends GraphicStyle { radius?: number; shape?: 'circle' | 'square' | 'diamond'; }
/** Slice borderRadius is a non-negative CSS pixel radius, clamped to fit each rim. */
export interface PieStyle extends GraphicStyle { borderRadius?: number; }
export interface CandlestickStyle extends GraphicStyle { risingColor?: Color; fallingColor?: Color; wickWidth?: number; borderRadius?: number; }
export interface WaterfallStyle extends BarStyle { positiveColor?: Color; negativeColor?: Color; totalColor?: Color; connector?: boolean | GraphicStyle; }
export interface BoxplotStyle extends GraphicStyle { boxWidth?: number; medianColor?: Color; whiskerWidth?: number; outlierRadius?: number; }
export interface GaugeStyle extends PieStyle { trackColor?: Color; pointer?: boolean; valueText?: boolean; }
export type AxisType = 'category' | 'linear' | 'time' | 'log';
export interface AxisOptions {
  type?: AxisType;
  position?: 'left' | 'right' | 'top' | 'bottom';
  title?: string;
  min?: number | Date;
  max?: number | Date;
  format?: Format;
  grid?: boolean | { style?: GraphicStyle };
}
export type AxisRef<A extends string> = 'x' | 'y' | A;
export type AxisBinding<A extends string> = { x?: AxisRef<A>; y?: AxisRef<A> };
export interface LegendOptions {
  enabled?: boolean | 'auto';
  position?: 'top' | 'bottom' | 'left' | 'right';
  interactive?: boolean;
}
export interface TooltipContext<Row> {
  seriesId: string;
  dataIndex: number;
  key: Key;
  datum: Datum<Row>;
  value: number | null;
}
export interface TooltipOptions<Row> {
  enabled?: boolean;
  trigger?: 'auto' | 'item' | 'axis';
  formatter?: (items: readonly TooltipContext<Row>[]) => string;
}
export interface ThemeOptions {
  tokens?: Partial<ThemeTokens>;
  palette?: readonly Color[];
  background?: Color;
}
export type Easing = 'linear' | 'quadIn' | 'quadOut' | 'quadInOut' | 'cubicIn' | 'cubicOut' | 'cubicInOut';
export interface AnimationPhase { duration?: number; delay?: number; easing?: Easing; }
export interface AnimationOptions {
  duration?: number;
  easing?: Easing;
  reducedMotion?: 'system' | 'always' | 'never';
  enter?: AnimationPhase;
  update?: AnimationPhase;
  exit?: AnimationPhase;
  /** Delay in ms between consecutive marks entering. */
  stagger?: number;
}
export type ZoomRange = readonly [number | Date, number | Date];
export type ZoomRanges<A extends string = string> = Partial<Record<AxisRef<A>, ZoomRange>>;
export interface ZoomEvent {
  readonly ranges: Readonly<Record<string, readonly [number, number]>>;
  readonly reset: boolean;
}
export interface StreamOptions {
  maxPoints: number;
}
export type StreamItem<Row> = Row | number | null | readonly [Category, number | null];
export type StreamInput<Row> = StreamItem<Row> | readonly StreamItem<Row>[];
export interface CommonOptions<Row, A extends string> {
  title?: string | { text: string; align?: 'left' | 'center' | 'right' };
  subtitle?: string | { text: string; align?: 'left' | 'center' | 'right' };
  locale?: string;
  axes?: Partial<Record<A | 'x' | 'y', AxisOptions>>;
  radar?: { max?: number; grid?: boolean };
  legend?: boolean | 'auto' | LegendOptions;
  tooltip?: boolean | TooltipOptions<NoInfer<Row>>;
  theme?: string | ThemeOptions;
  palette?: readonly Color[];
  /** Root and /all include transitions. In /core register animate from /components to enable them. */
  animation?: boolean | AnimationOptions;
  responsive?: boolean | { aspectRatio?: number; minHeight?: number };
  aria?: boolean | { description?: string; keyboard?: boolean; dataTable?: boolean };
  /** Defaults to the x axis when enabled. Each selected axis must be linear, log, or time. */
  zoom?: boolean | { axes?: readonly AxisRef<NoInfer<A>>[]; wheel?: boolean; pan?: boolean; slider?: boolean | { height?: number } };
  /** Enables bounded columnar ring-buffer streaming via append(). Defaults animation to false. */
  stream?: StreamOptions;
  axisPointer?: 'x' | 'y' | 'cross';
  brush?: 'x' | 'y' | 'xy';
  interaction?: { hover?: boolean; selection?: 'none' | 'single' | 'multiple' };
  annotations?: readonly { id: string; type: 'line'; axis: AxisRef<NoInfer<A>>; value: number; label?: string }[];
}
interface SeriesBase<I extends string, S, St = S> {
  id?: I;
  name?: string;
  color?: Color;
  style?: S;
  states?: { hover?: Partial<St>; selected?: Partial<St>; dimmed?: Partial<St> };
}
export interface CartesianEncoding<Row> {
  x: Field<Row>;
  y: Field<Row>;
  color?: Field<Row>;
}
export interface ScatterEncoding<Row> extends CartesianEncoding<Row> { size?: Field<Row>; }
export interface HistogramEncoding<Row> { value: Field<Row>; }
export interface HistogramBin { readonly x0: number; readonly x1: number; readonly count: number; }
export interface RangeEncoding<Row> { x: Field<Row>; low: Field<Row>; high: Field<Row>; }
export interface RangeBarEncoding<Row> extends RangeEncoding<Row> { color?: Field<Row>; }
export interface CandlestickEncoding<Row> { x: Field<Row>; open: Field<Row>; high: Field<Row>; low: Field<Row>; close: Field<Row>; }
export interface WaterfallEncoding<Row> { x: Field<Row>; y: Field<Row>; total?: Field<Row>; }
export interface BoxplotEncoding<Row> { x: Field<Row>; min: Field<Row>; q1: Field<Row>; median: Field<Row>; q3: Field<Row>; max: Field<Row>; }
export interface PieEncoding<Row> { name: Field<Row>; value: Field<Row>; color?: Field<Row>; }
export interface ErrorBarEncoding<Row> { x: Field<Row>; y: Field<Row>; low: Field<Row>; high: Field<Row>; }
export interface DensityEncoding<Row> { value: Field<Row>; }
export interface DumbbellEncoding<Row> { x: Field<Row>; start: Field<Row>; end: Field<Row>; }
export interface HexbinEncoding<Row> { x: Field<Row>; y: Field<Row>; }
export type ViolinData = readonly (readonly number[])[];
export interface ViolinStyle extends GraphicStyle {
  readonly boxWidth?: number;
  readonly medianColor?: Color;
  readonly showBox?: boolean;
}
export type DumbbellDatum =
  | readonly [Category, number, number]
  | { readonly name: Category; readonly start: number; readonly end: number };
export interface DumbbellStyle extends GraphicStyle {
  readonly startColor?: Color;
  readonly endColor?: Color;
  readonly lineColor?: Color;
  readonly lineWidth?: number;
  readonly dotRadius?: number;
}
export interface ParallelDimension {
  readonly key: string;
  readonly name?: string;
  readonly min?: number;
  readonly max?: number;
}
export interface ParallelDatum {
  readonly name?: string;
  readonly group?: string;
  readonly values: Readonly<Record<string, number>>;
}
export interface ParallelStyle extends GraphicStyle {
  readonly lineWidth?: number;
  readonly axisColor?: Color;
}
export interface HexbinStyle extends GraphicStyle {
  readonly colorRange?: readonly Color[];
}
export interface NetworkNode {
  readonly id: string;
  readonly name?: string;
  readonly group?: string;
  readonly value?: number;
}
export interface NetworkLink {
  readonly source: string;
  readonly target: string;
  readonly value?: number;
}
export interface NetworkData {
  readonly nodes: readonly NetworkNode[];
  readonly links: readonly NetworkLink[];
}
export interface NetworkStyle extends GraphicStyle {
  readonly nodeRadius?: number;
  readonly linkColor?: Color;
  readonly linkWidth?: number;
}
export interface ChordData {
  readonly names: readonly string[];
  readonly matrix: readonly (readonly number[])[];
}
export interface ChordStyle extends GraphicStyle {
  readonly padAngle?: number;
  readonly ribbonOpacity?: number;
}
export interface TimelineEvent {
  readonly id?: string;
  readonly date: string | number | Date;
  readonly title: string;
  readonly description?: string;
  readonly group?: string;
}
export interface TimelineStyle extends GraphicStyle {
  readonly lineColor?: Color;
  readonly dotRadius?: number;
}
export interface RadialBarStyle extends GraphicStyle {
  readonly trackColor?: Color;
  readonly borderRadius?: number;
  readonly gap?: number;
}
export interface WaffleStyle extends GraphicStyle {
  readonly gap?: number;
  readonly borderRadius?: number;
  readonly emptyColor?: Color;
}
export interface OhlcStyle extends GraphicStyle {
  readonly risingColor?: Color;
  readonly fallingColor?: Color;
  readonly lineWidth?: number;
  readonly tickWidth?: number;
}
export interface StreamSeriesItem {
  readonly name: string;
  readonly values: readonly number[];
}
export interface StreamgraphData {
  readonly labels: readonly Category[];
  readonly series: readonly StreamSeriesItem[];
}
export interface StreamgraphStyle extends GraphicStyle {
  readonly curve?: 'smooth' | 'linear';
}
export interface MarimekkoSegment {
  readonly name: string;
  readonly value: number;
}
export interface MarimekkoColumn {
  readonly name: string;
  readonly segments: readonly MarimekkoSegment[];
}
export interface MarimekkoStyle extends GraphicStyle {
  readonly gap?: number;
  readonly borderRadius?: number;
}
export interface ContourStyle extends GraphicStyle {
  readonly colorRange?: readonly Color[];
  readonly strokeWidth?: number;
  readonly showPoints?: boolean;
}
export interface VennSet {
  readonly sets: readonly string[];
  readonly value: number;
  readonly label?: string;
}
export interface VennStyle extends GraphicStyle {
  readonly fillOpacity?: number;
  readonly strokeWidth?: number;
}
export interface BulletItem {
  readonly name: string;
  readonly value: number;
  readonly target?: number;
  readonly ranges: readonly [number, ...number[]];
}
export interface BulletStyle extends GraphicStyle {
  readonly barWidth?: number;
  readonly targetColor?: Color;
  readonly targetWidth?: number;
  readonly rangeColors?: readonly Color[];
  readonly borderRadius?: number;
}
export type CalendarDatum =
  | readonly [string | Date, number | null]
  | { readonly date: string | Date; readonly value: number | null };
export interface CalendarStyle extends GraphicStyle {
  readonly cellGap?: number;
  readonly borderRadius?: number;
}
export interface GanttTask {
  readonly id: string;
  readonly name: string;
  readonly start: string | number | Date;
  readonly end: string | number | Date;
  readonly progress?: number;
  readonly group?: string;
  readonly dependsOn?: readonly string[];
}
export interface GanttStyle extends GraphicStyle {
  readonly borderRadius?: number;
  readonly barHeight?: number;
  readonly progressColor?: Color;
  readonly dependencyColor?: Color;
}
export type ErrorBarDatum =
  | readonly [Category, number, number, number]
  | { readonly x?: Category; readonly value: number; readonly low: number; readonly high: number };
export interface ErrorBarStyle extends GraphicStyle {
  readonly capWidth?: number;
  readonly whiskerWidth?: number;
}
type RecordSource<Row, E> = { data?: readonly Row[]; dataKey?: Field<Row>; encode: E };
type PositionalSource<D> = { data: D; dataKey?: never; encode?: never };
type HistogramSource<Row> = { data?: readonly Row[]; dataKey?: never; encode: HistogramEncoding<Row> } | PositionalSource<readonly number[]>;
type RangeBarSource<Row> = RecordSource<Row, RangeBarEncoding<Row>> | PositionalSource<RangePointData>;
type RangeAreaSource<Row> = RecordSource<Row, RangeEncoding<Row>> | PositionalSource<RangePointData>;
type CandlestickSource<Row> = RecordSource<Row, CandlestickEncoding<Row>> | PositionalSource<readonly CandlestickDatum[]>;
type WaterfallSource<Row> = RecordSource<Row, WaterfallEncoding<Row>> | PositionalSource<NumericData | readonly WaterfallItem[]>;
type BoxplotSource<Row> = RecordSource<Row, BoxplotEncoding<Row>> | PositionalSource<readonly (readonly number[])[] | readonly BoxplotSummary[]>;
type ErrorBarSource<Row> = RecordSource<Row, ErrorBarEncoding<Row>> | PositionalSource<readonly ErrorBarDatum[]>;
type DensitySource<Row> = PositionalSource<readonly number[]> | RecordSource<Row, DensityEncoding<Row>>;
type DumbbellSource<Row> = PositionalSource<readonly DumbbellDatum[]> | RecordSource<Row, DumbbellEncoding<Row>>;
type HexbinSource<Row> = PositionalSource<PointData> | RecordSource<Row, HexbinEncoding<Row>>;
type CartesianSource<Row> = RecordSource<Row, CartesianEncoding<Row>> | PositionalSource<NumericData | PointData>;
type PieSource<Row> = RecordSource<Row, PieEncoding<Row>> | PositionalSource<NumericData | PieData>;
export type BarSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, BarStyle> & CartesianSource<Row> & {
    type: 'bar'; dataLabels?: boolean | DataLabelOptions; axis?: AxisBinding<A>; orientation?: 'vertical' | 'horizontal';
    stack?: string; stackMode?: 'normal' | 'percent'; smooth?: never; step?: never; area?: never;
    innerRadius?: never; drilldown?: never; draggable?: never;
  };
/** step: 'middle' = d3 curveStep, 'before' = curveStepBefore, 'after' = curveStepAfter. */
export type StepPosition = 'before' | 'middle' | 'after';
export type CurveOption =
  | { smooth?: boolean | number; step?: never }
  | { step: StepPosition; smooth?: never };
export type LineSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, LineStyle> & CartesianSource<Row> & CurveOption & {
    type: 'line'; dataLabels?: boolean | DataLabelOptions; axis?: AxisBinding<A>;
    area?: boolean | { style?: GraphicStyle }; stack?: string; stackMode?: 'normal' | 'percent';
    decimation?: 'auto' | 'off';
    orientation?: never; innerRadius?: never; drilldown?: never; draggable?: never;
  };
export type ScatterSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, ScatterStyle, GraphicStyle> & (RecordSource<Row, ScatterEncoding<Row>> | PositionalSource<ScatterData>) & {
    type: 'scatter'; dataLabels?: boolean | DataLabelOptions; axis?: AxisBinding<A>; labels?: never;
    stack?: never; stackMode?: never; smooth?: never; step?: never; area?: never; decimation?: never;
    orientation?: never; innerRadius?: never; outerRadius?: never; drilldown?: never; draggable?: never;
  };
export type HeatmapSeriesOption<I extends string = string> = PositionalSource<NumericData> & {
  type: 'heatmap'; id?: I; name?: string; color?: never; style?: never;
  states?: SeriesBase<I, GraphicStyle>['states'];
  axis?: never; orientation?: never; stack?: never; stackMode?: never; smooth?: never; step?: never;
  area?: never; decimation?: never; innerRadius?: never; outerRadius?: never;
  drilldown?: never; draggable?: never; dataLabels?: never;
};
export type RadarSeriesOption<I extends string = string> = SeriesBase<I, LineStyle> & PositionalSource<readonly number[]> & {
  type: 'radar'; area?: boolean | { style?: GraphicStyle };
  axis?: never; orientation?: never; stack?: never; stackMode?: never; smooth?: never; step?: never;
  decimation?: never; innerRadius?: never; outerRadius?: never;
  drilldown?: never; draggable?: never; dataLabels?: never;
};
export type PieSeriesOption<Row, I extends string = string> = SeriesBase<I, PieStyle> & PieSource<Row> & {
  type: 'pie'; dataLabels?: boolean | DataLabelOptions; innerRadius?: number | `${number}%`; outerRadius?: number | `${number}%`;
  axis?: never; orientation?: never; stack?: never; stackMode?: never; smooth?: never; step?: never; area?: never;
  drilldown?: never; draggable?: never;
};
export type HistogramSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, BarStyle> & HistogramSource<Row> & {
    type: 'histogram'; axis?: AxisBinding<A>; bins?: number | readonly number[]; labels?: never;
    stack?: never; stackMode?: never; smooth?: never; step?: never; area?: never; decimation?: never;
    orientation?: never; innerRadius?: never; outerRadius?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type RangeBarSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, BarStyle> & RangeBarSource<Row> & {
    type: 'rangeBar'; axis?: AxisBinding<A>; orientation?: 'vertical' | 'horizontal'; labels?: never;
    stack?: never; stackMode?: never; smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type RangeAreaSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, GraphicStyle> & RangeAreaSource<Row> & CurveOption & {
    type: 'rangeArea'; axis?: AxisBinding<A>; labels?: never;
    stack?: never; stackMode?: never; area?: never; orientation?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type CandlestickSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, CandlestickStyle, BarStyle> & CandlestickSource<Row> & {
    type: 'candlestick'; axis?: AxisBinding<A>; labels?: never;
    stack?: never; stackMode?: never; smooth?: never; step?: never; area?: never;
    orientation?: never; decimation?: never; innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type WaterfallSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, WaterfallStyle, BarStyle> & WaterfallSource<Row> & {
    type: 'waterfall'; axis?: AxisBinding<A>; orientation?: 'vertical' | 'horizontal';
    stack?: never; stackMode?: never; smooth?: never; step?: never; area?: never;
    decimation?: never; innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type BoxplotSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, BoxplotStyle, GraphicStyle> & BoxplotSource<Row> & {
    type: 'boxplot'; axis?: AxisBinding<A>; orientation?: 'vertical' | 'horizontal';
    stack?: never; stackMode?: never; smooth?: never; step?: never; area?: never;
    decimation?: never; innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
/** Angles are in degrees (0 = 12 o'clock, clockwise); defaults: startAngle -135, endAngle 135. */
export type GaugeSeriesOption<I extends string = string> =
  SeriesBase<I, GaugeStyle, BarStyle> & PositionalSource<GaugeData> & {
    type: 'gauge'; min?: number; max?: number; startAngle?: number; endAngle?: number;
    innerRadius?: number | `${number}%`; outerRadius?: number | `${number}%`; labels?: never;
    axis?: never; orientation?: never; stack?: never; stackMode?: never; smooth?: never; step?: never;
    area?: never; decimation?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type FunnelSeriesOption<Row, I extends string = string> =
  SeriesBase<I, GraphicStyle> & PieSource<Row> & {
    type: 'funnel'; axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type PolarBarSeriesOption<Row, I extends string = string> =
  SeriesBase<I, PieStyle> & PieSource<Row> & {
    type: 'polarBar'; innerRadius?: number | `${number}%`; outerRadius?: number | `${number}%`;
    axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type BulletSeriesOption<I extends string = string> =
  SeriesBase<I, BulletStyle, BarStyle> & PositionalSource<readonly BulletItem[]> & {
    type: 'bullet'; orientation?: 'horizontal' | 'vertical';
    labels?: never; axis?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type CalendarSeriesOption<I extends string = string> =
  SeriesBase<I, CalendarStyle, BarStyle> & PositionalSource<readonly CalendarDatum[]> & {
    type: 'calendar'; year?: number;
    labels?: never; axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type GanttSeriesOption<I extends string = string> =
  SeriesBase<I, GanttStyle, BarStyle> & PositionalSource<readonly GanttTask[]> & {
    type: 'gantt';
    labels?: never; axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type ErrorBarSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, ErrorBarStyle, GraphicStyle> & ErrorBarSource<Row> & {
    type: 'errorBar'; axis?: AxisBinding<A>; orientation?: 'vertical' | 'horizontal';
    stack?: never; stackMode?: never; smooth?: never; step?: never; area?: never;
    decimation?: never; innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type ViolinSeriesOption<A extends string = string, I extends string = string> =
  SeriesBase<I, ViolinStyle, GraphicStyle> & PositionalSource<ViolinData> & {
    type: 'violin'; axis?: AxisBinding<A>; orientation?: 'vertical' | 'horizontal'; bandwidth?: number;
    stack?: never; stackMode?: never; smooth?: never; step?: never; area?: never;
    decimation?: never; innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type DensitySeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, LineStyle, GraphicStyle> & DensitySource<Row> & {
    type: 'density'; axis?: AxisBinding<A>; bandwidth?: number; area?: boolean | { style?: GraphicStyle };
    labels?: never; orientation?: never; stack?: never; stackMode?: never; smooth?: never; step?: never;
    decimation?: never; innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type DumbbellSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, DumbbellStyle, GraphicStyle> & DumbbellSource<Row> & {
    type: 'dumbbell'; axis?: AxisBinding<A>; orientation?: 'horizontal' | 'vertical';
    stack?: never; stackMode?: never; smooth?: never; step?: never; area?: never;
    decimation?: never; innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type ParallelSeriesOption<I extends string = string> =
  SeriesBase<I, ParallelStyle, GraphicStyle> & PositionalSource<readonly ParallelDatum[]> & {
    type: 'parallel'; dimensions: readonly (string | ParallelDimension)[];
    labels?: never; axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type HexbinSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, HexbinStyle, GraphicStyle> & HexbinSource<Row> & {
    type: 'hexbin'; axis?: AxisBinding<A>; radius?: number;
    labels?: never; orientation?: never; stack?: never; stackMode?: never; smooth?: never; step?: never;
    area?: never; decimation?: never; innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type NetworkSeriesOption<I extends string = string> =
  SeriesBase<I, NetworkStyle, GraphicStyle> & PositionalSource<NetworkData> & {
    type: 'network'; layout?: 'force' | 'circular';
    labels?: never; axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type ChordSeriesOption<I extends string = string> =
  SeriesBase<I, ChordStyle, GraphicStyle> & PositionalSource<ChordData> & {
    type: 'chord';
    labels?: never; axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type TimelineSeriesOption<I extends string = string> =
  SeriesBase<I, TimelineStyle, GraphicStyle> & PositionalSource<readonly TimelineEvent[]> & {
    type: 'timeline';
    labels?: never; axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type RadialBarSeriesOption<Row, I extends string = string> =
  SeriesBase<I, RadialBarStyle, BarStyle> & PieSource<Row> & {
    type: 'radialBar'; max?: number; startAngle?: number; endAngle?: number;
    innerRadius?: number | `${number}%`; outerRadius?: number | `${number}%`;
    axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type WaffleSeriesOption<Row, I extends string = string> =
  SeriesBase<I, WaffleStyle, BarStyle> & PieSource<Row> & {
    type: 'waffle'; rows?: number; columns?: number;
    axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type OhlcSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, OhlcStyle, GraphicStyle> & CandlestickSource<Row> & {
    type: 'ohlc'; axis?: AxisBinding<A>;
    labels?: never; orientation?: never; stack?: never; stackMode?: never; smooth?: never; step?: never;
    area?: never; decimation?: never; innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type StreamgraphSeriesOption<I extends string = string> =
  SeriesBase<I, StreamgraphStyle, GraphicStyle> & PositionalSource<StreamgraphData> & {
    type: 'streamgraph'; offset?: 'wiggle' | 'silhouette' | 'expand';
    labels?: never; axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type MarimekkoSeriesOption<I extends string = string> =
  SeriesBase<I, MarimekkoStyle, GraphicStyle> & PositionalSource<readonly MarimekkoColumn[]> & {
    type: 'marimekko';
    labels?: never; axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type ContourSeriesOption<Row, A extends string = string, I extends string = string> =
  SeriesBase<I, ContourStyle, GraphicStyle> & HexbinSource<Row> & {
    type: 'contour'; axis?: AxisBinding<A>; levels?: number; bandwidth?: number;
    labels?: never; orientation?: never; stack?: never; stackMode?: never; smooth?: never; step?: never;
    area?: never; decimation?: never; innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type VennSeriesOption<I extends string = string> =
  SeriesBase<I, VennStyle, GraphicStyle> & PositionalSource<readonly VennSet[]> & {
    type: 'venn';
    labels?: never; axis?: never; orientation?: never; stack?: never; stackMode?: never;
    smooth?: never; step?: never; area?: never; decimation?: never;
    innerRadius?: never; outerRadius?: never; bins?: never;
    drilldown?: never; draggable?: never; dataLabels?: never;
  };
export type HierarchyNode = { readonly name:string } & (
  | { readonly value:number; readonly children?:never }
  | { readonly children:readonly HierarchyNode[]; readonly value?:never }
);
export interface SankeyNode { readonly id:string; readonly name?:string; }
export interface SankeyLink { readonly source:string; readonly target:string; readonly value:number; }
export interface SankeyData { readonly nodes:readonly SankeyNode[]; readonly links:readonly SankeyLink[]; }
export type GeoPosition = readonly [number, number] | readonly [number, number, number];
export interface GeoPolygon { readonly type: 'Polygon'; readonly coordinates: readonly (readonly GeoPosition[])[]; }
export interface GeoMultiPolygon { readonly type: 'MultiPolygon'; readonly coordinates: readonly (readonly (readonly GeoPosition[])[])[]; }
export type GeoGeometry = GeoPolygon | GeoMultiPolygon;
export interface GeoFeature {
  readonly type: 'Feature';
  readonly id?: string | number;
  readonly properties?: Readonly<Record<string, unknown>> | null;
  readonly geometry: GeoGeometry;
}
export interface GeoFeatureCollection { readonly type: 'FeatureCollection'; readonly features: readonly GeoFeature[]; }
export interface MapDatum { readonly id: string; readonly value: number | null; readonly name?: string; }
export type GeoProjection = 'equirectangular' | 'mercator';
export interface MapData { readonly geo: GeoFeatureCollection; readonly values?: readonly MapDatum[]; }
interface FamilyOption<I extends string,T extends string,D> extends SeriesBase<I,GraphicStyle> {
  type:T; data:D; area?:never; stack?:never; stackMode?:never; axis?:never; orientation?:never; smooth?:never; step?:never; dataKey?:never; encode?:never; labels?:never; dataLabels?:never;
}
/** Built-ins live on the registry itself so ESM and CJS consumers can both augment it. */
export interface SeriesTypeRegistry<I extends string> {
  treemap: FamilyOption<I,'treemap',HierarchyNode> & { drilldown?: boolean; draggable?: never };
  sunburst: FamilyOption<I,'sunburst',HierarchyNode> & { drilldown?: boolean; draggable?: never };
  sankey: FamilyOption<I,'sankey',SankeyData> & { drilldown?: never; draggable?: boolean };
  tree: FamilyOption<I,'tree',HierarchyNode> & { layout?: 'horizontal' | 'vertical'; drilldown?: never; draggable?: never };
  pack: FamilyOption<I,'pack',HierarchyNode> & { drilldown?: never; draggable?: never };
  icicle: FamilyOption<I,'icicle',HierarchyNode> & { layout?: 'horizontal' | 'vertical'; drilldown?: never; draggable?: never };
  map: FamilyOption<I,'map',MapData> & { projection?: GeoProjection; drilldown?: never; draggable?: never };
}
export type SeriesOption<Row, A extends string = string, I extends string = string> =
  BarSeriesOption<Row, A, I> | LineSeriesOption<Row, A, I> | PieSeriesOption<Row, I> | ScatterSeriesOption<Row, A, I> | RadarSeriesOption<I> | HeatmapSeriesOption<I> | HistogramSeriesOption<Row, A, I> | RangeBarSeriesOption<Row, A, I> | RangeAreaSeriesOption<Row, A, I> | CandlestickSeriesOption<Row, A, I> | WaterfallSeriesOption<Row, A, I> | BoxplotSeriesOption<Row, A, I> | GaugeSeriesOption<I> | FunnelSeriesOption<Row, I> | PolarBarSeriesOption<Row, I> | BulletSeriesOption<I> | CalendarSeriesOption<I> | GanttSeriesOption<I> | ErrorBarSeriesOption<Row, A, I> | ViolinSeriesOption<A, I> | DensitySeriesOption<Row, A, I> | DumbbellSeriesOption<Row, A, I> | ParallelSeriesOption<I> | HexbinSeriesOption<Row, A, I> | NetworkSeriesOption<I> | ChordSeriesOption<I> | TimelineSeriesOption<I> | RadialBarSeriesOption<Row, I> | WaffleSeriesOption<Row, I> | OhlcSeriesOption<Row, A, I> | StreamgraphSeriesOption<I> | MarimekkoSeriesOption<I> | ContourSeriesOption<Row, A, I> | VennSeriesOption<I> | SeriesTypeRegistry<I>[keyof SeriesTypeRegistry<I>];
type RequireData<S> = S extends unknown ? S &
  (S extends RadarSeriesOption | HeatmapSeriesOption ? { labels: readonly Category[] } : { data: NonNullable<S extends { data?: infer D } ? D : never> }) &
  (S extends { type: 'pie' | 'gauge' | 'radar' | 'heatmap' | 'treemap' | 'sunburst' | 'sankey' | 'funnel' | 'polarBar' | 'bullet' | 'calendar' | 'gantt' | 'tree' | 'map' | 'parallel' | 'network' | 'chord' | 'pack' | 'icicle' | 'timeline' | 'radialBar' | 'waffle' | 'streamgraph' | 'marimekko' | 'venn' } ? { axisPointer?: never; brush?: never } : unknown)
  : never;
export type ShorthandOptions<Row, A extends string = string, I extends string = string> =
  CommonOptions<Row, A> & RequireData<SeriesOption<NoInfer<Row>, NoInfer<A>, I>> & {
    series?: never; labels?: readonly Category[];
  };
export type FullOptions<Row, A extends string = string, I extends string = string> = CommonOptions<Row, A> & {
  type?: never;
  data?: readonly Row[];
  dataKey?: Field<NoInfer<Row>>;
  labels?: readonly Category[];
  series: readonly [SeriesOption<NoInfer<Row>, NoInfer<A>, I>, ...SeriesOption<NoInfer<Row>, NoInfer<A>, I>[]];
};
export type ChartOptions<Row = never, A extends string = string, I extends string = string> =
  ShorthandOptions<Row, A, I> | FullOptions<Row, A, I>;
// Separate inference anchor: row type is inferred from shared or shorthand record data.
// Local record series can be explicitly typed by the caller in this initial contract.
type InferData<Row> = { data?: readonly Row[] | NumericData | PointData | PieData | RangePointData | readonly CandlestickDatum[] | readonly WaterfallItem[] | readonly (readonly number[])[] | readonly BoxplotSummary[] | readonly BulletItem[] | readonly CalendarDatum[] | readonly GanttTask[] | readonly ErrorBarDatum[] | readonly DumbbellDatum[] | readonly ParallelDatum[] | NetworkData | ChordData | readonly TimelineEvent[] | StreamgraphData | readonly MarimekkoColumn[] | readonly VennSet[] | HierarchyNode | SankeyData | GaugeData | MapData };
export declare function defineOptions<Row = never, const A extends string = never, const I extends string = string>(
  options: FullOptions<Row, A, I>
): FullOptions<Row, A, I>;
export declare function defineOptions<Row = never, const A extends string = never, const I extends string = string>(
  options: ShorthandOptions<Row, A, I> & InferData<Row>
): ShorthandOptions<Row, A, I>;
export interface InitOptions {
  renderer?: 'canvas' | 'svg' | 'webgl';
  width?: number | 'auto'; height?: number | 'auto'; devicePixelRatio?: number;
}
export type Datum<Row> = Row | string | number | null | readonly [Category, number | null] | PieData[number] | HistogramBin | RangePointData[number] | CandlestickDatum | WaterfallItem | BoxplotSummary | readonly number[] | GaugeItem | BulletItem | CalendarDatum | GanttTask | ErrorBarDatum | DumbbellDatum | ParallelDatum | NetworkNode | TimelineEvent | StreamSeriesItem | MarimekkoColumn | VennSet | HierarchyNode | SankeyNode | MapDatum;
export type DataEvent<Row> = TooltipContext<Row> & {
  position: { x: number; y: number }; event?: Event;
};
export interface BrushEvent {
  readonly bounds: { readonly x:number; readonly y:number; readonly width:number; readonly height:number } | null;
  readonly items: readonly { readonly seriesId:string; readonly dataIndex:number; readonly key:Key }[];
}
export interface DrilldownEvent {
  readonly seriesId: string;
  readonly path: readonly string[];
  readonly node: HierarchyNode;
}
export interface EventMap<Row> {
  brush: BrushEvent;
  click: DataEvent<Row>;
  drilldown: DrilldownEvent;
  pointerenter: DataEvent<Row>;
  pointerleave: DataEvent<Row>;
  rendered: { revision: number };
  resize: { width: number; height: number };
  zoom: ZoomEvent;
  error: { error: Error };
  dispose: { type: 'dispose' };
}
export type DataEventName = 'click' | 'pointerenter' | 'pointerleave';
export type Selector<I extends string> = { series: I; key?: Key };
export type Unsubscribe = () => void;
// Data, arrays, functions and Date values are atomic. Other objects patch recursively.
export type ResetPatch<T> = T extends readonly unknown[] | HierarchyNode | SankeyData | NetworkData | ChordData | StreamgraphData | MapData | Date | ((...args: never[]) => unknown)
  ? T : T extends object ? { [K in keyof T]?: ResetPatch<Exclude<T[K], undefined>> | null | undefined } : T;
type SeriesFields<Row, A extends string> = {
  dataLabels?: boolean | DataLabelOptions;
  drilldown?: boolean;
  draggable?: boolean;
  name?: string; color?: Color; style?: BarStyle | ScatterStyle | CandlestickStyle | WaterfallStyle | BoxplotStyle | GaugeStyle | BulletStyle | CalendarStyle | GanttStyle | ErrorBarStyle | ViolinStyle | DumbbellStyle | ParallelStyle | HexbinStyle | NetworkStyle | ChordStyle | TimelineStyle | RadialBarStyle | WaffleStyle | OhlcStyle | StreamgraphStyle | MarimekkoStyle | ContourStyle | VennStyle; states?: SeriesBase<string, BarStyle>['states'];
  data?: readonly Row[] | NumericData | PointData | PieData | RangePointData | readonly CandlestickDatum[] | readonly WaterfallItem[] | readonly (readonly number[])[] | readonly BoxplotSummary[] | readonly BulletItem[] | readonly CalendarDatum[] | readonly GanttTask[] | readonly ErrorBarDatum[] | readonly DumbbellDatum[] | readonly ParallelDatum[] | NetworkData | ChordData | readonly TimelineEvent[] | StreamgraphData | readonly MarimekkoColumn[] | readonly VennSet[] | HierarchyNode | SankeyData | GaugeData | MapData; dataKey?: Field<Row>;
  encode?: Partial<ScatterEncoding<Row> & PieEncoding<Row> & HistogramEncoding<Row> & RangeBarEncoding<Row> & CandlestickEncoding<Row> & WaterfallEncoding<Row> & BoxplotEncoding<Row> & ErrorBarEncoding<Row> & DensityEncoding<Row> & DumbbellEncoding<Row> & HexbinEncoding<Row>>;
  axis?: AxisBinding<A>; bins?: number | readonly number[]; orientation?: 'vertical' | 'horizontal'; stack?: string;
  stackMode?: 'normal' | 'percent'; smooth?: boolean | number; step?: StepPosition;
  decimation?: 'auto' | 'off';
  area?: boolean | { style?: GraphicStyle };
  min?: number; max?: number; startAngle?: number; endAngle?: number;
  innerRadius?: number | `${number}%`; outerRadius?: number | `${number}%`;
  projection?: GeoProjection; year?: number; layout?: 'horizontal' | 'vertical' | 'force' | 'circular';
  bandwidth?: number; dimensions?: readonly (string | ParallelDimension)[]; radius?: number;
  rows?: number; columns?: number; offset?: 'wiggle' | 'silhouette' | 'expand'; levels?: number;
};
export type SeriesPatch<Row, A extends string> =
  | { id: string; remove: true }
  | ({ id: string; type?: never; remove?: never } & ResetPatch<SeriesFields<Row, A>>)
  | (SeriesOption<Row, A> & { id: string; remove?: never });
export type ChartPatch<Row, A extends string> = ResetPatch<CommonOptions<Row, A>> & {
  dataLabels?: boolean | ResetPatch<DataLabelOptions> | null | undefined;
  drilldown?: boolean | null | undefined;
  draggable?: boolean | null | undefined;
  data?: readonly Row[] | NumericData | PointData | PieData | RangePointData | readonly CandlestickDatum[] | readonly WaterfallItem[] | readonly (readonly number[])[] | readonly BoxplotSummary[] | readonly BulletItem[] | readonly CalendarDatum[] | readonly GanttTask[] | readonly ErrorBarDatum[] | readonly DumbbellDatum[] | readonly ParallelDatum[] | NetworkData | ChordData | readonly TimelineEvent[] | StreamgraphData | readonly MarimekkoColumn[] | readonly VennSet[] | HierarchyNode | SankeyData | GaugeData | MapData | null | undefined;
  dataKey?: Field<Row> | null | undefined;
  labels?: readonly Category[] | null | undefined;
  series?: readonly SeriesPatch<Row, A>[] | undefined;
};
export interface RasterExportOptions { scale?: number; background?: Color; quality?: number; fullResolution?: boolean; }
export interface SvgExportOptions { background?: Color; fullResolution?: boolean; }
export interface ServerTextFont { readonly family: string; readonly size: number; readonly weight?: number | string; }
export interface ServerTextSize { readonly width: number; readonly height: number; readonly ascent?: number; readonly descent?: number; }
export interface ServerTextMeasurer {
  measureMax?(labels: readonly string[], font: ServerTextFont): ServerTextSize;
  measure(text: string, font: ServerTextFont): ServerTextSize;
}
export interface ServerRenderOptions {
  readonly width?: number;
  readonly height?: number;
  readonly background?: Color;
  readonly fullResolution?: boolean;
  readonly measurer?: ServerTextMeasurer;
  readonly use?: Usable | readonly Usable[];
  readonly minimal?: boolean;
}
export interface ServerScene {
  readonly width: number;
  readonly height: number;
  readonly background?: string;
  readonly root: Readonly<Record<string, unknown>>;
  toSvg(options?: { readonly background?: Color }): string;
}
export interface LinkOptions {
  axisPointer?: boolean;
  zoom?: boolean;
  brush?: boolean;
}
export interface LinkableChart {
  flush(): Promise<void>;
  dispose(): void;
  export(format: 'csv' | 'json'): Promise<string>;
}
export declare function linkCharts(
  charts: readonly LinkableChart[],
  options?: LinkOptions,
): Unsubscribe;
export declare class Chart<Row = never, const A extends string = never, const I extends string = string> {
  static use(items: Usable | readonly Usable[]): void;
  constructor(container: string | HTMLElement, options: FullOptions<Row, A, I>, init?: InitOptions);
  constructor(container: string | HTMLElement, options: ShorthandOptions<Row, A, I> & InferData<Row>, init?: InitOptions);
  update(patch: ChartPatch<NoInfer<Row>, A>): this;
  replace(options: ChartOptions<Row, A, I>): this;
  getOption(): ChartOptions<Row, A, string>;
  on<E extends keyof EventMap<Row>>(event: E, handler: (event: EventMap<Row>[E]) => void): Unsubscribe;
  on<E extends DataEventName>(event: E, selector: Selector<I>, handler: (event: EventMap<Row>[E]) => void): Unsubscribe;
  resize(): this;
  setZoom(ranges: ZoomRanges<NoInfer<A>>): this;
  resetZoom(): this;
  drillTo(path: readonly string[], seriesId?: I): this;
  drillUp(seriesId?: I): this;
  append(data: StreamInput<NoInfer<Row>>): this;
  append(seriesId: I, data: StreamInput<NoInfer<Row>>): this;
  flush(): Promise<void>;
  export(format: 'png' | 'jpeg' | 'webp', options?: RasterExportOptions): Promise<Blob>;
  export(format: 'csv' | 'json'): Promise<string>;
  export(format: 'svg', options?: SvgExportOptions): Promise<string>;
  dispose(): void;
}
