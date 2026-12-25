import { numericPrecision, createValueFormatter, formatValue } from './format.js';
export { createValueFormatter, formatValue } from './format.js';
import type { AxisOptions, Format } from '../api/ordinate-api.js';
import type { DataEngineResult, InferredAxis } from '../data/types.js';
import type { CanonicalOptions } from '../normalize/types.js';
import { logTicks, niceLogDomain } from '../scales/log.js';
import { niceDomain, niceTicks } from '../scales/ticks.js';
import { niceTimeDomain, timeTicks } from '../scales/time.js';
import { containsPoint } from '../scene/bounds.js';
import { truncateLabel, type TextFont, type TextMeasurer } from '../text/measurer.js';
import { horizontalAxis } from './position.js';
import { legendScope, pieLegendId } from './legend.js';
import type {
  AxisLayout,
  ChartLayout,
  LayoutAxisInput,
  LayoutInput,
  LayoutLegendInput,
  LayoutTypography,
  LegendItemLayout,
  LegendLayout,
  Padding,
  Rect,
  ResolvedAxisMeta,
  ResolvedAxisTicks,
  TitleLayout,
} from './types.js';

export type { ResolvedAxisMeta, ResolvedAxisTicks } from './types.js';

export { pieLegendId } from './legend.js';

const DEFAULT_FONT = 'Inter, system-ui, sans-serif';
const GAP = 8;
const TICK_GAP = 8;
const SWATCH_SIZE = 10;
const SWATCH_GAP = 6;
const LEGEND_ITEM_GAP = 14;
const LEGEND_ROW_GAP = 6;

// Left/top advance inward, right/bottom retreat. Return the band's low edge.
function reserve(box: MutablePadding, side: keyof Padding, size: number) {
  const start = box[side];
  const forward = side === 'left' || side === 'top';
  box[side] += forward ? size : -size;
  return forward ? start : box[side];
}
type MutablePadding = { -readonly [K in keyof Padding]-?: number };

function alignX(box: Rect, align: 'left' | 'center' | 'right'): number {
  if (align === 'center') return box.x + box.width / 2;
  if (align === 'right') return box.x + box.width;
  return box.x;
}

/** Returns the legend item under `(x, y)` (with small pointer padding), or `null`. */
export function hitTestLegend(
  layout: ChartLayout | null,
  x: number,
  y: number,
  pad = 2,
): LegendItemLayout | null {
  return layout?.legend?.items.find((item) => containsPoint(item, x, y, pad)) ?? null;
}

function layoutLegend(
  input: LayoutLegendInput,
  box: { left: number; top: number; right: number; bottom: number },
  font: TextFont,
  measurer: TextMeasurer,
): LegendLayout | undefined {
  const { items, ids, position, scope } = input;
  if (items.length === 0) return undefined;
  const horizontal = horizontalAxis(position);
  const availWidth = Math.max(0, box.right - box.left);
  // Lay out relative to the legend origin. Only bottom and right placement
  // require its full size, so translate once after measuring all items.
  let rowWidth = 0,
    rowHeight = 0,
    top = 0,
    width = horizontal ? availWidth : 0;
  const placed = items.map((label, i) => {
    const size = measurer.measure(label, font);
    const id = ids?.[i];
    const w = SWATCH_SIZE + SWATCH_GAP + size.width;
    const height = Math.max(SWATCH_SIZE, size.height);
    if (i && (!horizontal || rowWidth + LEGEND_ITEM_GAP + w > availWidth)) {
      top += rowHeight + LEGEND_ROW_GAP;
      rowWidth = rowHeight = 0;
    }
    const x = rowWidth ? rowWidth + LEGEND_ITEM_GAP : 0;
    rowWidth = x + w;
    rowHeight = Math.max(rowHeight, height);
    if (!horizontal) width = Math.max(width, rowWidth);
    return { x, y: top, ...(id !== undefined && { id }), label, width: w, height };
  });
  if (!horizontal && availWidth < 340 && width > availWidth * 0.35) {
    return layoutLegend({ ...input, position: 'bottom' }, box, font, measurer);
  }
  const height = top + rowHeight;
  const x = position === 'right' ? box.right - width : box.left;
  const y = position === 'bottom' ? box.bottom - height : box.top;
  reserve(box, position, (horizontal ? height : width) + GAP);

  for (const item of placed) {
    item.x += x;
    item.y += y;
  }
  return {
    position,
    ...(scope && { scope }),
    box: { x, y, width, height },
    items: placed,
  };
}

/**
 * Pure box layout engine: reserves space for title, subtitle, legend, and axes using
 * an injected `TextMeasurer` (no DOM access) and returns the remaining `plot` rectangle.
 */
export function computeLayout(input: LayoutInput, measurer: TextMeasurer): ChartLayout {
  const { padding, typography: type } = input;
  const pad = (side: keyof Padding) =>
    typeof padding === 'number' ? padding : (padding?.[side] ?? 16);
  const family = type?.fontFamily ?? DEFAULT_FONT;
  const tickFont = { family, size: type?.tickSize ?? 11 };
  const axisTitleFont = { family, size: type?.axisTitleSize ?? 12, weight: 500 };
  const left = pad('left'),
    top = pad('top');
  const box = {
    left,
    top,
    right: Math.max(left, input.width - pad('right')),
    bottom: Math.max(top, input.height - pad('bottom')),
  };

  const placeTitle = (
    item: LayoutInput['title'],
    font: TextFont,
    gap: number,
  ): TitleLayout | undefined => {
    if (!item) return undefined;
    const avail = Math.max(0, box.right - box.left);
    const text = truncateLabel(item.text, avail, font, measurer);
    const height = measurer.measure(text, font).height;
    const rect = { x: box.left, y: box.top, width: avail, height };
    box.top += height + gap;
    return {
      text,
      align: item.align,
      x: alignX(rect, item.align),
      y: rect.y + rect.height / 2,
      box: rect,
    };
  };
  const title = placeTitle(
    input.title,
    { family, size: type?.titleSize ?? 16, weight: 600 },
    input.subtitle ? 4 : GAP,
  );
  const subtitle = placeTitle(input.subtitle, { family, size: type?.subtitleSize ?? 12 }, GAP);

  const legend = input.legend
    ? layoutLegend(input.legend, box, { family, size: type?.legendSize ?? 12 }, measurer)
    : undefined;

  const sliderY =
    input.sliderHeight && input.sliderHeight > 0
      ? reserve(box, 'bottom', input.sliderHeight + GAP) + GAP
      : undefined;

  // Reserve axis bands around the plot area (multiple axes per side stack outward cleanly).
  const pendingAxes = (input.axes ?? []).map(({ id, position, labels, title }) => {
    let maxW = 0;
    let maxH = 0;
    if (measurer.measureMax && labels.length > 2000) {
      const size = measurer.measureMax(labels, tickFont);
      maxW = size.width;
      maxH = size.height;
    } else {
      for (const label of labels) {
        const s = measurer.measure(label, tickFont);
        if (s.width > maxW) maxW = s.width;
        if (s.height > maxH) maxH = s.height;
      }
    }
    const titleH = title ? measurer.measure(title, axisTitleFont).height : 0;
    const vert = !horizontalAxis(position);
    const capW = Math.max(48, Math.floor(input.width * 0.38));
    if (vert && maxW > capW) maxW = capW;
    const thickness = (vert ? maxW : maxH) + TICK_GAP + (titleH > 0 ? titleH + GAP / 2 : 0);
    const offset = reserve(box, position, thickness);
    return { id, position, vert, offset, thickness, maxW, maxH, titleH };
  });

  const plot: Rect = {
    x: box.left,
    y: box.top,
    width: Math.max(0, box.right - box.left),
    height: Math.max(0, box.bottom - box.top),
  };

  // Finalize axis boxes aligned to the resolved plot rectangle.
  const axes = new Map<string, AxisLayout>();
  for (const { id, position, vert, offset, thickness, maxW, maxH, titleH } of pendingAxes) {
    const rect = vert
      ? { x: offset, y: plot.y, width: thickness, height: plot.height }
      : { x: plot.x, y: offset, width: plot.width, height: thickness };
    const edge =
      position === 'left' || position === 'top'
        ? offset + titleH / 2
        : offset + thickness - titleH / 2;
    axes.set(id, {
      id,
      position,
      box: rect,
      maxLabelWidth: maxW,
      maxLabelHeight: maxH,
      ...(titleH > 0 && {
        titlePos: {
          x: vert ? edge : plot.x + plot.width / 2,
          y: vert ? plot.y + plot.height / 2 : edge,
          rotated: vert,
        },
      }),
    });
  }

  return {
    width: input.width,
    height: input.height,
    ...(title !== undefined && { title }),
    ...(subtitle !== undefined && { subtitle }),
    ...(legend !== undefined && { legend }),
    ...(sliderY !== undefined &&
      input.sliderHeight !== undefined && {
        slider: { x: plot.x, y: sliderY, width: plot.width, height: input.sliderHeight },
      }),
    axes,
    plot,
  };
}

/**
 * Selects a consistent axis-wide numeric formatter when no explicit `axis.format` is supplied:
 * switches extreme magnitudes (`< 1e-4` or `>= 1e9`) to scientific notation (keeping `0` as `'0'`)
 * and increases decimal precision when tick spacing is finer than default `Intl.NumberFormat` rounding.
 */
export function resolveAxisFormat(
  resolved: ResolvedAxisTicks,
  explicit: Format | undefined,
  locale?: string,
): Format | undefined {
  if (explicit !== undefined || (resolved.kind !== 'linear' && resolved.kind !== 'log')) {
    return explicit;
  }
  const sorted = resolved.ticks.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return;
  const first = sorted[0]!,
    last = sorted[sorted.length - 1]!;
  const maxAbs = Math.max(Math.abs(first), Math.abs(last));
  if (!maxAbs || (resolved.kind === 'log' && sorted.length >= 2 && last / first >= 10)) return;
  let minStep = Infinity;
  for (let i = 1; i < sorted.length; i++) {
    const diff = sorted[i]! - sorted[i - 1]!;
    if (diff > 0 && diff < minStep) minStep = diff;
  }

  const precision = numericPrecision(maxAbs, minStep);
  if (!precision) return;
  const formatter = new Intl.NumberFormat(locale, precision);
  return (v: unknown) =>
    typeof v === 'number' && v !== 0 && Number.isFinite(v)
      ? formatter.format(v)
      : formatValue(v, undefined, locale);
}

/** Shared axis domain/tick calculation applying explicit `min`/`max` overrides over nice bounds. */
export function resolveAxisTicks(
  inferred: InferredAxis,
  cfg: AxisOptions | undefined,
  tickCount: number,
): ResolvedAxisTicks {
  if (inferred.type === 'category') {
    return { kind: 'category', ticks: [...(inferred.categories ?? [])] };
  }
  if (inferred.type === 'time') {
    const [d0, d1] = inferred.timeDomain ?? [new Date(0), new Date(0)];
    const [n0, n1] = niceTimeDomain(d0, d1, tickCount);
    const lo = cfg?.min !== undefined ? new Date(cfg.min) : n0;
    const hi = cfg?.max !== undefined ? new Date(cfg.max) : n1;
    return { kind: 'time', domain: [lo, hi], ticks: timeTicks(lo, hi, tickCount) };
  }
  const log = inferred.type === 'log';
  const [a, b] = inferred.domain ?? (log ? [1, 10] : [0, 1]);
  const [n0, n1] = log ? niceLogDomain(a, b) : niceDomain(a, b, tickCount);
  const lo = typeof cfg?.min === 'number' ? cfg.min : n0;
  const hi = typeof cfg?.max === 'number' ? cfg.max : n1;
  return {
    kind: log ? 'log' : 'linear',
    domain: [lo, hi],
    ticks: (log ? logTicks : niceTicks)(lo, hi, tickCount),
  };
}

/**
 * Convenience bridge from `CanonicalOptions` + `DataEngineResult` into `computeLayout`.
 * Resolves axis positions, formatted tick labels, and `'auto'` legend visibility.
 */
export function layoutChart(
  options: CanonicalOptions,
  data: DataEngineResult,
  config: {
    readonly width: number;
    readonly height: number;
    readonly measurer: TextMeasurer;
    readonly padding?: number | Padding;
    readonly typography?: LayoutTypography;
    readonly targetTicks?: number;
  },
): ChartLayout {
  const tickCount = config.targetTicks ?? 5;
  const { series, legend: settings } = options;
  const axisInputs: LayoutAxisInput[] = [];
  const resolvedAxes = new Map<string, ResolvedAxisMeta>();
  const axisFormats = new Map<string, Format | undefined>();
  const formatTick = createValueFormatter(options.locale);

  for (const [id, inferred] of data.axes) {
    const cfg = options.axes[id];
    const defaultPos: 'left' | 'right' | 'top' | 'bottom' = id.startsWith('x')
      ? 'bottom'
      : id === 'y'
        ? 'left'
        : 'right';
    const position = cfg?.position ?? defaultPos;

    const resolved = resolveAxisTicks(inferred, cfg, tickCount);
    const axisFmt = resolveAxisFormat(resolved, cfg?.format, options.locale);
    const labels = resolved.ticks.map((t) => formatTick(t, axisFmt));
    resolvedAxes.set(id, { ticks: resolved, format: axisFmt, labels });
    axisFormats.set(id, axisFmt);

    axisInputs.push({
      id,
      position,
      labels,
      ...(cfg?.title !== undefined && { title: cfg.title }),
    });
  }

  let legend: LayoutLegendInput | undefined;
  if (
    settings.enabled !== false &&
    series[0].type !== 'heatmap' &&
    series[0].type !== 'calendar' &&
    series[0].type !== 'gantt' &&
    series[0].type !== 'map' &&
    series[0].type !== 'parallel' &&
    series[0].type !== 'network' &&
    series[0].type !== 'chord' &&
    series[0].type !== 'timeline' &&
    series[0].type !== 'radialBar' &&
    series[0].type !== 'waffle' &&
    series[0].type !== 'streamgraph' &&
    series[0].type !== 'marimekko' &&
    series[0].type !== 'venn' &&
    !series.every((s) => s.type === 'contour')
  ) {
    const scope = legendScope(options);
    const items: string[] = [],
      ids: string[] = [];
    if (scope === 'slices') {
      for (const { id, spec } of series) {
        if (spec.type !== 'pie') continue;
        const table = data.tables.get(id);
        table?.rows.forEach((row, i) => {
          items.push(String(row[spec.encode.name] ?? ''));
          ids.push(pieLegendId(id, table.keys[i] ?? i));
        });
      }
    } else if (
      settings.enabled === true ||
      series.filter((s) => s.name !== undefined || s.explicitId).length > 1
    ) {
      for (const { id, name } of series) {
        items.push(name ?? id);
        ids.push(id);
      }
    }
    legend = { position: settings.position, scope, items, ids };
  }

  const hasSlider =
    options.zoom.enabled &&
    options.zoom.slider !== undefined &&
    (options.zoom.axes ?? []).some((id) => {
      const inferred = data.axes.get(id);
      if (!inferred || inferred.type === 'category') return false;
      const pos = options.axes[id]?.position ?? (id.startsWith('x') ? 'bottom' : 'left');
      return horizontalAxis(pos);
    });

  return {
    ...computeLayout(
      {
        ...config,
        ...(options.title && { title: options.title }),
        ...(options.subtitle && { subtitle: options.subtitle }),
        axes: axisInputs,
        ...(legend && { legend }),
        ...(hasSlider && options.zoom.slider && { sliderHeight: options.zoom.slider.height }),
      },
      config.measurer,
    ),
    targetTicks: tickCount,
    resolvedAxes,
    axisFormats,
  };
}

/** Resolves effective value formatters for all inferred axes (used by tooltip and a11y). */
export function resolveAxisFormatMap(
  options: CanonicalOptions,
  data: DataEngineResult,
): Map<string, Format | undefined> {
  const formats = new Map<string, Format | undefined>();
  for (const [id, inferred] of data.axes) {
    const cfg = options.axes[id];
    formats.set(
      id,
      resolveAxisFormat(resolveAxisTicks(inferred, cfg, 5), cfg?.format, options.locale),
    );
  }
  return formats;
}
