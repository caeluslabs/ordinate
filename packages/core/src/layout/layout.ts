import type { AxisOptions, Format } from '../api/ordinate-api.js';
import type { DataEngineResult, InferredAxis } from '../data/types.js';
import type { CanonicalOptions } from '../normalize/types.js';
import { niceDomain, niceTicks } from '../scales/ticks.js';
import { niceTimeDomain, timeTicks } from '../scales/time.js';
import type { TextFont, TextMeasurer } from '../text/measurer.js';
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
  TitleLayout,
} from './types.js';

const DEFAULT_FONT = 'Inter, system-ui, sans-serif';
const GAP = 8;
const TICK_GAP = 8;
const SWATCH_SIZE = 10;
const SWATCH_GAP = 6;
const LEGEND_ITEM_GAP = 14;
const LEGEND_ROW_GAP = 6;

function resolvePadding(padding?: number | Padding): Required<Padding> {
  if (typeof padding === 'number') {
    return { top: padding, right: padding, bottom: padding, left: padding };
  }
  return {
    top: padding?.top ?? 16,
    right: padding?.right ?? 16,
    bottom: padding?.bottom ?? 16,
    left: padding?.left ?? 16,
  };
}

function alignX(box: Rect, align: 'left' | 'center' | 'right'): number {
  if (align === 'center') return box.x + box.width / 2;
  if (align === 'right') return box.x + box.width;
  return box.x;
}

/** Stable legend identifier for a pie/donut slice row. */
export const pieLegendId = (seriesId: string, key: string | number): string =>
  `slice:${seriesId}:${String(key)}`;

/** Returns the legend item under `(x, y)` (with small pointer padding), or `null`. */
export function hitTestLegend(
  layout: ChartLayout | null,
  x: number,
  y: number,
  pad = 2,
): LegendItemLayout | null {
  const items = layout?.legend?.items;
  if (!items) return null;
  for (const item of items) {
    if (
      x >= item.x - pad &&
      x <= item.x + item.width + pad &&
      y >= item.y - pad &&
      y <= item.y + item.height + pad
    ) {
      return item;
    }
  }
  return null;
}

function layoutLegend(
  input: LayoutLegendInput,
  box: { left: number; top: number; right: number; bottom: number },
  font: TextFont,
  measurer: TextMeasurer,
): LegendLayout | undefined {
  if (input.items.length === 0) return undefined;
  const measured = input.items.map((label, i) => {
    const size = measurer.measure(label, font);
    const id = input.ids?.[i];
    return {
      ...(id !== undefined && { id }),
      label,
      width: SWATCH_SIZE + SWATCH_GAP + size.width,
      height: Math.max(SWATCH_SIZE, size.height),
    };
  });

  const horizontal = input.position === 'top' || input.position === 'bottom';
  const availWidth = Math.max(0, box.right - box.left);

  if (horizontal) {
    const rows: { items: typeof measured; width: number; height: number }[] = [];
    let rowItems: typeof measured = [];
    let rowW = 0;
    let rowH = 0;
    for (const item of measured) {
      const nextW = rowItems.length === 0 ? item.width : rowW + LEGEND_ITEM_GAP + item.width;
      if (rowItems.length > 0 && nextW > availWidth) {
        rows.push({ items: rowItems, width: rowW, height: rowH });
        rowItems = [item];
        rowW = item.width;
        rowH = item.height;
      } else {
        rowItems.push(item);
        rowW = nextW;
        rowH = Math.max(rowH, item.height);
      }
    }
    if (rowItems.length > 0) rows.push({ items: rowItems, width: rowW, height: rowH });

    const totalH =
      rows.reduce((sum, r) => sum + r.height, 0) + Math.max(0, rows.length - 1) * LEGEND_ROW_GAP;
    const y0 = input.position === 'top' ? box.top : box.bottom - totalH;
    if (input.position === 'top') box.top += totalH + GAP;
    else box.bottom -= totalH + GAP;

    const placed: LegendItemLayout[] = [];
    let curY = y0;
    for (const r of rows) {
      let curX = box.left;
      for (const item of r.items) {
        placed.push({
          ...(item.id !== undefined && { id: item.id }),
          label: item.label,
          x: curX,
          y: curY,
          width: item.width,
          height: item.height,
        });
        curX += item.width + LEGEND_ITEM_GAP;
      }
      curY += r.height + LEGEND_ROW_GAP;
    }
    return {
      position: input.position,
      box: { x: box.left, y: y0, width: availWidth, height: totalH },
      items: placed,
    };
  }

  // Vertical legend on left or right
  const maxW = measured.reduce((m, item) => Math.max(m, item.width), 0);
  const totalH =
    measured.reduce((sum, item) => sum + item.height, 0) +
    Math.max(0, measured.length - 1) * LEGEND_ROW_GAP;
  const x0 = input.position === 'left' ? box.left : box.right - maxW;
  if (input.position === 'left') box.left += maxW + GAP;
  else box.right -= maxW + GAP;

  const placed: LegendItemLayout[] = [];
  let curY = box.top;
  for (const item of measured) {
    placed.push({
      ...(item.id !== undefined && { id: item.id }),
      label: item.label,
      x: x0,
      y: curY,
      width: item.width,
      height: item.height,
    });
    curY += item.height + LEGEND_ROW_GAP;
  }
  return {
    position: input.position,
    box: { x: x0, y: box.top, width: maxW, height: totalH },
    items: placed,
  };
}

/**
 * Pure box layout engine: reserves space for title, subtitle, legend, and axes using
 * an injected `TextMeasurer` (no DOM access) and returns the remaining `plot` rectangle.
 */
export function computeLayout(input: LayoutInput, measurer: TextMeasurer): ChartLayout {
  const pad = resolvePadding(input.padding);
  const family = input.typography?.fontFamily ?? DEFAULT_FONT;
  const titleFont: TextFont = { family, size: input.typography?.titleSize ?? 16, weight: 600 };
  const subtitleFont: TextFont = { family, size: input.typography?.subtitleSize ?? 12 };
  const axisTitleFont: TextFont = {
    family,
    size: input.typography?.axisTitleSize ?? 12,
    weight: 500,
  };
  const tickFont: TextFont = { family, size: input.typography?.tickSize ?? 11 };
  const legendFont: TextFont = { family, size: input.typography?.legendSize ?? 12 };

  const box = {
    left: pad.left,
    top: pad.top,
    right: Math.max(pad.left, input.width - pad.right),
    bottom: Math.max(pad.top, input.height - pad.bottom),
  };

  let title: TitleLayout | undefined;
  if (input.title) {
    const size = measurer.measure(input.title.text, titleFont);
    const rect: Rect = {
      x: box.left,
      y: box.top,
      width: Math.max(0, box.right - box.left),
      height: size.height,
    };
    title = {
      text: input.title.text,
      align: input.title.align,
      x: alignX(rect, input.title.align),
      y: rect.y + rect.height / 2,
      box: rect,
    };
    box.top += size.height + (input.subtitle ? 4 : GAP);
  }

  let subtitle: TitleLayout | undefined;
  if (input.subtitle) {
    const size = measurer.measure(input.subtitle.text, subtitleFont);
    const rect: Rect = {
      x: box.left,
      y: box.top,
      width: Math.max(0, box.right - box.left),
      height: size.height,
    };
    subtitle = {
      text: input.subtitle.text,
      align: input.subtitle.align,
      x: alignX(rect, input.subtitle.align),
      y: rect.y + rect.height / 2,
      box: rect,
    };
    box.top += size.height + GAP;
  }

  const legend = input.legend ? layoutLegend(input.legend, box, legendFont, measurer) : undefined;

  // Reserve axis bands around the plot area (multiple axes per side stack outward cleanly).
  interface PendingAxis {
    readonly axis: LayoutAxisInput;
    readonly thickness: number;
    readonly offset: number;
    readonly maxLabelWidth: number;
    readonly maxLabelHeight: number;
    readonly titleHeight: number;
  }

  const pendingAxes: PendingAxis[] = [];
  for (const axis of input.axes ?? []) {
    let maxW = 0;
    let maxH = 0;
    for (const label of axis.labels) {
      const s = measurer.measure(label, tickFont);
      if (s.width > maxW) maxW = s.width;
      if (s.height > maxH) maxH = s.height;
    }
    const titleH = axis.title ? measurer.measure(axis.title, axisTitleFont).height : 0;
    const isVert = axis.position === 'left' || axis.position === 'right';
    const thickness = (isVert ? maxW : maxH) + TICK_GAP + (titleH > 0 ? titleH + GAP / 2 : 0);

    let offset: number;
    if (axis.position === 'left') {
      offset = box.left;
      box.left += thickness;
    } else if (axis.position === 'right') {
      box.right -= thickness;
      offset = box.right;
    } else if (axis.position === 'top') {
      offset = box.top;
      box.top += thickness;
    } else {
      box.bottom -= thickness;
      offset = box.bottom;
    }
    pendingAxes.push({
      axis,
      thickness,
      offset,
      maxLabelWidth: maxW,
      maxLabelHeight: maxH,
      titleHeight: titleH,
    });
  }

  const plot: Rect = {
    x: box.left,
    y: box.top,
    width: Math.max(0, box.right - box.left),
    height: Math.max(0, box.bottom - box.top),
  };

  // Finalize axis boxes aligned to the resolved plot rectangle.
  const axes = new Map<string, AxisLayout>();
  for (const p of pendingAxes) {
    const pos = p.axis.position;
    let rect: Rect;
    let titlePos: AxisLayout['titlePos'];

    if (pos === 'left') {
      rect = { x: p.offset, y: plot.y, width: p.thickness, height: plot.height };
      if (p.titleHeight > 0) {
        titlePos = { x: rect.x + p.titleHeight / 2, y: plot.y + plot.height / 2, rotated: true };
      }
    } else if (pos === 'right') {
      rect = { x: p.offset, y: plot.y, width: p.thickness, height: plot.height };
      if (p.titleHeight > 0) {
        titlePos = {
          x: rect.x + rect.width - p.titleHeight / 2,
          y: plot.y + plot.height / 2,
          rotated: true,
        };
      }
    } else if (pos === 'top') {
      rect = { x: plot.x, y: p.offset, width: plot.width, height: p.thickness };
      if (p.titleHeight > 0) {
        titlePos = { x: plot.x + plot.width / 2, y: rect.y + p.titleHeight / 2, rotated: false };
      }
    } else {
      rect = { x: plot.x, y: p.offset, width: plot.width, height: p.thickness };
      if (p.titleHeight > 0) {
        titlePos = {
          x: plot.x + plot.width / 2,
          y: rect.y + rect.height - p.titleHeight / 2,
          rotated: false,
        };
      }
    }

    axes.set(p.axis.id, {
      id: p.axis.id,
      position: pos,
      box: rect,
      ...(titlePos !== undefined && { titlePos }),
      maxLabelWidth: p.maxLabelWidth,
      maxLabelHeight: p.maxLabelHeight,
    });
  }

  return {
    width: input.width,
    height: input.height,
    ...(title !== undefined && { title }),
    ...(subtitle !== undefined && { subtitle }),
    ...(legend !== undefined && { legend }),
    axes,
    plot,
  };
}

const SCI_LOWER = 1e-4;
const SCI_UPPER = 1e9;

const FORMAT_CACHE_LIMIT = 32;

interface FormatCache {
  readonly numbers: Map<string, Intl.NumberFormat>;
  readonly dates: Map<string, Intl.DateTimeFormat>;
}

// Only cache ordinary data options. Accessors, inherited/custom objects and values
// requiring coercion use native Intl directly so their observable semantics stay intact.
function formatCacheKey(options: object | undefined): string | undefined {
  if (options === undefined) return '[]';
  const proto = Object.getPrototypeOf(options);
  if (proto !== Object.prototype && proto !== null) return undefined;
  const entries: [string, string | number | boolean | null][] = [];
  for (const key of Object.getOwnPropertyNames(options).sort()) {
    const descriptor = Object.getOwnPropertyDescriptor(options, key)!;
    if (!('value' in descriptor)) return undefined;
    const value: unknown = descriptor.value;
    if (value === undefined) continue;
    if (
      value !== null &&
      typeof value !== 'string' &&
      typeof value !== 'boolean' &&
      !(typeof value === 'number' && Number.isFinite(value))
    ) {
      return undefined;
    }
    entries.push([key, value]);
  }
  return JSON.stringify(entries);
}

function cachedFormatter<T>(
  cache: Map<string, T> | undefined,
  options: object | undefined,
  create: () => T,
): T {
  const key = cache ? formatCacheKey(options) : undefined;
  if (!cache || key === undefined) return create();
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const formatter = create();
  if (cache.size >= FORMAT_CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, formatter);
  return formatter;
}

/** One formatting pass owns a bounded cache for a fixed locale. */
export function createValueFormatter(locale?: string) {
  const cache: FormatCache = { numbers: new Map(), dates: new Map() };
  return (value: unknown, format: Format | undefined): string =>
    formatValue(value, format, locale, cache);
}

/** Formats axis ticks and tooltip values with `Intl` options or a user callback. */
export function formatValue(
  value: unknown,
  format: Format | undefined,
  locale?: string,
  cache?: FormatCache,
): string {
  if (typeof format === 'function') return format(value);
  if (value instanceof Date) {
    const opts =
      format && typeof format === 'object' && 'date' in format
        ? format.date
        : ({ month: 'short', day: 'numeric' } satisfies Intl.DateTimeFormatOptions);
    return cachedFormatter(cache?.dates, opts, () => new Intl.DateTimeFormat(locale, opts)).format(
      value,
    );
  }
  if (typeof value === 'number') {
    const number = (opts?: Intl.NumberFormatOptions) =>
      cachedFormatter(cache?.numbers, opts, () => new Intl.NumberFormat(locale, opts));
    const num = value === 0 ? 0 : value;
    if (format && typeof format === 'object' && !('date' in format)) {
      return number(format).format(num);
    }
    if (!Number.isFinite(num) || num === 0) {
      return number().format(num);
    }
    const abs = Math.abs(num);
    if (abs >= SCI_UPPER || abs < SCI_LOWER) {
      return number({
        notation: 'scientific',
        maximumSignificantDigits: 6,
      }).format(num);
    }
    if (abs < 1) {
      const maxFrac = Math.min(20, Math.max(3, -Math.floor(Math.log10(abs)) + 2));
      if (maxFrac > 3) {
        return number({ maximumFractionDigits: maxFrac }).format(num);
      }
    }
    return number().format(num);
  }
  return String(value);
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
  if (explicit !== undefined || resolved.kind !== 'linear') return explicit;
  const finite = resolved.ticks.filter((t) => Number.isFinite(t));
  if (finite.length === 0) return undefined;
  let maxAbs = 0;
  for (const t of finite) {
    const a = Math.abs(t);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs === 0) return undefined;

  const sorted = [...finite].sort((a, b) => a - b);
  let minStep = Infinity;
  for (let i = 1; i < sorted.length; i++) {
    const diff = sorted[i]! - sorted[i - 1]!;
    if (diff > 0 && diff < minStep) minStep = diff;
  }

  if (maxAbs >= SCI_UPPER || maxAbs < SCI_LOWER) {
    const sig =
      Number.isFinite(minStep) && minStep < maxAbs
        ? Math.min(15, Math.max(6, Math.ceil(Math.log10(maxAbs / minStep)) + 2))
        : 6;
    const sciFmt = new Intl.NumberFormat(locale, {
      notation: 'scientific',
      maximumSignificantDigits: sig,
    });
    const zeroFmt = new Intl.NumberFormat(locale);
    return (v: unknown) => {
      if (typeof v !== 'number') return formatValue(v, undefined, locale);
      const n = v === 0 ? 0 : v;
      return !Number.isFinite(n) || n === 0 ? zeroFmt.format(n) : sciFmt.format(n);
    };
  }

  if (Number.isFinite(minStep)) {
    const maxFrac = Math.min(20, Math.max(3, -Math.floor(Math.log10(minStep)) + 2));
    if (maxFrac > 3) {
      const decFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: maxFrac });
      return (v: unknown) =>
        typeof v === 'number' ? decFmt.format(v === 0 ? 0 : v) : formatValue(v, undefined, locale);
    }
  }
  return undefined;
}

export type ResolvedAxisTicks =
  | { readonly kind: 'category'; readonly ticks: readonly string[] }
  | {
      readonly kind: 'time';
      readonly domain: readonly [Date, Date];
      readonly ticks: readonly Date[];
    }
  | {
      readonly kind: 'linear';
      readonly domain: readonly [number, number];
      readonly ticks: readonly number[];
    };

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
  const [d0, d1] = inferred.domain ?? [0, 1];
  const [n0, n1] = niceDomain(d0, d1, tickCount);
  const lo = typeof cfg?.min === 'number' ? cfg.min : n0;
  const hi = typeof cfg?.max === 'number' ? cfg.max : n1;
  return { kind: 'linear', domain: [lo, hi], ticks: niceTicks(lo, hi, tickCount) };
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
  const axisInputs: LayoutAxisInput[] = [];

  for (const [id, inferred] of data.axes) {
    const cfg = options.axes[id];
    const defaultPos: 'left' | 'right' | 'top' | 'bottom' =
      id === 'x' || id.startsWith('x') ? 'bottom' : id === 'y' ? 'left' : 'right';
    const position = cfg?.position ?? defaultPos;

    const resolved = resolveAxisTicks(inferred, cfg, tickCount);
    const axisFmt = resolveAxisFormat(resolved, cfg?.format, options.locale);
    const formatTick = createValueFormatter(options.locale);
    const labels = resolved.ticks.map((t) => formatTick(t, axisFmt));

    axisInputs.push({
      id,
      position,
      labels,
      ...(cfg?.title !== undefined && { title: cfg.title }),
    });
  }

  let legend: LayoutLegendInput | undefined;
  if (options.legend.enabled !== false) {
    let items: string[] = [];
    let ids: string[] = [];
    if (options.series.some((s) => s.spec.type === 'pie')) {
      for (const series of options.series) {
        if (series.spec.type !== 'pie') continue;
        const table = data.tables.get(series.id);
        const nameField = series.spec.encode.name;
        table?.rows.forEach((row, i) => {
          items.push(String(row[nameField] ?? ''));
          ids.push(pieLegendId(series.id, table.keys[i] ?? i));
        });
      }
    } else {
      const namedCount = options.series.filter((s) => s.name !== undefined || s.explicitId).length;
      if (options.legend.enabled === true || namedCount > 1) {
        items = options.series.map((s) => s.name ?? s.id);
        ids = options.series.map((s) => s.id);
      }
    }
    if (items.length > 0) {
      legend = { position: options.legend.position, items, ids };
    }
  }

  return computeLayout(
    {
      width: config.width,
      height: config.height,
      ...(config.padding !== undefined && { padding: config.padding }),
      ...(options.title !== undefined && { title: options.title }),
      ...(options.subtitle !== undefined && { subtitle: options.subtitle }),
      axes: axisInputs,
      ...(legend !== undefined && { legend }),
      ...(config.typography !== undefined && { typography: config.typography }),
    },
    config.measurer,
  );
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
