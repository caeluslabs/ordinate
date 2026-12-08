// Public entry for `@caeluslabs/ordinate`.
// Runtime bindings are statically typed against `./api/ordinate-api.d.ts` so any drift between
// the implementation and the normative v0.4 contract fails `pnpm typecheck`, and internal-only
// constructor parameters (such as `ChartServices`) never leak into public `.d.ts` files.
import type {
  Chart as ChartContract,
  OrdinateError as OrdinateErrorContract,
  defineOptions as defineOptionsContract,
  token as tokenContract,
} from './api/ordinate-api.js';
import { Chart as InternalChart, defineOptions as internalDefineOptions } from './chart/chart.js';
import { OrdinateError as InternalOrdinateError } from './diagnostics/errors.js';
import { token as internalToken } from './theme/theme.js';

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
  PointData,
  RasterExportOptions,
  ResetPatch,
  Selector,
  SeriesOption,
  SeriesPatch,
  ShorthandOptions,
  StepPosition,
  SvgExportOptions,
  ThemeOptions,
  ThemeTokens,
  TooltipContext,
  TooltipOptions,
  Unsubscribe,
} from './api/ordinate-api.js';
