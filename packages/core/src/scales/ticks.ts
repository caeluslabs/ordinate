import { isFiniteNum } from '../normalize/validate.js';
export const tickCount = (count: number) => Math.max(1, isFiniteNum(count) ? count : 5);

function niceStepParts(raw: number): readonly [number, number] {
  const exp = Math.floor(Math.log10(raw));
  const magnitude = Number(`1e${exp}`);
  if (!(magnitude > 0)) return [1, exp + 1];
  const fraction = raw / magnitude;
  const nice = fraction < 1.5 ? 1 : fraction < 3 ? 2 : fraction < 7 ? 5 : 10;
  return nice === 10 ? [1, exp + 1] : [nice, exp];
}

export const scaleTick = (index: number, nice: number, exp: number): number =>
  Number(`${index * nice}e${exp}`);

export function prepareTicks(lo: number, hi: number, targetCount: number, domain: boolean) {
  const count = tickCount(targetCount);
  const raw = hi / count - lo / count;
  if (!(raw > 0) || !isFiniteNum(raw)) return null;
  const [nice, exp] = niceStepParts(raw);
  const step = Number(`${nice}e${exp}`);
  if (!(step > 0) || !isFiniteNum(step)) return null;
  const first = (domain ? Math.floor : Math.ceil)(lo / step + (domain ? 1e-9 : -1e-9));
  const last = (domain ? Math.ceil : Math.floor)(hi / step + (domain ? -1e-9 : 1e-9));
  const maxIndex = Math.floor(Number.MAX_SAFE_INTEGER / nice);
  if (
    !Number.isSafeInteger(first) ||
    !Number.isSafeInteger(last) ||
    Math.abs(first) > maxIndex ||
    Math.abs(last) > maxIndex
  ) {
    return null;
  }
  return { nice, exp, first, last };
}

/** Finite, strictly increasing values shared by linear axes and histogram bins. */
export function tickValues(prep: NonNullable<ReturnType<typeof prepareTicks>>): number[] {
  const ticks: number[] = [];
  for (let i = prep.first; i <= prep.last; i++) {
    const v = scaleTick(i, prep.nice, prep.exp);
    if (isFiniteNum(v) && (ticks.length === 0 || v > ticks[ticks.length - 1]!)) {
      ticks.push(v);
    }
  }
  return ticks;
}

/** Round a raw step to 1, 2, 5 or 10 times a power of ten ("nice numbers"). */
export function niceStep(span: number, targetCount: number): number {
  const raw = span / tickCount(targetCount);
  if (!(raw > 0) || !isFiniteNum(raw)) return 0;
  const [nice, exp] = niceStepParts(raw);
  return Number(`${nice}e${exp}`);
}

/** Ticks inside [min, max] at a nice step, so axes read 0, 20, 40 instead of 0, 17.3, 34.6. */
export function niceTicks(min: number, max: number, targetCount = 5): number[] {
  if (!isFiniteNum(min) || !isFiniteNum(max)) {
    throw new RangeError('niceTicks requires finite bounds');
  }
  if (min === max) return [min];
  const [lo, hi] = min < max ? [min, max] : [max, min];
  const prep = prepareTicks(lo, hi, targetCount, false);
  if (!prep) return [lo, hi];
  const ticks = tickValues(prep);
  return ticks.length > 0 ? ticks : [lo, hi];
}

/** Domain widened to whole steps so the data always fits inside the axis: [0, 187] -> [0, 200]. */
export function niceDomain(min: number, max: number, targetCount = 5): [number, number] {
  if (!isFiniteNum(min) || !isFiniteNum(max)) {
    throw new RangeError('niceDomain requires finite bounds');
  }
  if (min === max) return min === 0 ? [0, 1] : [Math.min(0, min), Math.max(0, max)];
  const [lo, hi] = min < max ? [min, max] : [max, min];
  const prep = prepareTicks(lo, hi, targetCount, true);
  if (!prep) return [lo, hi];
  const nLo = scaleTick(prep.first, prep.nice, prep.exp);
  const nHi = scaleTick(prep.last, prep.nice, prep.exp);
  return [isFiniteNum(nLo) && nLo <= lo ? nLo : lo, isFiniteNum(nHi) && nHi >= hi ? nHi : hi];
}
