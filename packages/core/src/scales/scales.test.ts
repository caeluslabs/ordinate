import { describe, expect, it } from 'vitest';
import { createBandScale } from './band.js';
import { createLinearScale } from './linear.js';
import { createLogScale, logTicks, niceLogDomain } from './log.js';
import { niceDomain, niceTicks } from './ticks.js';
import { createTimeScale, niceTimeDomain, timeTicks } from './time.js';

describe('niceTicks', () => {
  it('uses round steps', () => {
    expect(niceTicks(0, 100, 5)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(0, 17.3, 5)).toEqual([0, 5, 10, 15]);
  });

  it('does not leak floating point noise', () => {
    expect(niceTicks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });

  it('handles negative and reversed ranges', () => {
    expect(niceTicks(-50, 50, 4)).toEqual([-40, -20, 0, 20, 40]);
    expect(niceTicks(100, 0, 5)).toEqual(niceTicks(0, 100, 5));
  });

  it('handles a zero-width domain and rejects non-finite bounds', () => {
    expect(niceTicks(3, 3)).toEqual([3]);
    expect(() => niceTicks(0, Infinity)).toThrow(RangeError);
  });
});

describe('createLinearScale', () => {
  it('maps and inverts', () => {
    const y = createLinearScale([0, 100], [200, 0]); // pixel y grows downward
    expect(y(0)).toBe(200);
    expect(y(100)).toBe(0);
    expect(y(25)).toBe(150);
    expect(y.invert(150)).toBe(25);
  });

  it('clamps when asked and survives a zero domain', () => {
    const x = createLinearScale([0, 10], [0, 100], { clamp: true });
    expect(x(20)).toBe(100);
    expect(x(-5)).toBe(0);
    expect(createLinearScale([5, 5], [0, 100])(5)).toBe(0);
  });
});

describe('niceDomain', () => {
  it('widens the domain to whole steps so data fits', () => {
    expect(niceDomain(0, 187, 5)).toEqual([0, 200]);
    expect(niceDomain(3, 97, 5)).toEqual([0, 100]);
    expect(niceDomain(-12, 48, 5)).toEqual([-20, 50]);
  });

  it('handles degenerate and reversed input', () => {
    expect(niceDomain(0, 0)).toEqual([0, 1]);
    expect(niceDomain(5, 5)).toEqual([0, 5]);
    expect(niceDomain(187, 0, 5)).toEqual([0, 200]);
    expect(() => niceDomain(NaN, 1)).toThrow(RangeError);
  });
});

describe('createBandScale', () => {
  it('maps categories evenly, computes centers, and inverts pixels', () => {
    const x = createBandScale(['Jan', 'Feb', 'Mar'], [0, 300], { padding: 0 });
    expect(x.bandwidth).toBeCloseTo(100);
    expect(x.step).toBeCloseTo(100);
    expect(x('Jan')).toBeCloseTo(0);
    expect(x('Feb')).toBeCloseTo(100);
    expect(x('Mar')).toBeCloseTo(200);
    expect(x.center('Feb')).toBeCloseTo(150);
    expect(x('Unknown')).toBeUndefined();
    expect(x.invert(140)).toBe('Feb');
    expect(x.invert(-10)).toBe('Jan');
    expect(x.invert(500)).toBe('Mar');
  });

  it('supports padding, deduplicates domain, handles reversed ranges and empty domains', () => {
    const dedup = createBandScale(['A', 'B', 'A'], [0, 200], {
      paddingInner: 0.2,
      paddingOuter: 0.1,
    });
    expect(dedup.domain).toEqual(['A', 'B']);
    expect(dedup.bandwidth).toBeGreaterThan(0);
    expect(dedup.bandwidth).toBeLessThan(dedup.step);

    const rev = createBandScale(['A', 'B'], [200, 0], { padding: 0 });
    expect(rev('A')).toBeCloseTo(100);
    expect(rev('B')).toBeCloseTo(0);
    expect(rev.invert(150)).toBe('A');
    expect(rev.invert(50)).toBe('B');

    const empty = createBandScale([], [0, 100]);
    expect(empty.bandwidth).toBe(0);
    expect(empty('A')).toBeUndefined();
    expect(empty.invert(50)).toBeUndefined();
  });
});

describe('time scale and ticks', () => {
  it('maps and inverts Date values', () => {
    const d0 = new Date('2026-01-01T00:00:00Z');
    const d1 = new Date('2026-01-11T00:00:00Z');
    const x = createTimeScale([d0, d1], [0, 100]);
    expect(x(d0)).toBe(0);
    expect(x(d1)).toBe(100);
    expect(x(new Date('2026-01-06T00:00:00Z'))).toBeCloseTo(50);
    expect(x.invert(50).toISOString()).toBe('2026-01-06T00:00:00.000Z');
  });

  it('generates calendar-aligned ticks and nice domains across days, months, and years', () => {
    const monthRange = timeTicks(
      new Date('2026-01-01T00:00:00Z'),
      new Date('2026-06-01T00:00:00Z'),
      5,
    );
    expect(monthRange.map((d) => d.toISOString().slice(0, 10))).toEqual([
      '2026-01-01',
      '2026-02-01',
      '2026-03-01',
      '2026-04-01',
      '2026-05-01',
      '2026-06-01',
    ]);

    const [lo, hi] = niceTimeDomain(
      new Date('2026-01-15T12:00:00Z'),
      new Date('2026-05-20T08:00:00Z'),
      5,
    );
    expect(lo.toISOString().slice(0, 10)).toBe('2026-01-01');
    expect(hi.toISOString().slice(0, 10)).toBe('2026-06-01');

    const years = timeTicks(new Date('2020-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'), 6);
    expect(years.length).toBeGreaterThanOrEqual(4);
    expect(years[0]?.getUTCFullYear()).toBe(2020);
  });

  it('handles equal dates and rejects invalid Dates', () => {
    const d = new Date('2026-03-01T00:00:00Z');
    expect(timeTicks(d, d)).toEqual([d]);
    expect(() => timeTicks(new Date('invalid'), d)).toThrow(RangeError);
  });
});

describe('log scale and ticks', () => {
  it('maps positive values logarithmically, inverts accurately, and rejects non-positive bounds', () => {
    const y = createLogScale([1, 1000], [300, 0]);
    expect(y(1)).toBe(300);
    expect(y(10)).toBeCloseTo(200, 10);
    expect(y(100)).toBeCloseTo(100, 10);
    expect(y(1000)).toBe(0);
    expect(y.invert(300)).toBe(1);
    expect(y.invert(200)).toBe(10);
    expect(y.invert(100)).toBe(100);
    expect(y.invert(0)).toBe(1000);
    expect(Number.isNaN(y(0))).toBe(true);
    expect(Number.isNaN(y(-5))).toBe(true);
    expect(Number.isNaN(y(NaN))).toBe(true);
    expect(Number.isNaN(y(Infinity))).toBe(true);

    const clamped = createLogScale([10, 100], [0, 100], { clamp: true });
    expect(clamped(1)).toBe(0);
    expect(clamped(1000)).toBe(100);
    expect(clamped.invert(-20)).toBe(10);
    expect(clamped.invert(150)).toBe(100);

    const rev = createLogScale([100, 1], [0, 200]);
    expect(rev(100)).toBe(0);
    expect(rev(10)).toBeCloseTo(100, 10);
    expect(rev(1)).toBe(200);
    expect(rev.invert(100)).toBe(10);

    expect(createLogScale([10, 10], [50, 150])(10)).toBe(50);
    expect(createLogScale([10, 10], [50, 150]).invert(100)).toBe(10);

    const base2 = createLogScale([1, 16], [0, 400], { base: 2 });
    expect(base2.base).toBe(2);
    expect(base2(4)).toBe(200);
    expect(base2.invert(300)).toBe(8);

    const baseE = createLogScale([1, Math.E ** 2], [0, 200], { base: Math.E });
    expect(baseE(Math.E)).toBeCloseTo(100, 10);
    expect(baseE.invert(100)).toBeCloseTo(Math.E, 10);

    expect(() => createLogScale([0, 100], [0, 100])).toThrow(RangeError);
    expect(() => createLogScale([-1, 100], [0, 100])).toThrow(RangeError);
    expect(() => createLogScale([1, Infinity], [0, 100])).toThrow(RangeError);
    expect(() => createLogScale([1, 100], [0, 100], { base: 1 })).toThrow(RangeError);
  });

  it('computes niceLogDomain across decades, equal points, and extreme floating-point bounds', () => {
    expect(niceLogDomain(12, 850)).toEqual([10, 1000]);
    expect(niceLogDomain(0.03, 7)).toEqual([0.01, 10]);
    expect(niceLogDomain(1000, 10)).toEqual([10, 1000]);
    expect(niceLogDomain(10, 10)).toEqual([10, 100]);
    expect(niceLogDomain(5, 5)).toEqual([1, 10]);
    expect(niceLogDomain(1e-9, 1e9)).toEqual([1e-9, 1e9]);
    expect(niceLogDomain(1e-300, 1e300)).toEqual([1e-300, 1e300]);
    expect(niceLogDomain(Number.MIN_VALUE, Number.MIN_VALUE)[0]).toBeGreaterThan(0);
    expect(Number.isFinite(niceLogDomain(Number.MAX_VALUE, Number.MAX_VALUE)[1])).toBe(true);
    expect(niceLogDomain(3, 12, 2)).toEqual([2, 16]);
    expect(() => niceLogDomain(0, 10)).toThrow(RangeError);
  });

  it('generates clean power, sub-decade 1-2-5, strided, and narrow zoomed logTicks', () => {
    expect(logTicks(1, 1000, 5)).toEqual([1, 10, 100, 1000]);
    expect(logTicks(0.01, 10, 5)).toEqual([0.01, 0.1, 1, 10]);
    expect(logTicks(0.1, 1, 5)).toEqual([0.1, 0.2, 0.5, 1]);
    expect(logTicks(1, 10, 5)).toEqual([1, 2, 5, 10]);
    expect(logTicks(1e-12, 1e12, 5)).toEqual([1e-10, 1e-5, 1, 1e5, 1e10]);
    expect(logTicks(10.0001, 10.0003, 5)).toEqual([10.0001, 10.00015, 10.0002, 10.00025, 10.0003]);
    expect(logTicks(5, 5, 5)).toEqual([5]);
    expect(logTicks(1, 16, 5, 2)).toEqual([1, 2, 4, 8, 16]);
    expect(() => logTicks(-1, 10)).toThrow(RangeError);
  });

  it('handles ultra-narrow domains without infinite loops or duplicate ticks', () => {
    expect(logTicks(1, 1 + Number.EPSILON, 5)).toEqual([1, 1 + Number.EPSILON]);
    expect(logTicks(1, 1.000000000001, 5)).toEqual([
      1, 1.0000000000002, 1.0000000000004, 1.0000000000006, 1.0000000000008, 1.000000000001,
    ]);

    for (const ticks of [
      logTicks(1e-100, 1e-100 * (1 + Number.EPSILON), 5),
      logTicks(1e100, 1e100 * (1 + 1e-12), 5),
      logTicks(1, 10, 5, 1 + Number.EPSILON),
      niceTicks(1, 1 + Number.EPSILON, 5),
      niceTicks(1, 1.000000000001, 5),
      niceTicks(-1e308, 1e308, 5),
    ]) {
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < ticks.length; i++) {
        expect(Number.isFinite(ticks[i]!)).toBe(true);
        if (i > 0) expect(ticks[i]!).toBeGreaterThan(ticks[i - 1]!);
      }
    }

    const epsDomain = niceDomain(1, 1 + Number.EPSILON, 5);
    expect(epsDomain[0]).toBeLessThanOrEqual(1);
    expect(epsDomain[1]).toBeGreaterThanOrEqual(1 + Number.EPSILON);

    const tinyDomain = niceDomain(1, 1.000000000001, 5);
    expect(tinyDomain[0]).toBeLessThanOrEqual(1);
    expect(tinyDomain[1]).toBeGreaterThanOrEqual(1.000000000001);
  });
});
