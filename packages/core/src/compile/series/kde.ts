import { invalidOption } from '../../diagnostics/errors.js';
import { checkNumber, isFiniteNum } from '../../normalize/validate.js';

export interface SampleQuantiles {
  readonly min: number;
  readonly q1: number;
  readonly median: number;
  readonly q3: number;
  readonly max: number;
}

export interface KdeCurve {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly maxY: number;
  readonly bandwidth: number;
  readonly lo: number;
  readonly hi: number;
}

const INV_SQRT_2PI = 1 / Math.sqrt(Math.PI * 2);

/** Validates a non-empty array of finite numbers and returns a sorted copy. */
export function sortedFinite(raw: readonly unknown[], path: string): number[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    invalidOption('Sample array must be non-empty', path);
  }
  const out = new Array<number>(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const v: unknown = raw[i];
    out[i] = isFiniteNum(v) ? v : checkNumber(v, `${path}[${i}]`);
  }
  out.sort((a, b) => a - b);
  return out;
}

/** R-7 five-number summary for a sorted non-empty numeric sample. */
export function quantiles(sorted: readonly number[]): SampleQuantiles {
  const n = sorted.length;
  const pick = (p: number): number => {
    const h = (n - 1) * p;
    const lo = Math.floor(h);
    const hi = Math.ceil(h);
    const a = sorted[lo]!;
    const b = sorted[hi]!;
    return a + (h - lo) * (b - a);
  };
  return {
    min: sorted[0]!,
    q1: pick(0.25),
    median: pick(0.5),
    q3: pick(0.75),
    max: sorted[n - 1]!,
  };
}

/** Silverman's rule-of-thumb bandwidth with safe fallback for constant or tiny samples. */
export function silvermanBandwidth(sorted: readonly number[], q1: number, q3: number): number {
  const n = sorted.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += sorted[i]!;
  const mean = sum / n;
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const d = sorted[i]! - mean;
    variance += d * d;
  }
  const std = n > 1 ? Math.sqrt(variance / (n - 1)) : 0;
  const iqr = q3 - q1;
  const sigma = iqr > 0 && std > 0 ? Math.min(std, iqr / 1.34) : std || iqr / 1.34;
  if (sigma > 0 && Number.isFinite(sigma)) {
    const bw = 0.9 * sigma * Math.pow(n, -0.2);
    if (bw > 0 && Number.isFinite(bw)) return bw;
  }
  const span = sorted[n - 1]! - sorted[0]!;
  return span > 0 && Number.isFinite(span)
    ? span / 6
    : Math.max(0.5, Math.abs(sorted[0]!) * 0.05 || 1);
}

/** Evaluates a normalized Gaussian kernel density estimate over a padded sample range. */
export function gaussianKde(
  sorted: readonly number[],
  explicitBandwidth?: number,
  steps = 48,
  padFactor = 1.5,
  positiveOnly = false,
): KdeCurve {
  const { q1, q3, min, max } = quantiles(sorted);
  const bw =
    explicitBandwidth !== undefined && explicitBandwidth > 0
      ? explicitBandwidth
      : silvermanBandwidth(sorted, q1, q3);
  const pad = bw * padFactor;
  const lo = positiveOnly && min > 0 ? Math.max(min * 0.5, min - pad) : min - pad;
  const hi = max + pad;
  const count = Math.max(2, steps);
  const xs = new Array<number>(count);
  const ys = new Array<number>(count);
  const norm = INV_SQRT_2PI / (sorted.length * bw),
    cut = 6 * bw;
  const span = hi - lo;
  const step = Number.isFinite(span) ? span / (count - 1) : 0;
  let maxY = 0,
    start = 0;
  for (let k = 0; k < count; k++) {
    const x = k === count - 1 ? hi : lo + k * step;
    while (start < sorted.length && sorted[start]! < x - cut) start++;
    let sum = 0;
    for (let i = start; i < sorted.length && sorted[i]! <= x + cut; i++) {
      const z = (x - sorted[i]!) / bw;
      sum += Math.exp(-0.5 * z * z);
    }
    const y = sum * norm;
    xs[k] = x;
    ys[k] = y;
    if (y > maxY) maxY = y;
  }
  return { xs, ys, maxY: maxY > 0 ? maxY : 1, bandwidth: bw, lo, hi };
}
