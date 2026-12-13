import type { Datum, TooltipContext } from '../api/ordinate-api.js';
import type { DatumAnchor } from '../compile/series-compiler.js';
import { categoryKey } from '../data/category.js';
import type { DataEngineResult } from '../data/types.js';
import { createValueFormatter, resolveAxisFormatMap } from '../layout/layout.js';
import type { ChartLayout, Rect } from '../layout/types.js';
import type { AnyRow, CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import { containsPoint } from '../scene/bounds.js';
import type { HitResult } from '../scene/hit-test.js';
import {
  createPointHitIndex,
  findNearestPointHit,
  POINT_HIT_RADIUS,
  type PointHitIndex,
} from '../scene/point-hit.js';
import { findNearestByCoord } from '../scene/spatial-index.js';
import type { Scene } from '../scene/types.js';
import type { ResolvedTheme } from '../theme/theme.js';
import { datumValue, refKey, seriesLabel, visitDatumMarks } from './mark-utils.js';

export interface TooltipRow {
  readonly label: string;
  readonly value: string;
  readonly color: string;
}

export interface TooltipGuide {
  readonly orientation: 'vertical' | 'horizontal';
  readonly x: number;
  readonly y: number;
  readonly length: number;
}

export interface TooltipTheme {
  readonly background: string;
  readonly text: string;
  readonly muted: string;
  readonly border: string;
}

/** Renderer-agnostic tooltip state emitted by `Chart` and painted by `HostEnvironment`. */
export interface TooltipState {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly title?: string;
  readonly rows?: readonly TooltipRow[];
  readonly text?: string;
  readonly guide?: TooltipGuide;
  readonly theme: TooltipTheme;
}

interface IndexedMark {
  readonly order: number;
  readonly title?: string | number;
  readonly label: string;
  readonly anchorIndex: number;
  readonly value: string | number;
  readonly context: TooltipContext<AnyRow>;
}

interface AxisSlot {
  coord: number;
  readonly order: number;
  readonly first: IndexedMark;
  readonly marks: IndexedMark[];
}

export interface TooltipIndex {
  readonly enabled: boolean;
  readonly mode: 'item' | 'axis';
  readonly horizontal: boolean;
  readonly width: number;
  readonly height: number;
  readonly plot: Rect;
  readonly theme: TooltipTheme;
  readonly formatter?: (items: readonly TooltipContext<AnyRow>[]) => string;
  readonly byRef: ReadonlyMap<string, IndexedMark>;
  readonly anchors: readonly DatumAnchor[];
  readonly pointHitIndex: PointHitIndex;
  readonly slots: readonly AxisSlot[];
  readonly formatValue: ReturnType<typeof createValueFormatter>;
}

function collectSceneAnchors(
  scene: Scene,
  seriesMeta: ReadonlyMap<string, { series: NormalizedSeries; order: number }>,
  data: DataEngineResult,
  theme: ResolvedTheme,
): DatumAnchor[] {
  const pieTotals = new Map<string, number>();
  const collected: Array<Omit<DatumAnchor, 'pieTotal'> & { pieTotal?: number }> = [];

  visitDatumMarks(scene.root, (node, ref) => {
    const { seriesId, dataIndex } = ref;
    const meta = seriesMeta.get(seriesId);
    const table = data.tables.get(seriesId);
    if (!meta || !table || dataIndex < 0 || dataIndex >= table.rows.length) return;
    const { series, order } = meta;
    const isPie = series.spec.type === 'pie';
    const value = datumValue(series.spec, table.rows[dataIndex]!);
    if (node.kind === 'arc' && isPie && value !== null && value > 0) {
      pieTotals.set(seriesId, (pieTotals.get(seriesId) ?? 0) + value);
    }
    collected.push({
      seriesId,
      dataIndex,
      key: table.keys[dataIndex]!,
      x: node.kind === 'rect' ? node.x + node.width / 2 : node.cx,
      y: node.kind === 'rect' ? node.y + node.height / 2 : node.cy,
      color: node.style?.fill ?? theme.palette[(isPie ? dataIndex : order) % theme.palette.length]!,
      kind: node.kind,
      value,
      ...(isPie && { pieTotal: 0 }),
    });
  });
  for (const a of collected) {
    if (a.pieTotal !== undefined) a.pieTotal = pieTotals.get(a.seriesId) ?? 0;
  }
  return collected;
}

/** Pre-indexes full-resolution `DatumAnchor` entries (or fallback scene nodes) for fast tooltip lookup. */
export function buildTooltipIndex(
  scene: Scene,
  options: CanonicalOptions,
  data: DataEngineResult,
  layout: ChartLayout,
  theme: ResolvedTheme,
  anchors?: readonly DatumAnchor[],
  pointHitIndex?: PointHitIndex,
  previousGeometry?: TooltipIndex | null,
): TooltipIndex {
  const tipTheme: TooltipTheme = {
    background: theme.background,
    text: theme.tokens['text'] ?? '#334155',
    muted: theme.mutedText,
    border: theme.tokens['border'] ?? '#e2e8f0',
  };
  if (previousGeometry && anchors) {
    return { ...previousGeometry, theme: tipTheme, anchors };
  }
  const cartesian = options.series.filter((s) => s.spec.type !== 'pie');
  const horizontal =
    cartesian.length > 0 &&
    cartesian.every((s) => s.spec.type === 'bar' && s.spec.orientation === 'horizontal');
  const mode: 'item' | 'axis' =
    options.tooltip.trigger === 'auto'
      ? (cartesian.length > 1 && cartesian.some((s) => s.type !== 'scatter')) ||
        cartesian.some((s) => s.spec.type === 'line')
        ? 'axis'
        : 'item'
      : options.tooltip.trigger;

  const formatValue = createValueFormatter(options.locale);
  const byRef = new Map<string, IndexedMark>();
  const slotMap = new Map<string, AxisSlot>();
  const seriesMeta = new Map<string, { series: NormalizedSeries; order: number }>();
  options.series.forEach((series, order) => {
    seriesMeta.set(series.id, { series, order });
  });

  const axisFormats = resolveAxisFormatMap(options, data);
  const sourceAnchors = options.tooltip.enabled
    ? (anchors ?? collectSceneAnchors(scene, seriesMeta, data, theme))
    : [];

  for (let anchorIndex = 0; anchorIndex < sourceAnchors.length; anchorIndex++) {
    const { seriesId, dataIndex, x: mx, y: my, value, pieTotal } = sourceAnchors[anchorIndex]!;
    const meta = seriesMeta.get(seriesId);
    const table = data.tables.get(seriesId);
    if (!meta || !table || dataIndex < 0 || dataIndex >= table.rows.length) continue;
    const { series, order } = meta;
    const rawRow = table.rows[dataIndex]!;
    const key = table.keys[dataIndex]!;
    const isHoriz = series.spec.type === 'bar' && series.spec.orientation === 'horizontal';
    const context: TooltipContext<AnyRow> = {
      seriesId,
      dataIndex,
      key,
      datum: table.rawData[dataIndex] as Datum<AnyRow>,
      value,
    };

    if (series.spec.type === 'pie') {
      const sliceName = String(rawRow[series.spec.encode.name] ?? key);
      const total = pieTotal ?? 0;
      const numText = value === null ? '—' : formatValue(value, undefined);
      const pctText =
        value !== null && total > 0 ? ` (${Number(((value / total) * 100).toFixed(1))}%)` : '';
      byRef.set(refKey(seriesId, dataIndex), {
        order,
        ...(series.name !== undefined && { title: series.name }),
        label: sliceName,
        value: `${numText}${pctText}`,
        anchorIndex,
        context,
      });
      continue;
    }

    const catField = isHoriz ? series.spec.encode.y : series.spec.encode.x;
    const rawCat = rawRow[catField];
    const catFmt = axisFormats.get((isHoriz ? series.axis?.y : series.axis?.x) ?? '');
    const valFmt = axisFormats.get((isHoriz ? series.axis?.x : series.axis?.y) ?? '');
    // Defer only default numeric formats. Explicit/adaptive formats retain eager semantics.
    const title =
      typeof rawCat === 'number' && catFmt === undefined ? rawCat : formatValue(rawCat, catFmt);
    const valText =
      value === null ? '—' : valFmt === undefined ? value : formatValue(value, valFmt);
    const markForSlot: IndexedMark = {
      order,
      title,
      label: seriesLabel(series),
      value: valText,
      anchorIndex,
      context,
    };
    byRef.set(refKey(seriesId, dataIndex), markForSlot);
    const plot = layout.plot;
    if (
      mode === 'axis' &&
      containsPoint(plot, horizontal ? plot.x : mx, horizontal ? my : plot.y)
    ) {
      const ck = categoryKey(rawCat);
      const coord = horizontal ? my : mx;
      const bucket = slotMap.get(ck);
      if (bucket) {
        bucket.coord += coord;
        bucket.marks.push(markForSlot);
      } else {
        slotMap.set(ck, {
          coord,
          order: slotMap.size,
          first: markForSlot,
          marks: [markForSlot],
        });
      }
    }
  }

  const slots = [...slotMap.values()];
  for (const slot of slots) {
    slot.coord /= slot.marks.length;
    slot.marks.sort((a, b) => a.order - b.order);
  }
  slots.sort((a, b) => a.coord - b.coord || a.order - b.order);

  return {
    enabled: options.tooltip.enabled,
    mode,
    horizontal,
    width: scene.width,
    height: scene.height,
    plot: layout.plot,
    theme: tipTheme,
    ...(options.tooltip.formatter !== undefined && { formatter: options.tooltip.formatter }),
    byRef,
    anchors: sourceAnchors,
    pointHitIndex: pointHitIndex ?? createPointHitIndex(sourceAnchors, scene),
    slots,
    formatValue,
  };
}

function finalizeTooltip(
  index: TooltipIndex,
  x: number,
  y: number,
  marks: readonly IndexedMark[],
  first: IndexedMark,
  guide: TooltipGuide | undefined,
  onError?: (error: Error) => void,
): TooltipState | null {
  const base = {
    x,
    y,
    width: index.width,
    height: index.height,
    ...(guide !== undefined && { guide }),
    theme: index.theme,
  };
  if (index.formatter) {
    let text: string;
    try {
      text = String(index.formatter(marks.map((m) => m.context)));
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error(String(err)));
      return null;
    }
    return text.length === 0 ? null : { ...base, text };
  }
  const { title } = first;
  return {
    ...base,
    ...(title !== undefined && { title: index.formatValue(title, undefined) }),
    rows: marks.map((m) => ({
      label: m.label,
      color: index.anchors[m.anchorIndex]!.color,
      value: index.formatValue(m.value, undefined),
    })),
  };
}

/** Resolves the tooltip state for pointer `(x, y)` and optional shape hit result. */
export function resolveTooltip(
  index: TooltipIndex,
  x: number,
  y: number,
  hit: HitResult | null,
  onError?: (error: Error) => void,
): TooltipState | null {
  if (!index.enabled) return null;

  if (index.mode === 'axis') {
    const { plot, slots, horizontal } = index;
    if (slots.length === 0 || plot.width <= 0 || plot.height <= 0 || !containsPoint(plot, x, y)) {
      return null;
    }
    const target = horizontal ? y : x;
    const best = findNearestByCoord(slots, target, (s) => s.order)!;
    const guide: TooltipGuide = horizontal
      ? { orientation: 'horizontal', x: plot.x, y: best.coord, length: plot.width }
      : { orientation: 'vertical', x: best.coord, y: plot.y, length: plot.height };
    const anchorX = horizontal ? x : best.coord;
    const anchorY = horizontal ? best.coord : y;
    return finalizeTooltip(index, anchorX, anchorY, best.marks, best.first, guide, onError);
  }

  let mark = hit ? index.byRef.get(refKey(hit.ref.seriesId, hit.ref.dataIndex)) : undefined;
  if (!mark) {
    const nearest = findNearestPointHit(index.pointHitIndex, x, y, POINT_HIT_RADIUS);
    if (nearest) {
      mark = index.byRef.get(refKey(nearest.ref.seriesId, nearest.ref.dataIndex));
    }
  }
  if (!mark) return null;
  return finalizeTooltip(index, x, y, [mark], mark, undefined, onError);
}

/** Places a tooltip beside `(anchorX, anchorY)`, flipping horizontally and clamping inside bounds. */
export function clampTooltipPosition(
  anchorX: number,
  anchorY: number,
  tipWidth: number,
  tipHeight: number,
  containerWidth: number,
  containerHeight: number,
  gap = 12,
  margin = 6,
): { readonly x: number; readonly y: number } {
  let x = anchorX + gap;
  if (x + tipWidth > containerWidth - margin) x = anchorX - gap - tipWidth;
  const maxX = Math.max(margin, containerWidth - tipWidth - margin);
  x = Math.min(maxX, Math.max(margin, x));
  const maxY = Math.max(margin, containerHeight - tipHeight - margin);
  const y = Math.min(maxY, Math.max(margin, anchorY - tipHeight / 2));
  return { x: Math.round(x), y: Math.round(y) };
}
