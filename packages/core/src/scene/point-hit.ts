import type { AnchorColumns } from '../compile/series-compiler.js';
import type { Rect } from '../layout/types.js';
import { containsPoint } from './bounds.js';
import type { HitResult } from './hit-test.js';
import { createGridIndex, visitGridBox, type GridIndex2D } from './spatial-index.js';
import type { Scene } from './types.js';

/** Default Euclidean hit radius (in CSS px) for markerless point-anchor fallback lookups. */
export const POINT_HIT_RADIUS = 10;

/** Core-owned full-resolution point-anchor index shared by Chart hit testing and tooltip consumers. */
export interface PointGeometry {
  readonly count: number;
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly dataIndices: Int32Array;
  readonly seriesIndices?: Uint32Array;
  readonly seriesIds: readonly string[];
  readonly seriesClips?: readonly (Rect | undefined)[];
  readonly kept?: readonly number[];
  readonly clips?: ReadonlyMap<string, Rect>;
}

const pointGridCache = new WeakMap<PointGeometry, GridIndex2D | null>();

export function indexPoints(cols: AnchorColumns, scene?: Scene): PointGeometry {
  const clips = new Map<string, Rect>();
  for (const g of scene?.root.children ?? []) {
    if (g.kind === 'group' && g.clip && g.id?.startsWith('series-'))
      clips.set(g.id.slice(7), g.clip);
  }
  const hasClips = clips.size > 0;
  if (!hasClips && cols.allCircle) {
    return {
      count: cols.count,
      xs: cols.xs,
      ys: cols.ys,
      dataIndices: cols.dataIndices,
      ...(cols.seriesIndices && { seriesIndices: cols.seriesIndices }),
      seriesIds: cols.seriesIds,
    };
  }
  const seriesClips = hasClips ? cols.seriesIds.map((id) => clips.get(id)) : undefined;
  const { kinds, seriesIndices: colSeriesIndices } = cols;
  const hasCircle = kinds !== undefined || (cols.kindCode ?? (cols.allCircle ? 1 : 0)) === 1;
  const kept: number[] = [];
  if (hasCircle) {
    for (let i = 0; i < cols.count; i++) {
      if (kinds && kinds[i] !== 1) continue;
      const clip = seriesClips?.[colSeriesIndices ? colSeriesIndices[i]! : 0];
      if (clip && !containsPoint(clip, cols.xs[i]!, cols.ys[i]!)) continue;
      kept.push(i);
    }
  }
  const count = kept.length;
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const dataIndices = new Int32Array(count);
  const seriesIndices = colSeriesIndices ? new Uint32Array(count) : undefined;
  for (let k = 0; k < count; k++) {
    const i = kept[k]!;
    xs[k] = cols.xs[i]!;
    ys[k] = cols.ys[i]!;
    dataIndices[k] = cols.dataIndices[i]!;
    if (seriesIndices) seriesIndices[k] = colSeriesIndices![i]!;
  }
  return {
    count,
    xs,
    ys,
    dataIndices,
    ...(seriesIndices && { seriesIndices }),
    seriesIds: cols.seriesIds,
    ...(seriesClips !== undefined && { seriesClips }),
    kept,
    ...(hasClips && { clips }),
  };
}

/**
 * Nearest point (`kind === 'circle'`) datum anchor within inclusive Euclidean distance `radius`.
 * Ties break in favor of the later anchor in compile (painter's) order.
 */
export function findNearestPointHit(
  index: PointGeometry,
  x: number,
  y: number,
  radius = POINT_HIT_RADIUS,
): HitResult | null {
  const { count, xs, ys, dataIndices, seriesIndices, seriesIds, seriesClips } = index;
  if (count === 0 || !Number.isFinite(radius) || radius < 0) return null;

  let grid = pointGridCache.get(index);
  if (grid === undefined) {
    grid = createGridIndex(count, index);
    pointGridCache.set(index, grid);
  }

  let bestDist = radius;
  let bestIdx = -1;
  const check = (idx: number): void => {
    const clip = seriesClips?.[seriesIndices ? seriesIndices[idx]! : 0];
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
        ref: {
          seriesId: seriesIds[seriesIndices ? seriesIndices[bestIdx]! : 0]!,
          dataIndex: dataIndices[bestIdx]!,
        },
        x: xs[bestIdx]!,
        y: ys[bestIdx]!,
      };
}
