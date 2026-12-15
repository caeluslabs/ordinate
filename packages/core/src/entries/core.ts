// Minimal core entry `@caelushq/ordinate/core` without bundled chart types/components/renderers.
import type {
  Chart as ChartContract,
  OrdinateError as OrdinateErrorContract,
  defineOptions as defineOptionsContract,
  token as tokenContract,
} from '../api/ordinate-api.js';
import { Chart as InternalChart, defineOptions as internalDefineOptions } from '../chart/chart.js';
import { OrdinateError as InternalOrdinateError } from '../diagnostics/errors.js';
import { token as internalToken } from '../theme/theme.js';

export const Chart: typeof ChartContract = InternalChart;
export type Chart<Row = never, A extends string = never, I extends string = string> = ChartContract<
  Row,
  A,
  I
>;

export const OrdinateError: typeof OrdinateErrorContract = InternalOrdinateError;
export type OrdinateError = OrdinateErrorContract;

export const defineOptions: typeof defineOptionsContract = internalDefineOptions;
export const token: typeof tokenContract = internalToken;

export type {
  AnimationOptions,
  AnimationPhase,
  AxisBinding,
  AxisOptions,
  AxisRef,
  AxisType,
  BarSeriesOption,
  BarStyle,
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
  Datum,
  Easing,
  ErrorCode,
  EventMap,
  Field,
  Format,
  FullOptions,
  GraphicStyle,
  InitOptions,
  Key,
  LegendOptions,
  LineSeriesOption,
  LineStyle,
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
} from '../api/ordinate-api.js';
