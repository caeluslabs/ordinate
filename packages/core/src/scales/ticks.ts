function niceStepParts(raw: number): readonly [number, number] {
  const exp = Math.floor(Math.log10(raw));
  const magnitude = Number(`1e${exp}`);
  if (!(magnitude > 0)) return [1, exp + 1];
  const fraction = raw / magnitude;
  const nice = fraction < 1.5 ? 1 : fraction < 3 ? 2 : fraction < 7 ? 5 : 10;
  return nice === 10 ? [1, exp + 1] : [nice, exp];
}

const scaleTick = (index: number, nice: number, exp: number): number =>
  Number(`${index * nice}e${exp}`);

function prepareTicks(lo: number, hi: number, targetCount: number, domain: boolean) {
  const count = Math.max(1, Number.isFinite(targetCount) ? targetCount : 5);
  const raw = hi / count - lo / count;
  if (!(raw > 0) || !Number.isFinite(raw)) return null;
  const [nice, exp] = niceStepParts(raw);
  const step = Number(`${nice}e${exp}`);
  if (!(step > 0) || !Number.isFinite(step)) return null;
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

/** Round a raw step to 1, 2, 5 or 10 times a power of ten ("nice numbers"). */
export function niceStep(span: number, targetCount: number): number {
  const raw = span / Math.max(1, Number.isFinite(targetCount) ? targetCount : 5);
  if (!(raw > 0) || !Number.isFinite(raw)) return 0;
  const [nice, exp] = niceStepParts(raw);
  return Number(`${nice}e${exp}`);
}

/** Ticks inside [min, max] at a nice step, so axes read 0, 20, 40 instead of 0, 17.3, 34.6. */
export function niceTicks(min: number, max: number, targetCount = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new RangeError('niceTicks requires finite bounds');
  }
  if (min === max) return [min];
  const [lo, hi] = min < max ? [min, max] : [max, min];
  const prep = prepareTicks(lo, hi, targetCount, false);
  if (!prep) return [lo, hi];
  const ticks: number[] = [];
  for (let i = prep.first; i <= prep.last; i++) {
    const v = scaleTick(i, prep.nice, prep.exp);
    if (Number.isFinite(v) && (ticks.length === 0 || v > ticks[ticks.length - 1]!)) {
      ticks.push(v);
    }
  }
  return ticks.length > 0 ? ticks : [lo, hi];
}

/** Domain widened to whole steps so the data always fits inside the axis: [0, 187] -> [0, 200]. */
export function niceDomain(min: number, max: number, targetCount = 5): [number, number] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new RangeError('niceDomain requires finite bounds');
  }
  if (min === max) return min === 0 ? [0, 1] : [Math.min(0, min), Math.max(0, max)];
  const [lo, hi] = min < max ? [min, max] : [max, min];
  const prep = prepareTicks(lo, hi, targetCount, true);
  if (!prep) return [lo, hi];
  const nLo = scaleTick(prep.first, prep.nice, prep.exp);
  const nHi = scaleTick(prep.last, prep.nice, prep.exp);
  return [
    Number.isFinite(nLo) && nLo <= lo ? nLo : lo,
    Number.isFinite(nHi) && nHi >= hi ? nHi : hi,
  ];
}

/** Nice bin boundaries covering [min, max]: edges[0] <= min, edges[last] >= max, strictly increasing. */
export function niceEdges(min: number, max: number, targetCount = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new RangeError('niceEdges requires finite bounds');
  }
  if (min === max) return [min];
  const [lo, hi] = min < max ? [min, max] : [max, min];
  const prep = prepareTicks(lo, hi, targetCount, true);
  if (!prep || prep.last - prep.first > 1000) return [lo, hi];
  const edges: number[] = [];
  for (let i = prep.first; i <= prep.last; i++) {
    const v = scaleTick(i, prep.nice, prep.exp);
    if (Number.isFinite(v) && (edges.length === 0 || v > edges[edges.length - 1]!)) {
      edges.push(v);
    }
  }
  // prepareTicks applies a 1e-9 tolerance; extend by one step when lo or hi falls just outside.
  if (edges.length > 0 && edges[0]! > lo) {
    const prev = scaleTick(prep.first - 1, prep.nice, prep.exp);
    if (Number.isFinite(prev) && prev < edges[0]!) edges.unshift(prev);
  }
  if (edges.length > 0 && edges[edges.length - 1]! < hi) {
    const next = scaleTick(prep.last + 1, prep.nice, prep.exp);
    if (Number.isFinite(next) && next > edges[edges.length - 1]!) edges.push(next);
  }
  if (edges.length < 2 || edges[0]! > lo || edges[edges.length - 1]! < hi) return [lo, hi];
  return edges;
}
