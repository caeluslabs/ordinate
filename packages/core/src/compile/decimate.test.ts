import { describe, expect, it } from 'vitest';
import { decimateIndices } from './decimate.js';

function decimatePoints(points: { x: number; y: number }[], width: number) {
  const selected = decimateIndices(
    Float64Array.from(points, (p) => p.x),
    Float64Array.from(points, (p) => p.y),
    0,
    points.length,
    width,
  );
  return { points: selected?.map((i) => points[i]!) ?? points, decimated: !!selected };
}

describe('decimatePoints', () => {
  it('passes through short or non-monotonic paths without dropping points', () => {
    const short = Array.from({ length: 40 }, (_, i) => ({ x: i, y: i }));
    expect(decimatePoints(short, 100)).toEqual({ points: short, decimated: false });

    const nonMono = [
      { x: 0, y: 10 },
      { x: 50, y: 20 },
      { x: 25, y: 40 },
      { x: 60, y: 15 },
      { x: 80, y: 5 },
      { x: 90, y: 1 },
    ];
    expect(decimatePoints(nonMono, 2)).toEqual({ points: nonMono, decimated: false });
  });

  it('reduces dense monotonic series while preserving endpoints and bucket min/max spikes', () => {
    const pts = Array.from({ length: 2000 }, (_, i) => ({
      x: (i / 1999) * 100,
      y: i === 500 ? -250 : i === 505 ? 350 : Math.sin(i * 0.1) * 10,
    }));
    const res = decimatePoints(pts, 100);
    expect(res.decimated).toBe(true);
    expect(res.points.length).toBeLessThanOrEqual(202);
    expect(res.points[0]).toBe(pts[0]);
    expect(res.points.at(-1)).toBe(pts.at(-1));
    expect(res.points).toContain(pts[500]);
    expect(res.points).toContain(pts[505]);
  });
});
