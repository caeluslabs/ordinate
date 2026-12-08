import type { Datum, TooltipContext } from '../api/ordinate-api.js';
import type { DatumAnchor } from '../compile/series-compiler.js';
import type { DataEngineResult } from '../data/types.js';
import { formatValue, resolveAxisFormatMap } from '../layout/layout.js';
import type { ChartLayout, Rect } from '../layout/types.js';
import type { AnyRow, CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import type { HitResult } from '../scene/hit-test.js';
import {
  createGridIndex,
  findNearestByCoord,
  visitGridBox,
  type GridIndex2D,
} from '../scene/spatial-index.js';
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
  readonly order: number;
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

function collectSceneAnchors(
  scene: Scene,
  seriesMeta: ReadonlyMap<string, { series: NormalizedSeries; order: number }>,
  data: DataEngineResult,
  theme: ResolvedTheme,
): DatumAnchor[] {
  const pieTotals = new Map<string, number>();
  const collected: Array<{
    seriesId: string;
    dataIndex: number;
    x: number;
    y: number;
    color: string;
    kind: 'rect' | 'circle' | 'arc';
  }> = [];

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
    if (node.kind === 'arc' && series.spec.type === 'pie') {
      const v = table.rows[dataIndex]?.[series.spec.encode.value];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        pieTotals.set(seriesId, (pieTotals.get(seriesId) ?? 0) + v);
      }
    }
    const color = node.style?.fill ?? theme.palette[order % theme.palette.length] ?? '#6366f1';
    collected.push({
      seriesId,
      dataIndex,
      x: node.kind === 'rect' ? node.x + node.width / 2 : node.cx,
      y: node.kind === 'rect' ? node.y + node.height / 2 : node.cy,
      color,
      kind: node.kind,
    });
  };
  visit(scene.root);

  const out: DatumAnchor[] = [];
  for (const item of collected) {
    const meta = seriesMeta.get(item.seriesId)!;
    const table = data.tables.get(item.seriesId)!;
    const { series } = meta;
    const isPie = series.spec.type === 'pie';
    const isHoriz = series.spec.type === 'bar' && series.spec.orientation === 'horizontal';
    const valField = isPie
      ? series.spec.encode.value
      : isHoriz
        ? series.spec.encode.x
        : series.spec.encode.y;
    const rawVal = table.rows[item.dataIndex]![valField];
    const value = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : null;
    const pieTotal = isPie ? (pieTotals.get(item.seriesId) ?? 0) : undefined;
    out.push({
      seriesId: item.seriesId,
      dataIndex: item.dataIndex,
      key: table.keys[item.dataIndex]!,
      x: item.x,
      y: item.y,
      color: item.color,
      kind: item.kind,
      value,
      ...(pieTotal !== undefined && { pieTotal }),
    });
  }
  return out;
}

/** Pre-indexes full-resolution `DatumAnchor` entries (or fallback scene nodes) for fast tooltip lookup. */
export function buildTooltipIndex(
  scene: Scene,
  options: CanonicalOptions,
  data: DataEngineResult,
  layout: ChartLayout,
  theme: ResolvedTheme,
  anchors?: readonly DatumAnchor[],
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
  options.series.forEach((series, order) => {
    seriesMeta.set(series.id, { series, order });
  });

  const axisFormats = resolveAxisFormatMap(options, data);

  const byRef = new Map<string, IndexedMark>();
  const points: IndexedMark[] = [];
  const slotMap = new Map<string, { title: string; sum: number; marks: IndexedMark[] }>();
  const sourceAnchors = anchors ?? collectSceneAnchors(scene, seriesMeta, data, theme);

  for (const anchor of sourceAnchors) {
    const { seriesId, dataIndex, x: mx, y: my, color, kind, value, pieTotal } = anchor;
    const meta = seriesMeta.get(seriesId);
    const table = data.tables.get(seriesId);
    if (!meta || !table || dataIndex < 0 || dataIndex >= table.rows.length) continue;
    const { series, order } = meta;
    const rawRow = table.rows[dataIndex]!;
    const key = table.keys[dataIndex]!;
    const isPie = series.spec.type === 'pie';
    const isHoriz = series.spec.type === 'bar' && series.spec.orientation === 'horizontal';
    const context: TooltipContext<AnyRow> = {
      seriesId,
      dataIndex,
      key,
      datum: table.rawData[dataIndex] as Datum<AnyRow>,
      value,
    };

    if (isPie && series.spec.type === 'pie') {
      const sliceName = String(rawRow[series.spec.encode.name] ?? key);
      const total = pieTotal ?? 0;
      const numText = value === null ? '—' : formatValue(value, undefined, options.locale);
      const pctText =
        value !== null && total > 0 ? ` (${Number(((value / total) * 100).toFixed(1))}%)` : '';
      const row: TooltipRow = { label: sliceName, value: `${numText}${pctText}`, color };
      byRef.set(refKey(seriesId, dataIndex), {
        order,
        mx,
        my,
        isPoint: false,
        isPie: true,
        ...(series.name !== undefined && { title: series.name }),
        row,
        context,
      });
      continue;
    }

    const catField = isHoriz ? series.spec.encode.y : series.spec.encode.x;
    const catAxisId = isHoriz ? series.axis?.y : series.axis?.x;
    const valAxisId = isHoriz ? series.axis?.x : series.axis?.y;
    const rawCat = rawRow[catField];
    const catFmt = catAxisId ? axisFormats.get(catAxisId) : undefined;
    const valFmt = valAxisId ? axisFormats.get(valAxisId) : undefined;
    const title = formatValue(rawCat, catFmt, options.locale);
    const valText = value === null ? '—' : formatValue(value, valFmt, options.locale);
    const row: TooltipRow = { label: seriesLabel(series), value: valText, color };

    const ck = catKeyOf(rawCat);
    const coord = horizontal ? my : mx;
    const bucket = slotMap.get(ck);
    const markForSlot: IndexedMark = {
      order,
      mx,
      my,
      isPoint: kind === 'circle',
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
  }

  const slots: AxisSlot[] = [];
  let slotOrder = 0;
  for (const bucket of slotMap.values()) {
    bucket.marks.sort((a, b) => a.order - b.order);
    slots.push({
      coord: bucket.sum / bucket.marks.length,
      order: slotOrder++,
      title: bucket.title,
      marks: bucket.marks,
    });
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

const pointGridCache = new WeakMap<TooltipIndex, GridIndex2D | null>();

function findNearestPointMark(
  index: TooltipIndex,
  x: number,
  y: number,
  radius: number,
): IndexedMark | undefined {
  const { points } = index;
  if (points.length === 0) return undefined;

  let grid = pointGridCache.get(index);
  if (grid === undefined) {
    grid = createGridIndex(points.length, (i, out) => {
      const pt = points[i]!;
      out.minX = out.maxX = pt.mx;
      out.minY = out.maxY = pt.my;
      return true;
    });
    pointGridCache.set(index, grid);
  }

  let bestDist = radius;
  let bestIdx = -1;
  let best: IndexedMark | undefined;

  if (!grid) {
    for (let i = 0; i < points.length; i++) {
      const pt = points[i]!;
      const d = Math.hypot(x - pt.mx, y - pt.my);
      if (d <= bestDist) {
        bestDist = d;
        best = pt;
      }
    }
    return best;
  }

  visitGridBox(grid, x - radius, y - radius, x + radius, y + radius, (idx) => {
    const pt = points[idx]!;
    const d = Math.hypot(x - pt.mx, y - pt.my);
    if (d < bestDist || (d === bestDist && idx > bestIdx)) {
      bestDist = d;
      bestIdx = idx;
      best = pt;
    }
  });
  return best;
}

/** Finds the nearest point anchor within `radius` px for markerless line hit fallback. */
export function findNearestPointHit(
  index: TooltipIndex,
  x: number,
  y: number,
  radius = POINT_HIT_RADIUS,
): HitResult | null {
  const best = findNearestPointMark(index, x, y, radius);
  if (!best) return null;
  return {
    ref: { seriesId: best.context.seriesId, dataIndex: best.context.dataIndex },
    x: best.mx,
    y: best.my,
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
    const best = findNearestByCoord(slots, target, (s) => s.order)!;
    const guide: TooltipGuide = horizontal
      ? { orientation: 'horizontal', x: plot.x, y: best.coord, length: plot.width }
      : { orientation: 'vertical', x: best.coord, y: plot.y, length: plot.height };
    const anchorX = horizontal ? x : best.coord;
    const anchorY = horizontal ? best.coord : y;
    return finalizeTooltip(index, anchorX, anchorY, best.marks, best.title, guide, onError);
  }

  let mark = hit ? index.byRef.get(refKey(hit.ref.seriesId, hit.ref.dataIndex)) : undefined;
  if (!mark && index.points.length > 0) {
    mark = findNearestPointMark(index, x, y, POINT_HIT_RADIUS);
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
