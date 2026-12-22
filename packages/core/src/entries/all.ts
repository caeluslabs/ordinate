// Batteries-included `@caelushq/ordinate/all` entry: subclasses core Chart with lazy built-in registrations.
import type {
  Chart as ChartContract,
  OrdinateError as OrdinateErrorContract,
  Plugin,
  defineOptions as defineOptionsContract,
  linkCharts as linkChartsContract,
  token as tokenContract,
} from '../api/ordinate-api.js';
import { defineOptions as internalDefineOptions } from '../chart/chart.js';
import { linkCharts as internalLinkCharts } from '../chart/link.js';
import { OrdinateError as InternalOrdinateError } from '../diagnostics/errors.js';
import { token as internalToken } from '../theme/theme.js';
import { Chart as BuiltinChart } from './builtin-chart.js';
import { allPlugin } from './default-plugin.js';

export const Chart: typeof ChartContract = BuiltinChart;
export type Chart<Row = never, A extends string = never, I extends string = string> = ChartContract<
  Row,
  A,
  I
>;

export const OrdinateError: typeof OrdinateErrorContract = InternalOrdinateError;
export type OrdinateError = OrdinateErrorContract;

export const defineOptions: typeof defineOptionsContract = internalDefineOptions;
export const linkCharts: typeof linkChartsContract = internalLinkCharts;
export const token: typeof tokenContract = internalToken;

/** Convenience plugin registering all built-in series, components, and renderers (`Chart.use(all)`). */
export const all: Plugin = allPlugin;

export type {
  AnimationOptions,
  AnimationPhase,
  AxisBinding,
  AxisOptions,
  AxisRef,
  AxisType,
  BarSeriesOption,
  BarStyle,
  BoxplotEncoding,
  BoxplotSeriesOption,
  BoxplotStyle,
  BoxplotSummary,
  CandlestickDatum,
  CandlestickEncoding,
  CandlestickSeriesOption,
  CandlestickStyle,
  CartesianEncoding,
  Category,
  ChartOptions,
  ChartPatch,
  Color,
  CommonOptions,
  CurveOption,
  DataEvent,
  DataEventName,
  DataLabelOptions,
  DataLabelPosition,
  DataLabelShow,
  Datum,
  DrilldownEvent,
  TextStyle,
  Easing,
  ErrorCode,
  EventMap,
  Field,
  Format,
  FullOptions,
  HierarchyNode,
  SankeyData,
  GaugeData,
  SankeyNode,
  SankeyLink,
  SeriesTypeRegistry,
  GaugeItem,
  GaugeSeriesOption,
  GaugeStyle,
  GraphicStyle,
  InitOptions,
  Key,
  LegendOptions,
  LineSeriesOption,
  LineStyle,
  LinkOptions,
  LinkableChart,
  NumericData,
  PieData,
  PieEncoding,
  PieSeriesOption,
  PieStyle,
  HeatmapSeriesOption,
  HistogramBin,
  HistogramEncoding,
  HistogramSeriesOption,
  RadarSeriesOption,
  RangeAreaSeriesOption,
  RangeBarEncoding,
  RangeBarSeriesOption,
  RangeEncoding,
  RangePointData,
  ScatterData,
  ScatterEncoding,
  ScatterSeriesOption,
  ScatterStyle,
  Plugin,
  PointData,
  RasterExportOptions,
  Registration,
  RegistrationKind,
  ResetPatch,
  Selector,
  SeriesOption,
  SeriesPatch,
  ShorthandOptions,
  StepPosition,
  StreamInput,
  StreamItem,
  StreamOptions,
  SvgExportOptions,
  ThemeOptions,
  ThemeRegistration,
  ThemeTokens,
  TooltipContext,
  TooltipOptions,
  Unsubscribe,
  Usable,
  WaterfallEncoding,
  WaterfallItem,
  WaterfallSeriesOption,
  WaterfallStyle,
  BrushEvent,
  ZoomEvent,
  ZoomRange,
  ZoomRanges,
} from '../api/ordinate-api.js';
