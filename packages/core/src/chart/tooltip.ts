import type { Datum, Format, TooltipContext } from '../api/ordinate-api.js';
import type { DatumAnchor } from '../compile/series-compiler.js';
import { categoryKey } from '../data/category.js';
import type { DataEngineResult, SeriesTable } from '../data/types.js';
import { createValueFormatter, resolveAxisFormatMap } from '../layout/layout.js';
import type { ChartLayout, Rect } from '../layout/types.js';
import type { AnyRow, CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import { containsPoint } from '../scene/bounds.js';
import type { HitResult } from '../scene/hit-test.js';
import {
  createPointHitIndex,
  findNearestPointHit,
  getAnchorCols,
  POINT_HIT_RADIUS,
  type PointHitIndex,
} from '../scene/point-hit.js';
import type { Scene } from '../scene/types.js';
import type { ResolvedTheme } from '../theme/theme.js';
import {
  channels,
  datumValue,
  percentLabel,
  seriesLabel,
  sizeLabel,
  visitDatumMarks,
} from './mark-utils.js';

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

interface TooltipSeriesMeta {
  readonly series: NormalizedSeries;
  readonly order: number;
  readonly table: SeriesTable;
  readonly len: number;
  readonly isPie: boolean;
  readonly getCat: (index: number) => unknown;
  readonly label: string;
  readonly catFmt: Format | undefined;
  readonly valFmt: Format | undefined;
  readonly sizeField: string | undefined;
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
  readonly byRef: ReadonlyMap<string, Int32Array>;
  readonly anchors: readonly DatumAnchor[];
  readonly seriesMetaById: ReadonlyMap<string, TooltipSeriesMeta>;
  readonly pointHitIndex: PointHitIndex;
  readonly slots: Float64Array;
  readonly slotOrders: Int32Array | null;
  readonly slotFirst: Int32Array;
  readonly slotExtra: ReadonlyMap<number, number[]>;
  readonly formatValue: ReturnType<typeof createValueFormatter>;
}

const EMPTY_F64 = new Float64Array(0);
const EMPTY_I32 = new Int32Array(0);

function collectSceneAnchors(
  scene: Scene,
  seriesMeta: ReadonlyMap<string, { series: NormalizedSeries; order: number }>,
  data: DataEngineResult,
  theme: ResolvedTheme,
): DatumAnchor[] {
  const pieTotals = new Map<string, number>();
  const collected: Array<Omit<DatumAnchor, 'pieTotal'> & { pieTotal?: number }> = [];
  visitDatumMarks(scene.root, (node, ref, x, y) => {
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
      x,
      y,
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
  axisFormats?: ReadonlyMap<string, Format | undefined>,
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
  const cartesian = options.series.filter((s) => s.axis);
  const horizontal = cartesian.length > 0 && cartesian.every((s) => channels(s.spec).val === 'x');
  const mode: 'item' | 'axis' =
    options.tooltip.trigger === 'auto'
      ? (cartesian.length > 1 && cartesian.some((s) => s.type !== 'scatter')) ||
        cartesian.some((s) => s.spec.type === 'line')
        ? 'axis'
        : 'item'
      : options.tooltip.trigger;

  const formatValue = createValueFormatter(options.locale);
  const byRef = new Map<string, Int32Array>();
  const rawMeta = new Map(options.series.map((series, order) => [series.id, { series, order }]));
  const sourceAnchors = options.tooltip.enabled
    ? (anchors ?? collectSceneAnchors(scene, rawMeta, data, theme))
    : [];
  const resolvedFormats =
    sourceAnchors.length > 0
      ? (axisFormats ?? layout.axisFormats ?? resolveAxisFormatMap(options, data))
      : undefined;

  const seriesMetaById = new Map<string, TooltipSeriesMeta>();
  for (let order = 0; order < options.series.length; order++) {
    const series = options.series[order]!;
    const table = data.tables.get(series.id);
    if (!table) continue;
    const isPie = series.spec.type === 'pie';
    const ch = channels(series.spec);
    const catField = isPie ? series.spec.encode.name : series.spec.encode[ch.cat];
    const rows = table.col ? undefined : table.rows;
    seriesMetaById.set(series.id, {
      series,
      order,
      table,
      len: table.rawData.length,
      isPie,
      getCat: table.col ? table.col(catField) : (i: number) => rows![i]?.[catField],
      label: seriesLabel(series),
      catFmt: resolvedFormats?.get(series.axis?.[ch.cat] ?? ''),
      valFmt: resolvedFormats?.get(series.axis?.[ch.val] ?? ''),
      sizeField: series.size?.field,
    });
  }

  const plot = layout.plot;
  const slotMap = mode === 'axis' ? new Map<string | number, number>() : undefined;
  const slotCoords: number[] = [];
  const slotFirstArr: number[] = [];
  const slotExtra = new Map<number, number[]>();

  const anchorCols = getAnchorCols(sourceAnchors);
  if (anchorCols) {
    const metaBySi = anchorCols.seriesIds.map((sid) => seriesMetaById.get(sid));
    const refBySi = anchorCols.seriesIds.map((sid, si) => {
      const m = metaBySi[si];
      if (!m) return undefined;
      const arr = new Int32Array(m.len).fill(-1);
      byRef.set(sid, arr);
      return arr;
    });
    const { seriesIndices, dataIndices, xs, ys } = anchorCols;
    for (let ai = 0; ai < anchorCols.count; ai++) {
      const si = seriesIndices[ai]!;
      const m = metaBySi[si];
      const ref = refBySi[si];
      const di = dataIndices[ai]!;
      if (!m || !ref || di < 0 || di >= m.len) continue;
      ref[di] = ai;
      if (!slotMap || m.isPie) continue;
      const ax = xs[ai]!;
      const ay = ys[ai]!;
      if (!containsPoint(plot, horizontal ? plot.x : ax, horizontal ? ay : plot.y)) continue;
      const rawCat = m.getCat(di);
      const ck = typeof rawCat === 'number' ? rawCat : categoryKey(rawCat);
      const coord = horizontal ? ay : ax;
      const slotId = slotMap.get(ck);
      if (slotId === undefined) {
        slotMap.set(ck, slotCoords.length);
        slotCoords.push(coord);
        slotFirstArr.push(ai);
      } else {
        slotCoords[slotId] = slotCoords[slotId]! + coord;
        const ex = slotExtra.get(slotId);
        if (ex) ex.push(ai);
        else slotExtra.set(slotId, [ai]);
      }
    }
  } else {
    let lastSid = '';
    let lastMeta: TooltipSeriesMeta | undefined;
    let lastRef: Int32Array | undefined;

    for (let ai = 0; ai < sourceAnchors.length; ai++) {
      const a = sourceAnchors[ai]!;
      if (a.seriesId !== lastSid) {
        lastSid = a.seriesId;
        lastMeta = seriesMetaById.get(lastSid);
        lastRef = byRef.get(lastSid);
        if (!lastRef && lastMeta) {
          lastRef = new Int32Array(lastMeta.len).fill(-1);
          byRef.set(lastSid, lastRef);
        }
      }
      if (!lastMeta || !lastRef || a.dataIndex < 0 || a.dataIndex >= lastMeta.len) continue;
      lastRef[a.dataIndex] = ai;
      if (!slotMap || lastMeta.isPie) continue;
      if (!containsPoint(plot, horizontal ? plot.x : a.x, horizontal ? a.y : plot.y)) continue;
      const rawCat = lastMeta.getCat(a.dataIndex);
      const ck = typeof rawCat === 'number' ? rawCat : categoryKey(rawCat);
      const coord = horizontal ? a.y : a.x;
      const slotId = slotMap.get(ck);
      if (slotId === undefined) {
        slotMap.set(ck, slotCoords.length);
        slotCoords.push(coord);
        slotFirstArr.push(ai);
      } else {
        slotCoords[slotId] = slotCoords[slotId]! + coord;
        const ex = slotExtra.get(slotId);
        if (ex) ex.push(ai);
        else slotExtra.set(slotId, [ai]);
      }
    }
  }

  let slots = EMPTY_F64;
  let slotOrders: Int32Array | null = null;
  let slotFirst = EMPTY_I32;
  const numSlots = slotCoords.length;
  if (numSlots > 0) {
    for (const [sId, ex] of slotExtra) slotCoords[sId] = slotCoords[sId]! / (1 + ex.length);
    let sorted = true;
    for (let s = 1; s < numSlots; s++) {
      if (slotCoords[s]! < slotCoords[s - 1]!) {
        sorted = false;
        break;
      }
    }
    if (sorted) {
      slots = Float64Array.from(slotCoords);
      slotFirst = Int32Array.from(slotFirstArr);
    } else {
      const perm = Array.from({ length: numSlots }, (_, s) => s);
      perm.sort((a, b) => slotCoords[a]! - slotCoords[b]! || a - b);
      slots = new Float64Array(numSlots);
      slotOrders = new Int32Array(numSlots);
      slotFirst = new Int32Array(numSlots);
      for (let i = 0; i < numSlots; i++) {
        const orig = perm[i]!;
        slots[i] = slotCoords[orig]!;
        slotOrders[i] = orig;
        slotFirst[i] = slotFirstArr[orig]!;
      }
    }
  }

  return {
    enabled: options.tooltip.enabled,
    mode,
    horizontal,
    width: scene.width,
    height: scene.height,
    plot,
    theme: tipTheme,
    ...(options.tooltip.formatter !== undefined && { formatter: options.tooltip.formatter }),
    byRef,
    anchors: sourceAnchors,
    seriesMetaById,
    pointHitIndex: pointHitIndex ?? createPointHitIndex(sourceAnchors, scene),
    slots,
    slotOrders,
    slotFirst,
    slotExtra,
    formatValue,
  };
}

function finalizeTooltip(
  index: TooltipIndex,
  x: number,
  y: number,
  anchorIndices: readonly number[],
  firstAnchorIndex: number,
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
    const contexts: TooltipContext<AnyRow>[] = anchorIndices.map((ai) => {
      const a = index.anchors[ai]!;
      const meta = index.seriesMetaById.get(a.seriesId)!;
      return {
        seriesId: a.seriesId,
        dataIndex: a.dataIndex,
        key: a.key,
        datum: meta.table.rawData[a.dataIndex] as Datum<AnyRow>,
        value: a.value,
      };
    });
    let text: string;
    try {
      text = String(index.formatter(contexts));
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error(String(err)));
      return null;
    }
    return text.length === 0 ? null : { ...base, text };
  }

  const firstA = index.anchors[firstAnchorIndex]!;
  const firstMeta = index.seriesMetaById.get(firstA.seriesId)!;
  const title = firstMeta.isPie
    ? firstMeta.series.name
    : (() => {
        const rawCat = firstMeta.getCat(firstA.dataIndex);
        return typeof rawCat === 'number' && firstMeta.catFmt === undefined
          ? rawCat
          : index.formatValue(rawCat, firstMeta.catFmt);
      })();

  const rows: TooltipRow[] = anchorIndices.map((ai) => {
    const a = index.anchors[ai]!;
    const meta = index.seriesMetaById.get(a.seriesId)!;
    if (meta.isPie) {
      const sliceName = String(meta.getCat(a.dataIndex) ?? a.key);
      const total = a.pieTotal ?? 0;
      const numText = a.value === null ? '—' : index.formatValue(a.value, undefined);
      const pctText = a.value !== null && total > 0 ? ` (${percentLabel(a.value, total)})` : '';
      return { label: sliceName, color: a.color, value: `${numText}${pctText}` };
    }
    const valText =
      a.value === null
        ? '—'
        : meta.valFmt === undefined
          ? a.value
          : index.formatValue(a.value, meta.valFmt);
    return {
      label: meta.label,
      color: a.color,
      value:
        index.formatValue(valText, undefined) +
        sizeLabel(meta.sizeField, meta.table.rawData[a.dataIndex] as AnyRow, index.formatValue),
    };
  });

  return {
    ...base,
    ...(title !== undefined && { title: index.formatValue(title, undefined) }),
    rows,
  };
}

function findNearestSlot(slots: Float64Array, orders: Int32Array | null, target: number): number {
  const n = slots.length;
  const lb = (coord: number, end: number): number => {
    let lo = 0;
    let hi = end;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (slots[mid]! < coord) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const lo = lb(target, n);
  const rightIdx = lo < n ? lo : -1;
  let leftIdx = lo - 1;
  if (leftIdx > 0 && slots[leftIdx - 1]! === slots[leftIdx]!)
    leftIdx = lb(slots[leftIdx]!, leftIdx);
  if (leftIdx < 0) return rightIdx;
  if (rightIdx < 0) return leftIdx;
  const dl = Math.abs(target - slots[leftIdx]!);
  const dr = Math.abs(target - slots[rightIdx]!);
  const loOrd = orders ? orders[leftIdx]! : leftIdx;
  const roOrd = orders ? orders[rightIdx]! : rightIdx;
  return dl < dr ? leftIdx : dr < dl ? rightIdx : loOrd <= roOrd ? leftIdx : rightIdx;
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
    const { plot, slots, slotOrders, slotFirst, slotExtra, horizontal, anchors, seriesMetaById } =
      index;
    if (slots.length === 0 || plot.width <= 0 || plot.height <= 0 || !containsPoint(plot, x, y)) {
      return null;
    }
    const bestSlot = findNearestSlot(slots, slotOrders, horizontal ? y : x);
    const coord = slots[bestSlot]!;
    const origSlot = slotOrders ? slotOrders[bestSlot]! : bestSlot;
    const firstAi = slotFirst[bestSlot]!;
    const extra = slotExtra.get(origSlot);
    const anchorIndices = extra
      ? [firstAi, ...extra].sort(
          (a, b) =>
            seriesMetaById.get(anchors[a]!.seriesId)!.order -
            seriesMetaById.get(anchors[b]!.seriesId)!.order,
        )
      : [firstAi];
    const guide: TooltipGuide = horizontal
      ? { orientation: 'horizontal', x: plot.x, y: coord, length: plot.width }
      : { orientation: 'vertical', x: coord, y: plot.y, length: plot.height };
    return finalizeTooltip(
      index,
      horizontal ? x : coord,
      horizontal ? coord : y,
      anchorIndices,
      firstAi,
      guide,
      onError,
    );
  }

  let anchorIdx = hit ? (index.byRef.get(hit.ref.seriesId)?.[hit.ref.dataIndex] ?? -1) : -1;
  if (anchorIdx < 0) {
    const nearest = findNearestPointHit(index.pointHitIndex, x, y, POINT_HIT_RADIUS);
    if (nearest) anchorIdx = index.byRef.get(nearest.ref.seriesId)?.[nearest.ref.dataIndex] ?? -1;
  }
  return anchorIdx < 0
    ? null
    : finalizeTooltip(index, x, y, [anchorIdx], anchorIdx, undefined, onError);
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
