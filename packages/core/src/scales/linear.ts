export interface LinearScale {
  /** Data value to pixel. */
  (value: number): number;
  invert(pixel: number): number;
  readonly domain: readonly [number, number];
  readonly range: readonly [number, number];
}

export function createLinearScale(
  domain: readonly [number, number],
  range: readonly [number, number],
  options: { clamp?: boolean } = {},
): LinearScale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  const clamp = (t: number): number => (options.clamp ? Math.min(1, Math.max(0, t)) : t);

  const scale = ((value: number): number => {
    const t = span === 0 ? 0 : clamp((value - d0) / span);
    return r0 + t * (r1 - r0);
  }) as LinearScale;

  scale.invert = (pixel: number): number => {
    const rangeSpan = r1 - r0;
    const t = rangeSpan === 0 ? 0 : clamp((pixel - r0) / rangeSpan);
    return d0 + t * span;
  };
  Object.defineProperty(scale, 'domain', { value: domain });
  Object.defineProperty(scale, 'range', { value: range });
  return scale;
}
