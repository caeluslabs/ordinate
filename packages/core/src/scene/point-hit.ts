import type { DatumAnchor } from '../compile/series-compiler.js';
import type { HitResult } from './hit-test.js';
import { createGridIndex, visitGridBox, type GridIndex2D } from './spatial-index.js';

/** Default Euclidean hit radius (in CSS px) for markerless point-anchor fallback lookups. */
export const POINT_HIT_RADIUS = 10;

/** Core-owned full-resolution point-anchor index shared by Chart hit testing and tooltip consumers. */
export interface PointHitIndex {
  readonly points: readonly DatumAnchor[];
}

const pointGridCache = new WeakMap<PointHitIndex, GridIndex2D | null>();

export function createPointHitIndex(anchors: readonly DatumAnchor[]): PointHitIndex {
  const points: DatumAnchor[] = [];
  for (let i = 0; i < anchors.length; i++) {
    const anchor = anchors[i]!;
    if (anchor.kind === 'circle') points.push(anchor);
  }
  return { points };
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
  const { points } = index;
  if (points.length === 0 || !Number.isFinite(radius) || radius < 0) return null;

  let grid = pointGridCache.get(index);
  if (grid === undefined) {
    grid = createGridIndex(points.length, (i, out) => {
      const pt = points[i]!;
      out.minX = out.maxX = pt.x;
      out.minY = out.maxY = pt.y;
      return true;
    });
    pointGridCache.set(index, grid);
  }

  let bestDist = radius;
  let bestIdx = -1;
  let best: DatumAnchor | undefined;

  if (!grid) {
    for (let i = 0; i < points.length; i++) {
      const pt = points[i]!;
      const d = Math.hypot(x - pt.x, y - pt.y);
      if (d <= bestDist) {
        bestDist = d;
        best = pt;
      }
    }
  } else {
    visitGridBox(grid, x - radius, y - radius, x + radius, y + radius, (idx) => {
      const pt = points[idx]!;
      const d = Math.hypot(x - pt.x, y - pt.y);
      if (d < bestDist || (d === bestDist && idx > bestIdx)) {
        bestDist = d;
        bestIdx = idx;
        best = pt;
      }
    });
  }

  return best
    ? { ref: { seriesId: best.seriesId, dataIndex: best.dataIndex }, x: best.x, y: best.y }
    : null;
}
