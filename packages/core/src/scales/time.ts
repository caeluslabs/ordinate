import { createLinearScale } from './linear.js';
import { niceStep } from './ticks.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

interface TimeInterval {
  readonly approxMs: number;
  floor(ms: number, utc: boolean): number;
  ceil(ms: number, utc: boolean): number;
  next(ms: number, utc: boolean): number;
}

function fixedInterval(ms: number): TimeInterval {
  return {
    approxMs: ms,
    floor: (t) => Math.floor(t / ms) * ms,
    ceil: (t) => Math.ceil(t / ms) * ms,
    next: (t) => t + ms,
  };
}

function calendarInterval(step: number, years = false): TimeInterval {
  const boundary = (t: number, utc: boolean, next: boolean): number => {
    const d = new Date(t);
    let y = utc ? d.getUTCFullYear() : d.getFullYear();
    let m = 0;
    if (years) {
      y = next ? y + step : Math.floor(y / step) * step;
    } else {
      m = utc ? d.getUTCMonth() : d.getMonth();
      m = next ? m + step : Math.floor(m / step) * step;
    }
    return utc ? Date.UTC(y, m, 1) : new Date(y, m, 1).getTime();
  };
  const floor = (t: number, utc: boolean) => boundary(t, utc, false);
  const next = (t: number, utc: boolean) => boundary(t, utc, true);
  return {
    approxMs: step * (years ? YEAR : MONTH),
    floor,
    ceil: (t, utc) => {
      const f = floor(t, utc);
      return f < t ? next(f, utc) : f;
    },
    next,
  };
}

const INTERVALS: readonly TimeInterval[] = [
  fixedInterval(SECOND),
  fixedInterval(5 * SECOND),
  fixedInterval(15 * SECOND),
  fixedInterval(30 * SECOND),
  fixedInterval(MINUTE),
  fixedInterval(5 * MINUTE),
  fixedInterval(15 * MINUTE),
  fixedInterval(30 * MINUTE),
  fixedInterval(HOUR),
  fixedInterval(3 * HOUR),
  fixedInterval(6 * HOUR),
  fixedInterval(12 * HOUR),
  fixedInterval(DAY),
  fixedInterval(2 * DAY),
  fixedInterval(7 * DAY),
  calendarInterval(1),
  calendarInterval(3),
  calendarInterval(6),
  calendarInterval(1, true),
];

function chooseInterval(spanMs: number, targetCount: number): TimeInterval {
  const safeCount = Math.max(1, Number.isFinite(targetCount) ? targetCount : 5);
  const target = spanMs / safeCount;
  if (target < SECOND) return fixedInterval(Math.max(1, niceStep(spanMs, safeCount)));
  if (target > YEAR)
    return calendarInterval(Math.max(1, Math.round(niceStep(spanMs / YEAR, safeCount))), true);
  let best = INTERVALS[0]!;
  let bestRatio = Infinity;
  for (const interval of INTERVALS) {
    const ratio = Math.max(interval.approxMs / target, target / interval.approxMs);
    if (ratio < bestRatio) {
      best = interval;
      bestRatio = ratio;
    }
  }
  return best;
}

function toMs(d: Date): number {
  const ms = d.getTime();
  if (!Number.isFinite(ms)) throw new RangeError('Time scale requires valid Date bounds');
  return ms;
}

export interface TimeTickOptions {
  /** Align calendar ticks (months, years) to UTC for deterministic SSR/exports. Default true. */
  utc?: boolean;
}

/** Calendar-aligned ticks inside `[start, end]`. */
export function timeTicks(
  start: Date,
  end: Date,
  targetCount = 5,
  options: TimeTickOptions = {},
): Date[] {
  const t0 = toMs(start);
  const t1 = toMs(end);
  if (t0 === t1) return [new Date(t0)];
  const [lo, hi] = t0 < t1 ? [t0, t1] : [t1, t0];
  const utc = options.utc ?? true;
  const interval = chooseInterval(hi - lo, targetCount);
  const ticks: Date[] = [];
  for (let t = interval.ceil(lo, utc); t <= hi; t = interval.next(t, utc)) {
    ticks.push(new Date(t));
  }
  return ticks;
}

/** Widens `[start, end]` to whole calendar steps so data fits cleanly inside the axis. */
export function niceTimeDomain(
  start: Date,
  end: Date,
  targetCount = 5,
  options: TimeTickOptions = {},
): [Date, Date] {
  const t0 = toMs(start);
  const t1 = toMs(end);
  if (t0 === t1) return [new Date(t0), new Date(t0 + DAY)];
  const [lo, hi] = t0 < t1 ? [t0, t1] : [t1, t0];
  const utc = options.utc ?? true;
  const interval = chooseInterval(hi - lo, targetCount);
  return [new Date(interval.floor(lo, utc)), new Date(interval.ceil(hi, utc))];
}

export interface TimeScale {
  /** Date or epoch milliseconds to pixel. */
  (value: Date | number): number;
  invert(pixel: number): Date;
  ticks(targetCount?: number, options?: TimeTickOptions): Date[];
  readonly domain: readonly [Date, Date];
  readonly range: readonly [number, number];
}

export function createTimeScale(
  domain: readonly [Date, Date],
  range: readonly [number, number],
  options: { clamp?: boolean } = {},
): TimeScale {
  const linear = createLinearScale([toMs(domain[0]), toMs(domain[1])], range, options);
  const scale = ((value: Date | number) =>
    linear(value instanceof Date ? value.getTime() : value)) as TimeScale;
  scale.invert = (pixel: number): Date => new Date(linear.invert(pixel));

  scale.ticks = (targetCount = 5, tickOptions?: TimeTickOptions): Date[] =>
    timeTicks(domain[0], domain[1], targetCount, tickOptions);

  Object.defineProperties(scale, {
    domain: { value: domain },
    range: { value: range },
  });
  return scale;
}
