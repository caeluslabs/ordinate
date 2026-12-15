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
): number[] | undefined {
  const n = end - start;
  const buckets = Math.max(1, Math.floor(pixelWidth));
  if (n <= buckets * 2 || pixelWidth <= 0) return;
  const first = xs[start]!;
  const last = xs[end - 1]!;
  const xMin = Math.min(first, last);
  const xSpan = Math.abs(last - first);
  const out = [start];
  let curBucket = -1;
  let minIdx = -1;
  let maxIdx = -1;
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
    if (last >= first ? x < prev : x > prev) return;
    prev = x;
    const bucket =
      xSpan === 0 ? 0 : Math.min(buckets - 1, Math.floor(((x - xMin) / xSpan) * buckets));
    if (bucket !== curBucket) {
      flushBucket();
      curBucket = bucket;
      minIdx = maxIdx = i;
    } else {
      if (ys[i]! < ys[minIdx]!) minIdx = i;
      if (ys[i]! > ys[maxIdx]!) maxIdx = i;
    }
  }
  flushBucket();
  out.push(end - 1);
  return out.length < n ? out : undefined;
}
