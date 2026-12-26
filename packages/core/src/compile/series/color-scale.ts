import { invalidOption } from '../../diagnostics/errors.js';
import { isPlainObject } from '../../normalize/option-object.js';
import { isFiniteNum } from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import type { TextMeasurer } from '../../text/measurer.js';
import type { SeriesNormalizer } from '../series-compiler.js';
import { round } from '../series-compiler.js';
import { LABEL_FONT, middleTextNode } from './helpers.js';

/** Shared `normalizeAppearance` requiring at least two colors for static color-scale series. */
export function staticColorScaleAppearance(
  label: string,
): NonNullable<SeriesNormalizer['normalizeAppearance']> {
  const msg = `${label} needs at least two colors`;
  return (theme, palette) => {
    if (palette && palette.length < 2) invalidOption(msg, 'palette');
    if (isPlainObject(theme) && Array.isArray(theme['palette']) && theme['palette'].length < 2) {
      invalidOption(msg, 'theme.palette');
    }
    return { theme, palette };
  };
}

/** Shared `initChart` for static top/bottom color-scale legend series (`calendar`, `map`). */
export function staticColorScaleInit(
  type: string,
  label: string,
  checkOnlyType = true,
): NonNullable<SeriesNormalizer['initChart']> {
  return ({ input, legend, tooltip, types }): { readonly legend: false | 'top' | 'bottom' } => {
    if (!checkOnlyType || types?.every((t) => t === type)) {
      if (input['axes'] !== undefined) invalidOption(`${label} does not support axes`, 'axes');
      if (tooltip.trigger === 'axis')
        invalidOption(`${label} uses item tooltips`, 'tooltip.trigger');
      if (legend.position === 'left' || legend.position === 'right') {
        invalidOption('Use top or bottom', 'legend.position');
      }
      const rawLeg = isPlainObject(input['legend']) ? input['legend'] : {};
      if (rawLeg['interactive'] === true) {
        invalidOption('Color scale is static', 'legend.interactive');
      }
      return {
        legend:
          legend.enabled !== false &&
          ((rawLeg['position'] as 'top' | 'bottom' | undefined) ?? 'bottom'),
      };
    }
    return { legend: false };
  };
}

/** Map a numeric value onto a discrete palette ramp; constant range uses the last color. */
export function rampColor(
  value: number | null,
  min: number,
  max: number,
  colors: readonly string[],
  missing: string,
): string {
  if (value === null || !isFiniteNum(value) || min > max) return missing;
  if (min === max) return colors[colors.length - 1]!;
  const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return colors[Math.min(colors.length - 1, Math.floor(ratio * colors.length))]!;
}

/** Render a horizontal static swatch legend for `heatmap`, `calendar`, and `map`. */
export function pushColorScaleLegend(
  nodes: SceneNode[],
  cfg: {
    readonly plot: { readonly x: number; readonly width: number };
    readonly y: number;
    readonly min: number;
    readonly max: number;
    readonly colors: readonly string[];
    readonly textColor: string;
    readonly measurer: TextMeasurer;
    readonly formatValue?: (n: number) => string;
    readonly roundRects?: boolean;
  },
): void {
  const {
    plot,
    y,
    min,
    max,
    colors,
    textColor,
    measurer,
    formatValue = String,
    roundRects = true,
  } = cfg;
  const center = plot.x + plot.width / 2;
  const label = (text: string, x: number, anchor: 'middle' | 'end' | 'start' = 'middle') =>
    nodes.push(middleTextNode(text, x, y, textColor, anchor));
  if (min > max) {
    label('No data', center);
    return;
  }
  const ramp = min === max ? [colors[colors.length - 1]!] : colors;
  const lo = formatValue(min);
  const hi = min === max ? '' : formatValue(max);
  const w = (t: string) => measurer.measure(t, LABEL_FONT).width;
  const step = Math.min(22, (plot.width - w(lo) - w(hi) - 16) / ramp.length);
  if (step <= 0) return;
  const start = center - (step * ramp.length + w(hi) - w(lo)) / 2;
  const r = roundRects ? round : (n: number) => n;
  label(lo, start - 6, 'end');
  ramp.forEach((fill, i) =>
    nodes.push({
      kind: 'rect',
      x: r(start + i * step),
      y: r(y - 5),
      width: r(step),
      height: 10,
      style: { fill },
    }),
  );
  if (hi) label(hi, start + step * ramp.length + 6, 'start');
}
