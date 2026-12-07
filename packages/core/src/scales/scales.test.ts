import { describe, expect, it } from 'vitest';
import { createLinearScale } from './linear.js';
import { niceDomain, niceTicks } from './ticks.js';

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
