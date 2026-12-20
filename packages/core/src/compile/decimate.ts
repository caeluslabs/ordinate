/**
 * Min-max screen-space bucket decimation for monotonic x-ordered segments.
 * Preserves endpoints and per-pixel-column min/max extrema in index order so vertical
 * peaks/valleys remain sharp without distorting backtracking/non-monotonic paths.
 */
export function decimateIndices(
  xs: Float64Array,
  ys: Float64Array,
  start: number,
  end: number,
  pixelWidth: number,
  viewMin?: number,
  viewMax?: number,
): number[] | undefined {
  const n = end - start;
  if (n <= 2 || pixelWidth <= 0) return;
  const first = xs[start]!;
  const last = xs[end - 1]!;
  const ascending = last >= first;
  const xMin = ascending ? first : last;
  const xMax = ascending ? last : first;
  const clipped =
    viewMin !== undefined && viewMax !== undefined && (xMin < viewMin || xMax > viewMax);
  const buckets = Math.max(
    1,
    Math.floor(clipped ? Math.min(xMax, viewMax) - Math.max(xMin, viewMin) : pixelWidth),
  );
  if (n <= buckets * 2) return;
  const xLo = clipped ? Math.max(xMin, viewMin) : xMin;
  const xSpan = clipped ? Math.min(xMax, viewMax) - xLo : xMax - xMin;
  let left = -1;
  let right = -1;
  const out: number[] = [];
  let curBucket = -1;
  let minIdx = -1;
  let maxIdx = -1;
  // Keep extrema in registers instead of re-reading two indirect coordinates per sample.
  let low = 0;
  let high = 0;
  const flushBucket = () => {
    if (minIdx < 0) return;
    const a = Math.min(minIdx, maxIdx);
    const b = Math.max(minIdx, maxIdx);
    if (a !== start && a !== end - 1) out.push(a);
    if (b !== start && b !== end - 1 && b !== a) out.push(b);
  };
  let prev = first;
  for (let i = start; i < end; i++) {
    const x = xs[i]!;
    if (ascending ? x < prev : x > prev) return;
    prev = x;
    if (clipped) {
      if (x < viewMin || x > viewMax) {
        if (x < viewMin === ascending) left = i;
        else if (right < 0) right = i;
        continue;
      }
    }
    const bucket =
      xSpan === 0 ? 0 : Math.min(buckets - 1, Math.floor(((x - xLo) / xSpan) * buckets));
    const y = ys[i]!;
    if (bucket !== curBucket) {
      flushBucket();
      curBucket = bucket;
      minIdx = maxIdx = i;
      low = high = y;
    } else if (y < low) {
      minIdx = i;
      low = y;
    } else if (y > high) {
      maxIdx = i;
      high = y;
    }
  }
  flushBucket();
  const prefix: number[] = [];
  const needStart = !clipped || (first >= viewMin && first <= viewMax);
  if (left >= 0 && (!needStart || left !== start) && out[0] !== left) prefix.push(left);
  if (needStart && out[0] !== start) prefix.push(start);
  if (!clipped || (last >= viewMin && last <= viewMax)) out.push(end - 1);
  if (right >= 0 && out[out.length - 1] !== right) out.push(right);
  const result = prefix.length ? [...prefix, ...out] : out;
  return result.length < n ? result : undefined;
}
