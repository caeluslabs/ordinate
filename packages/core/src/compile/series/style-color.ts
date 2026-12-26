import type {
  BoxplotStyle,
  BulletStyle,
  CandlestickStyle,
  ContourStyle,
  DumbbellStyle,
  GanttStyle,
  GaugeStyle,
  HexbinStyle,
  NetworkStyle,
  ParallelStyle,
  RadialBarStyle,
  TimelineStyle,
  ViolinStyle,
  WaffleStyle,
  WaterfallStyle,
} from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import { checkArray, checkColor } from '../../normalize/validate.js';
import { resolveColor } from '../../theme/theme.js';
import type { SeriesCompilerContext } from '../series-compiler.js';

type Styles = BoxplotStyle &
  BulletStyle &
  CandlestickStyle &
  ContourStyle &
  DumbbellStyle &
  GanttStyle &
  GaugeStyle &
  HexbinStyle &
  NetworkStyle &
  ParallelStyle &
  RadialBarStyle &
  TimelineStyle &
  ViolinStyle &
  WaffleStyle &
  WaterfallStyle;

type ColorKey = Extract<keyof Styles, `${string}Color`>;
type ColorListKey = Extract<keyof Styles, 'rangeColors' | 'colorRange'>;

/** Resolve chart-specific color channels with the same diagnostic paths as fill/stroke. */
export function styleColor(ctx: SeriesCompilerContext, key: ColorKey, fallback: string): string;
export function styleColor(
  ctx: SeriesCompilerContext,
  key: ColorKey,
  fallback?: string,
): string | undefined;
export function styleColor(
  { series, theme, seriesIndex }: SeriesCompilerContext,
  key: ColorKey,
  fallback?: string,
): string | undefined {
  const color = (series.style as Styles | undefined)?.[key];
  return color === undefined
    ? fallback
    : resolveColor(color, theme.tokens, `series[${seriesIndex}].style.${key}`);
}

/** Resolve a chart-specific color array channel (e.g. `rangeColors`, `colorRange`). */
export function styleColorList(
  { series, theme, seriesIndex }: SeriesCompilerContext,
  key: ColorListKey,
  fallback: readonly string[],
): readonly string[] {
  const list = (series.style as Styles | undefined)?.[key];
  return list?.length
    ? list.map((c, i) => resolveColor(c, theme.tokens, `series[${seriesIndex}].style.${key}[${i}]`))
    : fallback;
}

/** Build a validator for a non-empty / minimum-length array of color values. */
export function checkColorList(message: string, minLen = 1) {
  return (v: unknown, p: string): string[] => {
    const arr = checkArray(v, p);
    if (arr.length < minLen) invalidOption(message, p);
    return arr.map((c, i) => checkColor(c, `${p}[${i}]`));
  };
}
