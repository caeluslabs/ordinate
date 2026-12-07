/** Round a raw step to 1, 2, 5 or 10 times a power of ten ("nice numbers"). */
export function niceStep(span: number, targetCount: number): number {
  const raw = span / Math.max(1, targetCount);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / magnitude;
  const nice = fraction < 1.5 ? 1 : fraction < 3 ? 2 : fraction < 7 ? 5 : 10;
  return nice * magnitude;
}

/** Ticks inside [min, max] at a nice step, so axes read 0, 20, 40 instead of 0, 17.3, 34.6. */
export function niceTicks(min: number, max: number, targetCount = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new RangeError('niceTicks requires finite bounds');
  }
  if (min === max) return [min];
  const [lo, hi] = min < max ? [min, max] : [max, min];
  const step = niceStep(hi - lo, targetCount);
  const first = Math.ceil(lo / step - 1e-9);
  const last = Math.floor(hi / step + 1e-9);
  const ticks: number[] = [];
  for (let i = first; i <= last; i++) {
    ticks.push(Number((i * step).toPrecision(12))); // strip float noise: 0.6000000000000001 -> 0.6
  }
  return ticks;
}

/** Domain widened to whole steps so the data always fits inside the axis: [0, 187] -> [0, 200]. */
export function niceDomain(min: number, max: number, targetCount = 5): [number, number] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new RangeError('niceDomain requires finite bounds');
  }
  if (min === max) return min === 0 ? [0, 1] : [Math.min(0, min), Math.max(0, max)];
  const [lo, hi] = min < max ? [min, max] : [max, min];
  const step = niceStep(hi - lo, targetCount);
  return [
    Number((Math.floor(lo / step + 1e-9) * step).toPrecision(12)),
    Number((Math.ceil(hi / step - 1e-9) * step).toPrecision(12)),
  ];
}
