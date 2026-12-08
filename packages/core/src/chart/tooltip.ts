import type { Datum, TooltipContext } from '../api/ordinate-api.js';
import type { DataEngineResult } from '../data/types.js';
import { formatValue } from '../layout/layout.js';
import type { ChartLayout, Rect } from '../layout/types.js';
import type { AnyRow, CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import type { HitResult } from '../scene/hit-test.js';
import type { Scene, SceneNode } from '../scene/types.js';
import type { ResolvedTheme } from '../theme/theme.js';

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
  readonly mx: number;
  readonly my: number;
  readonly isPoint: boolean;
  readonly isPie: boolean;
  readonly title?: string;
  readonly row: TooltipRow;
  readonly context: TooltipContext<AnyRow>;
}

interface AxisSlot {
  readonly coord: number;
  readonly title: string;
  readonly marks: readonly IndexedMark[];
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
  readonly points: readonly IndexedMark[];
  readonly slots: readonly AxisSlot[];
}

const POINT_HIT_RADIUS = 10;
const refKey = (seriesId: string, dataIndex: number): string => `${seriesId}:${dataIndex}`;
const catKeyOf = (val: unknown): string => (val instanceof Date ? val.toISOString() : String(val));

function seriesLabel(s: NormalizedSeries): string {
  return s.name ?? (s.explicitId ? s.id : '');
}

/** Pre-indexes data-linked marks from a committed `Scene` for fast DOM-free tooltip resolution. */
export function buildTooltipIndex(
  scene: Scene,
  options: CanonicalOptions,
  data: DataEngineResult,
  layout: ChartLayout,
  theme: ResolvedTheme,
): TooltipIndex {
  const tipTheme: TooltipTheme = {
    background: theme.background,
    text: theme.tokens['text'] ?? '#334155',
    muted: theme.mutedText,
    border: theme.tokens['border'] ?? '#e2e8f0',
  };
  const cartesian = options.series.filter((s) => s.spec.type !== 'pie');
  const hasLine = cartesian.some((s) => s.spec.type === 'line');
  const horizontal =
    cartesian.length > 0 &&
    cartesian.every((s) => s.spec.type === 'bar' && s.spec.orientation === 'horizontal');
  const mode: 'item' | 'axis' =
    options.tooltip.trigger === 'auto'
      ? cartesian.length > 0 && (hasLine || cartesian.length > 1)
        ? 'axis'
        : 'item'
      : options.tooltip.trigger;

  const seriesMeta = new Map<string, { series: NormalizedSeries; order: number }>();
  const pieTotals = new Map<string, number>();
  options.series.forEach((series, order) => {
    seriesMeta.set(series.id, { series, order });
  });
  // Sum only drawn pie arcs so share percentages stay accurate when slices are toggled off.
  const sumArcs = (node: SceneNode): void => {
    if (node.kind === 'group') {
      for (const child of node.children) sumArcs(child);
      return;
    }
    if (node.kind !== 'arc' || !node.ref) return;
    const meta = seriesMeta.get(node.ref.seriesId);
    const table = data.tables.get(node.ref.seriesId);
    if (!meta || meta.series.spec.type !== 'pie' || !table) return;
    const v = table.rows[node.ref.dataIndex]?.[meta.series.spec.encode.value];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      pieTotals.set(node.ref.seriesId, (pieTotals.get(node.ref.seriesId) ?? 0) + v);
    }
  };
  sumArcs(scene.root);

  const byRef = new Map<string, IndexedMark>();
  const points: IndexedMark[] = [];
  const slotMap = new Map<string, { title: string; sum: number; marks: IndexedMark[] }>();

  const visit = (node: SceneNode): void => {
    if (node.kind === 'group') {
      for (const child of node.children) visit(child);
      return;
    }
    if (!node.ref) return;
    if (node.kind !== 'rect' && node.kind !== 'circle' && node.kind !== 'arc') return;
    const { seriesId, dataIndex } = node.ref;
    const meta = seriesMeta.get(seriesId);
    const table = data.tables.get(seriesId);
    if (!meta || !table || dataIndex < 0 || dataIndex >= table.rows.length) return;
    const { series, order } = meta;
    const rawRow = table.rows[dataIndex]!;
    const key = table.keys[dataIndex]!;
    const color = node.style?.fill ?? theme.palette[order % theme.palette.length] ?? '#6366f1';
    const mx = node.kind === 'rect' ? node.x + node.width / 2 : node.cx;
    const my = node.kind === 'rect' ? node.y + node.height / 2 : node.cy;
    const isPie = series.spec.type === 'pie';
    const isHoriz = series.spec.type === 'bar' && series.spec.orientation === 'horizontal';
    const valField = isPie
      ? series.spec.encode.value
      : isHoriz
        ? series.spec.encode.x
        : series.spec.encode.y;
    const rawVal = rawRow[valField];
    const value = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : null;
    const context: TooltipContext<AnyRow> = {
      seriesId,
      dataIndex,
      key,
      datum: table.rawData[dataIndex] as Datum<AnyRow>,
      value,
    };

    let title: string | undefined;
    let row: TooltipRow;
    if (isPie && series.spec.type === 'pie') {
      const sliceName = String(rawRow[series.spec.encode.name] ?? key);
      const total = pieTotals.get(seriesId) ?? 0;
      const numText = value === null ? '—' : formatValue(value, undefined, options.locale);
      const pctText =
        value !== null && total > 0 ? ` (${Number(((value / total) * 100).toFixed(1))}%)` : '';
      if (series.name) title = series.name;
      row = { label: sliceName, value: `${numText}${pctText}`, color };
    } else {
      const catField = isHoriz ? series.spec.encode.y : series.spec.encode.x;
      const catAxisId = isHoriz ? series.axis?.y : series.axis?.x;
      const valAxisId = isHoriz ? series.axis?.x : series.axis?.y;
      const rawCat = rawRow[catField];
      const catFmt = catAxisId ? options.axes[catAxisId]?.format : undefined;
      const valFmt = valAxisId ? options.axes[valAxisId]?.format : undefined;
      title = formatValue(rawCat, catFmt, options.locale);
      const valText = value === null ? '—' : formatValue(value, valFmt, options.locale);
      row = { label: seriesLabel(series), value: valText, color };

      const ck = catKeyOf(rawCat);
      const coord = horizontal ? my : mx;
      const bucket = slotMap.get(ck);
      const markForSlot: IndexedMark = {
        order,
        mx,
        my,
        isPoint: node.kind === 'circle',
        isPie: false,
        title,
        row,
        context,
      };
      if (bucket) {
        bucket.sum += coord;
        bucket.marks.push(markForSlot);
      } else {
        slotMap.set(ck, { title, sum: coord, marks: [markForSlot] });
      }
      byRef.set(refKey(seriesId, dataIndex), markForSlot);
      if (markForSlot.isPoint) points.push(markForSlot);
      return;
    }

    const mark: IndexedMark = {
      order,
      mx,
      my,
      isPoint: false,
      isPie: true,
      ...(title !== undefined && { title }),
      row,
      context,
    };
    byRef.set(refKey(seriesId, dataIndex), mark);
  };

  visit(scene.root);

  const slots: AxisSlot[] = [];
  for (const bucket of slotMap.values()) {
    bucket.marks.sort((a, b) => a.order - b.order);
    slots.push({
      coord: bucket.sum / bucket.marks.length,
      title: bucket.title,
      marks: bucket.marks,
    });
  }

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
    points,
    slots,
  };
}

function finalizeTooltip(
  index: TooltipIndex,
  x: number,
  y: number,
  marks: readonly IndexedMark[],
  title: string | undefined,
  guide: TooltipGuide | undefined,
  onError?: (error: Error) => void,
): TooltipState | null {
  if (marks.length === 0) return null;
  if (index.formatter) {
    let text: string;
    try {
      text = String(index.formatter(marks.map((m) => m.context)));
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error(String(err)));
      return null;
    }
    if (text.length === 0) return null;
    return {
      x,
      y,
      width: index.width,
      height: index.height,
      text,
      ...(guide !== undefined && { guide }),
      theme: index.theme,
    };
  }
  return {
    x,
    y,
    width: index.width,
    height: index.height,
    ...(title !== undefined && { title }),
    rows: marks.map((m) => m.row),
    ...(guide !== undefined && { guide }),
    theme: index.theme,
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
    if (
      slots.length === 0 ||
      plot.width <= 0 ||
      plot.height <= 0 ||
      x < plot.x ||
      x > plot.x + plot.width ||
      y < plot.y ||
      y > plot.y + plot.height
    ) {
      return null;
    }
    const target = horizontal ? y : x;
    let best = slots[0]!;
    let bestDist = Math.abs(target - best.coord);
    for (let i = 1; i < slots.length; i++) {
      const s = slots[i]!;
      const d = Math.abs(target - s.coord);
      if (d < bestDist) {
        best = s;
        bestDist = d;
      }
    }
    const guide: TooltipGuide = horizontal
      ? { orientation: 'horizontal', x: plot.x, y: best.coord, length: plot.width }
      : { orientation: 'vertical', x: best.coord, y: plot.y, length: plot.height };
    const anchorX = horizontal ? x : best.coord;
    const anchorY = horizontal ? best.coord : y;
    return finalizeTooltip(index, anchorX, anchorY, best.marks, best.title, guide, onError);
  }

  let mark = hit ? index.byRef.get(refKey(hit.ref.seriesId, hit.ref.dataIndex)) : undefined;
  if (!mark && index.points.length > 0) {
    let bestDist = POINT_HIT_RADIUS;
    for (const pt of index.points) {
      const d = Math.hypot(x - pt.mx, y - pt.my);
      if (d <= bestDist) {
        bestDist = d;
        mark = pt;
      }
    }
  }
  if (!mark) return null;
  return finalizeTooltip(index, x, y, [mark], mark.title, undefined, onError);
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
