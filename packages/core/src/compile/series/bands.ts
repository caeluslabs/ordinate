import { categoryKey } from '../../data/category.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { checkEnum, fail, joinPath, words } from '../../normalize/validate.js';
import {
  mapCoord,
  type BuiltAxisScale,
  type SeriesCompilerContext,
  type SeriesNormalizer,
  type SeriesNormalizeContext,
} from '../series-compiler.js';

type BandSeries =
  | 'bar'
  | 'rangeBar'
  | 'waterfall'
  | 'boxplot'
  | 'candlestick'
  | 'ohlc'
  | 'errorBar'
  | 'violin'
  | 'dumbbell';

/** A chart state is scoped to a single series family. Stacks occupy their own slots. */
export function bandNormalizer(
  type: BandSeries,
  options: Omit<SeriesNormalizer, 'extraKeys'>,
): SeriesNormalizer {
  const keys =
    type === 'candlestick' || type === 'ohlc'
      ? ''
      : type === 'bar'
        ? ' orientation stack stackMode'
        : type === 'violin'
          ? ' orientation bandwidth'
          : ' orientation';
  return {
    extraKeys: words('color style encode axis' + keys),
    cartesian: true,
    initChart: () => new Map<string, number>(),
    parseSeries: (ctx) => parseBand(ctx, type),
    finalizeSeries: finalizeGroup,
    ...options,
  };
}

function parseBand(
  { raw, path, axes, axis, stack, chartState }: SeriesNormalizeContext,
  type: BandSeries,
) {
  const orientation =
    raw['orientation'] === undefined
      ? type === 'dumbbell'
        ? 'horizontal'
        : 'vertical'
      : checkEnum(
          raw['orientation'],
          ['vertical', 'horizontal'],
          'orientation',
          joinPath(path, 'orientation'),
        );
  const valueAxis = orientation === 'horizontal' ? axis!.x : axis!.y;
  const scale = axes[valueAxis]?.type;
  if (
    type === 'boxplot' ||
    type === 'candlestick' ||
    type === 'ohlc' ||
    type === 'errorBar' ||
    type === 'violin' ||
    type === 'dumbbell'
  ) {
    if (scale === 'category' || scale === 'time')
      invalidOption(
        `${
          type === 'boxplot'
            ? 'Boxplot'
            : type === 'candlestick'
              ? 'Candlestick'
              : type === 'ohlc'
                ? 'OHLC'
                : type === 'errorBar'
                  ? 'Error bar'
                  : type === 'violin'
                    ? 'Violin'
                    : 'Dumbbell'
        } values require linear or log axes`,
        `axes.${valueAxis}.type`,
      );
  } else if (scale === 'log')
    fail('unsupported', `Log scale is not supported for '${type}' series`, joinPath(path, 'axis'));
  if (stack === undefined) {
    const groups = chartState as Map<string, number>;
    const key = `${orientation}:${axis!.x}:${axis!.y}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  if (type === 'candlestick' || type === 'ohlc') return {};
  return {
    specFields: { orientation },
    ...(type === 'bar' &&
      orientation === 'horizontal' && { numericEncode: { x: '__value', y: '__category' } }),
  };
}
const finalizeGroup: NonNullable<SeriesNormalizer['finalizeSeries']> = (
  { spec, base },
  chartState,
) => {
  if ('stack' in spec && spec.stack !== undefined) return;
  const orientation = 'orientation' in spec ? spec.orientation : 'vertical';
  const key = `${orientation}:${base.axis!.x}:${base.axis!.y}`;
  if (((chartState as Map<string, number>).get(key) ?? 0) > 1)
    return { spec: { ...spec, grouped: true } as SeriesSpec };
};

/** Use the narrowest positive separation on continuous axes, ignoring duplicate centers. */
export function spacedBand(
  axis: BuiltAxisScale,
  read: (i: number) => unknown,
  len: number,
  span: number,
  candle = false,
) {
  const coords: number[] = [];
  for (let i = 0; i < len; i++) {
    const c = mapCoord(axis, read(i));
    if (c !== undefined) coords.push(c);
  }
  coords.sort((a, b) => a - b);
  let gap = Infinity;
  for (let i = 1; i < coords.length; i++) {
    const d = coords[i]! - coords[i - 1]!;
    if (d > 0 && d < gap) gap = d;
  }
  return Number.isFinite(gap)
    ? Math.max(candle ? 2 : 4, Math.min(gap * 0.7, candle ? 36 : 48))
    : Math.max(candle ? 4 : 8, Math.min(candle ? 24 : 36, span * (candle ? 0.2 : 0.25)));
}

export function bandSlot(
  { series, adjustments, table, plot }: SeriesCompilerContext,
  axis: BuiltAxisScale,
  horiz: boolean,
  categoryField: string,
  spacing?: typeof spacedBand,
) {
  const len = table.rawData.length;
  const read = table.col(categoryField);
  const span = horiz ? plot.height : plot.width;
  const width =
    axis.kind === 'band'
      ? axis.scale.bandwidth
      : spacing
        ? spacing(axis, read, len, span, series.type === 'candlestick' || series.type === 'ohlc')
        : Math.max(4, (span / Math.max(1, len)) * 0.65);
  const dodge =
    'stack' in series.spec && series.spec.stack
      ? undefined
      : adjustments.dodgeBySeries.get(series.id);
  const count = dodge?.count ?? 1;
  const gap = count > 1 ? 2 : 0;
  const thickness = Math.max(1, (width - gap * (count - 1)) / count);
  const offset = (dodge?.index ?? 0) * (thickness + gap);
  return {
    len,
    thickness,
    read,
    position(index: number, key?: string) {
      const coord =
        axis.kind === 'band'
          ? axis.scale(key ?? categoryKey(read(index)))
          : mapCoord(axis, read(index));
      if (coord !== undefined) return (axis.kind === 'band' ? coord : coord - width / 2) + offset;
    },
  };
}
