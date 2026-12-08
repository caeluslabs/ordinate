// Public entry (pre-alpha). `Chart`, `defineOptions`, `token`, and `OrdinateError` have runtime
// implementations on the unstable `@caeluslabs/ordinate/internal` entry, kept off the public
// entry until `0.1.0`. Re-exported as pure type aliases so bundled `.d.ts` emits no value bindings
// for an empty runtime module (accidental value imports fail at compile time).
import type {
  Chart as ChartContract,
  OrdinateError as OrdinateErrorContract,
} from './api/ordinate-api.js';

export type Chart<Row = never, A extends string = never, I extends string = string> = ChartContract<
  Row,
  A,
  I
>;
export type OrdinateError = OrdinateErrorContract;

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
