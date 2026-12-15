import { createLinearScale } from './linear.js';
import { niceStep, niceTicks } from './ticks.js';

export interface LogScale {
  /** Positive data value to pixel (returns `NaN` for `<= 0` or non-finite values). */
  (value: number): number;
  invert(pixel: number): number;
  readonly domain: readonly [number, number];
  readonly range: readonly [number, number];
  readonly base: number;
}

type LogFn = (v: number) => number;

function setupLog(
  min: number,
  max: number,
  base: number,
): readonly [LogFn, LogFn, readonly [number, number]] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max <= 0) {
    throw new RangeError('Log scale requires finite strictly positive bounds');
  }
  if (!Number.isFinite(base) || base <= 1) {
    throw new RangeError('Log scale requires a finite base > 1');
  }
  const ordered: readonly [number, number] = min <= max ? [min, max] : [max, min];
  if (base === 10) {
    return [Math.log10, (e) => (Number.isInteger(e) ? Number(`1e${e}`) : 10 ** e), ordered];
  }
  if (base === 2) return [Math.log2, (e) => 2 ** e, ordered];
  const ln = Math.log(base);
  return [(v) => Math.log(v) / ln, (e) => base ** e, ordered];
}

function floorExp(v: number, log: LogFn, pow: LogFn): number {
  let p = Math.floor(log(v));
  while (Number.isSafeInteger(p) && pow(p + 1) <= v) p++;
  while (Number.isSafeInteger(p) && pow(p) > v && pow(p - 1) > 0) p--;
  return p;
}

function ceilExp(v: number, log: LogFn, pow: LogFn): number {
  let p = Math.ceil(log(v));
  while (Number.isSafeInteger(p) && pow(p - 1) >= v) p--;
  while (Number.isSafeInteger(p) && pow(p) < v && Number.isFinite(pow(p + 1))) p++;
  return p;
}

export function createLogScale(
  domain: readonly [number, number],
  range: readonly [number, number],
  options: { clamp?: boolean; base?: number } = {},
): LogScale {
  const [d0, d1] = domain;
  const base = options.base ?? 10;
  const [log, pow] = setupLog(d0, d1, base);
  const linear = createLinearScale([log(d0), log(d1)], range, options);

  const scale = ((value: number): number =>
    Number.isFinite(value) && value > 0 ? linear(log(value)) : Number.NaN) as LogScale;

  scale.invert = (pixel: number): number => {
    const e = linear.invert(pixel);
    return e === linear.domain[0] ? d0 : e === linear.domain[1] ? d1 : pow(e);
  };

  Object.defineProperties(scale, {
    domain: { value: domain },
    range: { value: range },
    base: { value: base },
  });
  return scale;
}

/** Domain widened to whole powers of `base` so positive data fits cleanly inside the axis. */
export function niceLogDomain(min: number, max: number, base = 10): [number, number] {
  const [log, pow, [lo, hi]] = setupLog(min, max, base);
  let pLo = floorExp(lo, log, pow);
  let pHi = ceilExp(hi, log, pow);
  if (pLo === pHi) {
    if (Number.isFinite(pow(pHi + 1))) pHi++;
    else if (pow(pLo - 1) > 0) pLo--;
  }
  const nLo = pow(pLo);
  const nHi = pow(pHi);
  return [nLo > 0 ? nLo : lo, Number.isFinite(nHi) ? nHi : hi];
}

/** Logarithmic ticks inside `[min, max]`, adapting from multi-decade powers to 1-2-5 or linear fallback. */
export function logTicks(min: number, max: number, targetCount = 5, base = 10): number[] {
  const [log, pow, [lo, hi]] = setupLog(min, max, base);
  if (lo === hi) return [lo];
  const count = Math.max(1, Number.isFinite(targetCount) ? targetCount : 5);
  const first = ceilExp(lo, log, pow);
  const last = floorExp(hi, log, pow);
  const safeExp = Number.isSafeInteger(first) && Number.isSafeInteger(last);
  const numPows = safeExp ? Math.max(0, last - first + 1) : 0;

  if (safeExp && numPows > Math.ceil(count * 1.5)) {
    const step = Math.max(1, Math.round(niceStep(last - first, count)));
    const ticks: number[] = [];
    for (let e = Math.ceil(first / step) * step; e <= last; e += step) {
      const v = pow(e);
      if (v >= lo && v <= hi && Number.isFinite(v)) ticks.push(v);
    }
    return ticks.length > 0 ? ticks : [pow(first), pow(last)];
  }

  const powers = (): number[] => {
    const out: number[] = [];
    for (let e = first; e <= last; e++) {
      const v = pow(e);
      if (v > 0 && Number.isFinite(v)) out.push(v);
    }
    return out;
  };

  if (safeExp && numPows >= Math.min(3, count)) return powers();

  const sub: number[] = [];
  if (base === 10) {
    const eLo = Math.floor(log(lo));
    const eHi = Math.floor(log(hi));
    for (let e = eLo; e <= eHi; e++) {
      for (const m of [1, 2, 5]) {
        const v = Number(`${m}e${e}`);
        if (v > 0 && Number.isFinite(v) && v >= lo && v <= hi) sub.push(v);
      }
    }
    if (sub.length >= Math.min(3, count)) return sub;
  }

  const lin = niceTicks(lo, hi, count).filter((t) => t > 0 && t >= lo && t <= hi);
  if (lin.length >= 2) return lin;
  if (sub.length > 0) return sub;
  if (numPows > 0) return powers();
  return [lo, hi];
}
