import type { DatumAnchor } from '../compile/series-compiler.js';
import type { Rect } from '../layout/types.js';
import { containsPoint } from './bounds.js';
import type { HitResult } from './hit-test.js';
import { createGridIndex, visitGridBox, type GridIndex2D } from './spatial-index.js';
import type { Scene } from './types.js';

/** Default Euclidean hit radius (in CSS px) for markerless point-anchor fallback lookups. */
export const POINT_HIT_RADIUS = 10;

/** Core-owned full-resolution point-anchor index shared by Chart hit testing and tooltip consumers. */
export interface PointHitIndex {
  readonly points: readonly DatumAnchor[];
  readonly clips?: ReadonlyMap<string, Rect>;
}

const pointGridCache = new WeakMap<PointHitIndex, GridIndex2D | null>();

export function createPointHitIndex(anchors: readonly DatumAnchor[], scene?: Scene): PointHitIndex {
  const clips = new Map<string, Rect>();
  for (const group of scene?.root.children ?? []) {
    if (group.kind === 'group' && group.clip && group.id?.startsWith('series-')) {
      clips.set(group.id.slice(7), group.clip);
    }
  }
  const points: DatumAnchor[] = [];
  for (const anchor of anchors) {
    if (anchor.kind !== 'circle') continue;
    const clip = clips.get(anchor.seriesId);
    if (!clip || containsPoint(clip, anchor.x, anchor.y)) points.push(anchor);
  }
  return { points, ...(clips.size > 0 && { clips }) };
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
  const check = (idx: number): void => {
    const pt = points[idx]!;
    const clip = index.clips?.get(pt.seriesId);
    if (clip && !containsPoint(clip, x, y)) return;
    const d = Math.hypot(x - pt.x, y - pt.y);
    if (d < bestDist || (d === bestDist && idx > bestIdx)) {
      bestDist = d;
      bestIdx = idx;
    }
  };

  if (grid) {
    visitGridBox(grid, x - radius, y - radius, x + radius, y + radius, check);
  } else {
    for (let i = 0; i < points.length; i++) check(i);
  }

  const best = points[bestIdx];
  return best
    ? { ref: { seriesId: best.seriesId, dataIndex: best.dataIndex }, x: best.x, y: best.y }
    : null;
}
