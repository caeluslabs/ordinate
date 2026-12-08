export interface PointLike {
  readonly x: number;
  readonly y: number;
}

/**
 * Min-max screen-space bucket decimation for monotonic x-ordered segments.
 * Preserves endpoints and per-pixel-column min/max extrema in index order so vertical
 * peaks/valleys remain sharp without distorting backtracking/non-monotonic paths.
 */
export function decimatePoints<T extends PointLike>(
  points: readonly T[],
  pixelWidth: number,
): { readonly points: readonly T[]; readonly decimated: boolean } {
  const n = points.length;
  if (n <= 2 || pixelWidth <= 0) return { points, decimated: false };
  const buckets = Math.max(1, Math.floor(pixelWidth));
  if (n <= Math.max(2, buckets * 2)) return { points, decimated: false };

  let dir = 0;
  for (let i = 1; i < n; i++) {
    const dx = points[i]!.x - points[i - 1]!.x;
    if (dx > 0) {
      if (dir < 0) return { points, decimated: false };
      dir = 1;
    } else if (dx < 0) {
      if (dir > 0) return { points, decimated: false };
      dir = -1;
    }
  }

  const first = points[0]!;
  const last = points[n - 1]!;
  const xMin = Math.min(first.x, last.x);
  const xSpan = Math.abs(last.x - first.x);

  const out: T[] = [first];
  let curBucket = -1;
  let minIdx = -1;
  let maxIdx = -1;

  const flushBucket = (): void => {
    if (minIdx < 0) return;
    const firstIdx = minIdx <= maxIdx ? minIdx : maxIdx;
    const secondIdx = minIdx <= maxIdx ? maxIdx : minIdx;
    const a = points[firstIdx]!;
    if (a !== first && a !== last) out.push(a);
    if (secondIdx !== firstIdx) {
      const b = points[secondIdx]!;
      if (b !== first && b !== last && b !== a) out.push(b);
    }
    minIdx = -1;
    maxIdx = -1;
  };

  for (let i = 0; i < n; i++) {
    const pt = points[i]!;
    const bucket =
      xSpan <= 0
        ? 0
        : Math.min(buckets - 1, Math.max(0, Math.floor(((pt.x - xMin) / xSpan) * buckets)));
    if (bucket !== curBucket) {
      flushBucket();
      curBucket = bucket;
      minIdx = i;
      maxIdx = i;
    } else {
      if (pt.y < points[minIdx]!.y) minIdx = i;
      if (pt.y > points[maxIdx]!.y) maxIdx = i;
    }
  }
  flushBucket();
  if (out[out.length - 1] !== last) out.push(last);

  return { points: out, decimated: out.length < n };
}
