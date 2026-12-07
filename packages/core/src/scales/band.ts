export interface BandScaleOptions {
  /** Shorthand that sets both `paddingInner` and `paddingOuter` (0..1). */
  padding?: number;
  /** Fraction of step reserved for whitespace between bands (0..1). Default 0.1. */
  paddingInner?: number;
  /** Multiple of step reserved before the first and after the last band (>= 0). */
  paddingOuter?: number;
  /** Alignment of bands within outer padding (0 = start, 0.5 = center, 1 = end). Default 0.5. */
  align?: number;
}

export interface BandScale {
  /** Start pixel of the category's band, or undefined when the category is not in the domain. */
  (value: string): number | undefined;
  /** Center pixel of the category's band, or undefined when not in the domain. */
  center(value: string): number | undefined;
  /** Nearest category for a pixel coordinate, or undefined when the domain is empty. */
  invert(pixel: number): string | undefined;
  readonly domain: readonly string[];
  readonly range: readonly [number, number];
  readonly bandwidth: number;
  readonly step: number;
}

export function createBandScale(
  domain: readonly string[],
  range: readonly [number, number],
  options: BandScaleOptions = {},
): BandScale {
  const unique: string[] = [];
  const index = new Map<string, number>();
  for (const item of domain) {
    if (!index.has(item)) {
      index.set(item, unique.length);
      unique.push(item);
    }
  }

  const paddingInner = Math.min(0.999, Math.max(0, options.paddingInner ?? options.padding ?? 0.1));
  const paddingOuter = Math.max(0, options.paddingOuter ?? options.padding ?? paddingInner / 2);
  const align = Math.min(1, Math.max(0, options.align ?? 0.5));

  const [r0, r1] = range;
  const reverse = r1 < r0;
  const lo = reverse ? r1 : r0;
  const hi = reverse ? r0 : r1;
  const n = unique.length;

  const step = n === 0 ? 0 : (hi - lo) / Math.max(1, n - paddingInner + paddingOuter * 2);
  const bandwidth = n === 0 ? 0 : step * (1 - paddingInner);
  const extra = n === 0 ? 0 : hi - lo - step * (n - paddingInner);
  const start = lo + extra * align;

  const bandPos = (i: number): number => (reverse ? start + (n - 1 - i) * step : start + i * step);

  const scale = ((value: string): number | undefined => {
    const i = index.get(value);
    return i === undefined ? undefined : bandPos(i);
  }) as BandScale;

  scale.center = (value: string): number | undefined => {
    const pos = scale(value);
    return pos === undefined ? undefined : pos + bandwidth / 2;
  };

  scale.invert = (pixel: number): string | undefined => {
    if (n === 0 || step === 0) return undefined;
    const raw = Math.floor((pixel - start + (step - bandwidth) / 2) / step);
    const clamped = Math.min(n - 1, Math.max(0, raw));
    return unique[reverse ? n - 1 - clamped : clamped];
  };

  Object.defineProperties(scale, {
    domain: { value: unique },
    range: { value: range },
    bandwidth: { value: bandwidth },
    step: { value: step },
  });
  return scale;
}
