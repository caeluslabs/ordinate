import type {
  BoxplotStyle,
  CandlestickStyle,
  GaugeStyle,
  WaterfallStyle,
} from '../../api/ordinate-api.js';
import { resolveColor } from '../../theme/theme.js';
import type { SeriesCompilerContext } from '../series-compiler.js';

type Styles = BoxplotStyle & CandlestickStyle & GaugeStyle & WaterfallStyle;

/** Resolve chart-specific color channels with the same diagnostic paths as fill/stroke. */
export function styleColor(
  { series, theme, seriesIndex }: SeriesCompilerContext,
  key: Extract<keyof Styles, `${string}Color`>,
  fallback: string,
) {
  const color = (series.style as Styles | undefined)?.[key];
  return color === undefined
    ? fallback
    : resolveColor(color, theme.tokens, `series[${seriesIndex}].style.${key}`);
}
