import type { AnchorColumns, DatumAnchor } from '../compile/series-compiler.js';
import type { Rect } from '../layout/types.js';
import { containsPoint } from './bounds.js';
import type { HitResult } from './hit-test.js';
import { createGridIndex, visitGridBox, type GridIndex2D } from './spatial-index.js';
import type { Scene } from './types.js';

/** Default Euclidean hit radius (in CSS px) for markerless point-anchor fallback lookups. */
export const POINT_HIT_RADIUS = 10;

const ANCHOR_COLS = Symbol.for('ordinate.anchorCols');
const KIND_NAMES = ['rect', 'circle', 'arc'] as const;

export function getAnchorCols(anchors: readonly DatumAnchor[]): AnchorColumns | undefined {
  return (anchors as { readonly [ANCHOR_COLS]?: AnchorColumns })[ANCHOR_COLS];
}

export function materializeAnchor(cols: AnchorColumns, i: number): DatumAnchor {
  const si = cols.seriesIndices[i]!;
  const di = cols.dataIndices[i]!;
  const val = cols.values[i]!;
  const pieTotal = cols.pieTotals?.[i];
  return {
    seriesId: cols.seriesIds[si]!,
    dataIndex: di,
    key: cols.keys ? (cols.keys[i] ?? di) : di,
    x: cols.xs[i]!,
    y: cols.ys[i]!,
    color: cols.colors?.[i] ?? cols.seriesColors[si]!,
    kind: KIND_NAMES[cols.kinds[i]!]!,
    value: Number.isNaN(val) ? null : val,
    ...(pieTotal !== undefined && !Number.isNaN(pieTotal) && { pieTotal }),
  };
}

/** Returns an Array-compatible lazy Proxy view backed by `getItem(index)`. */
export function makeLazyArrayView<T>(
  len: number,
  getItem: (index: number) => T,
  target: T[] = [],
): readonly T[] {
  return new Proxy(target, {
    get(target, prop, receiver) {
      if (prop === 'length') return len;
      if (prop === Symbol.iterator) {
        return function* () {
          for (let i = 0; i < len; i++) yield getItem(i);
        };
      }
      if (typeof prop === 'string') {
        const n = +prop;
        if (Number.isInteger(n) && n >= 0 && n < len && String(n) === prop) return getItem(n);
      }
      return Reflect.get(target, prop, receiver);
    },
    has(target, prop) {
      const n = typeof prop === 'string' ? +prop : -1;
      return (
        (Number.isInteger(n) && n >= 0 && n < len && String(n) === prop) ||
        Reflect.has(target, prop)
      );
    },
  });
}

export function wrapAnchorColumns(cols: AnchorColumns): readonly DatumAnchor[] {
  const target: DatumAnchor[] = [];
  Object.defineProperty(target, ANCHOR_COLS, { value: cols });
  return makeLazyArrayView(cols.count, (i) => materializeAnchor(cols, i), target);
}

/** Core-owned full-resolution point-anchor index shared by Chart hit testing and tooltip consumers. */
export interface PointHitIndex {
  readonly count: number;
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly dataIndices: Int32Array;
  readonly seriesIndices: Uint32Array;
  readonly seriesIds: readonly string[];
  readonly seriesClips?: readonly (Rect | undefined)[];
  readonly points: readonly DatumAnchor[];
  readonly clips?: ReadonlyMap<string, Rect>;
}

const pointGridCache = new WeakMap<PointHitIndex, GridIndex2D | null>();

export function createPointHitIndex(anchors: readonly DatumAnchor[], scene?: Scene): PointHitIndex {
  const clips = new Map<string, Rect>();
  for (const g of scene?.root.children ?? []) {
    if (g.kind === 'group' && g.clip && g.id?.startsWith('series-'))
      clips.set(g.id.slice(7), g.clip);
  }
  const hasClips = clips.size > 0;
  const cols = getAnchorCols(anchors);
  if (cols) {
    if (!hasClips && cols.allCircle) {
      return {
        count: cols.count,
        xs: cols.xs,
        ys: cols.ys,
        dataIndices: cols.dataIndices,
        seriesIndices: cols.seriesIndices,
        seriesIds: cols.seriesIds,
        points: anchors,
      };
    }
    const seriesClips = hasClips ? cols.seriesIds.map((id) => clips.get(id)) : undefined;
    const kept: number[] = [];
    for (let i = 0; i < cols.count; i++) {
      if (cols.kinds[i] !== 1) continue;
      const clip = seriesClips?.[cols.seriesIndices[i]!];
      if (clip && !containsPoint(clip, cols.xs[i]!, cols.ys[i]!)) continue;
      kept.push(i);
    }
    const count = kept.length;
    const xs = new Float64Array(count);
    const ys = new Float64Array(count);
    const dataIndices = new Int32Array(count);
    const seriesIndices = new Uint32Array(count);
    for (let k = 0; k < count; k++) {
      const i = kept[k]!;
      xs[k] = cols.xs[i]!;
      ys[k] = cols.ys[i]!;
      dataIndices[k] = cols.dataIndices[i]!;
      seriesIndices[k] = cols.seriesIndices[i]!;
    }
    return {
      count,
      xs,
      ys,
      dataIndices,
      seriesIndices,
      seriesIds: cols.seriesIds,
      ...(seriesClips !== undefined && { seriesClips }),
      points: makeLazyArrayView(count, (k) => materializeAnchor(cols, kept[k]!)),
      ...(hasClips && { clips }),
    };
  }

  const points: DatumAnchor[] = [];
  const seriesIds: string[] = [];
  const seriesClips: (Rect | undefined)[] | undefined = hasClips ? [] : undefined;
  const seriesMap = new Map<string, number>();

  for (const anchor of anchors) {
    if (anchor.kind !== 'circle') continue;
    const clip = hasClips ? clips.get(anchor.seriesId) : undefined;
    if (clip && !containsPoint(clip, anchor.x, anchor.y)) continue;
    points.push(anchor);
    if (!seriesMap.has(anchor.seriesId)) {
      seriesMap.set(anchor.seriesId, seriesIds.length);
      seriesIds.push(anchor.seriesId);
      seriesClips?.push(clip);
    }
  }

  const count = points.length;
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const dataIndices = new Int32Array(count);
  const seriesIndices = new Uint32Array(count);
  let lastSid = '';
  let lastSIdx = 0;
  for (let i = 0; i < count; i++) {
    const pt = points[i]!;
    xs[i] = pt.x;
    ys[i] = pt.y;
    dataIndices[i] = pt.dataIndex;
    if (pt.seriesId !== lastSid) {
      lastSid = pt.seriesId;
      lastSIdx = seriesMap.get(lastSid)!;
    }
    seriesIndices[i] = lastSIdx;
  }

  return {
    count,
    xs,
    ys,
    dataIndices,
    seriesIndices,
    seriesIds,
    ...(seriesClips !== undefined && { seriesClips }),
    points,
    ...(hasClips && { clips }),
  };
}

/**
 * Nearest point (`kind === 'circle'`) datum anchor within inclusive Euclidean distance `radius`.
 * Ties break in favor of the later anchor in compile (painter's) order.
 */
export function findNearestPointHit(
  index: PointHitIndex,
  x: number,
  y: number,
  radius = POINT_HIT_RADIUS,
): HitResult | null {
  const { count, xs, ys, dataIndices, seriesIndices, seriesIds, seriesClips } = index;
  if (count === 0 || !Number.isFinite(radius) || radius < 0) return null;

  let grid = pointGridCache.get(index);
  if (grid === undefined) {
    grid = createGridIndex(count, (i, out) => {
      out.minX = out.maxX = xs[i]!;
      out.minY = out.maxY = ys[i]!;
      return true;
    });
    pointGridCache.set(index, grid);
  }

  let bestDist = radius;
  let bestIdx = -1;
  const check = (idx: number): void => {
    const clip = seriesClips?.[seriesIndices[idx]!];
    if (clip && !containsPoint(clip, x, y)) return;
    const dx = x - xs[idx]!;
    const dy = y - ys[idx]!;
    if (Math.abs(dx) > bestDist || Math.abs(dy) > bestDist) return;
    const d = Math.hypot(dx, dy);
    if (d < bestDist || (d === bestDist && idx > bestIdx)) {
      bestDist = d;
      bestIdx = idx;
    }
  };

  if (grid) visitGridBox(grid, x - radius, y - radius, x + radius, y + radius, check);
  else for (let i = 0; i < count; i++) check(i);

  return bestIdx < 0
    ? null
    : {
        ref: { seriesId: seriesIds[seriesIndices[bestIdx]!]!, dataIndex: dataIndices[bestIdx]! },
        x: xs[bestIdx]!,
        y: ys[bestIdx]!,
      };
}
