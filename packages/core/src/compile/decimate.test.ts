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

  it('buckets at 1px resolution inside a zoomed viewport while preserving boundary connectors', () => {
    const n = 10_000;
    const xs = Float64Array.from({ length: n }, (_, i) => i * 10); // 0..99990
    const ys = Float64Array.from({ length: n }, (_, i) =>
      i === 5000 ? -500 : i === 5002 ? 500 : Math.sin(i * 0.05) * 10,
    );
    // Zoomed viewport covering x in [49500, 50500] (indices 4950..5050)
    const selected = decimateIndices(xs, ys, 0, n, 100, 49500, 50500);
    expect(selected).toBeDefined();
    expect(selected![0]).toBe(4949); // closest left boundary point
    expect(selected!.at(-1)).toBe(5051); // closest right boundary point
    expect(selected).toContain(5000);
    expect(selected).toContain(5002);
    // Strictly ascending without duplicates
    for (let i = 1; i < selected!.length; i++) {
      expect(selected![i]!).toBeGreaterThan(selected![i - 1]!);
    }

    // Does not decimate or suppress markers on small zoomed series
    const smallX = Float64Array.from([-50, 20, 100, 180, 260, 340, 450]);
    const smallY = Float64Array.from([1, 2, 3, 4, 5, 6, 7]);
    expect(decimateIndices(smallX, smallY, 0, 7, 400, 0, 400)).toBeUndefined();

    // Crossing segment when zero vertices fall inside the viewport (n > buckets * 2)
    const sparseX = Float64Array.from([0, 100, 500, 600]);
    const sparseY = Float64Array.from([1, 2, 3, 4]);
    expect(decimateIndices(sparseX, sparseY, 0, 4, 100, 200, 201)).toEqual([1, 2]);
  });

  it('preserves descending x ordering when clipping to a zoomed viewport', () => {
    const xs = Float64Array.from([600, 500, 300, 250, 100, 0]);
    const ys = Float64Array.from([1, 2, 3, 4, 5, 6]);
    expect(decimateIndices(xs, ys, 0, 6, 100, 250, 251)).toEqual([2, 3, 4]);
  });
});
