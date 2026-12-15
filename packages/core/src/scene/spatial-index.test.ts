import { describe, expect, it } from 'vitest';
import {
  createGridIndex,
  findNearestByCoord,
  visitGridBox,
  visitGridPoint,
} from './spatial-index.js';

describe('findNearestByCoord', () => {
  it('matches linear scan across duplicates, negative coords, and equidistant ties', () => {
    const raw = [
      { coord: 40, order: 0 },
      { coord: 10, order: 1 },
      { coord: 20, order: 2 },
      { coord: 20, order: 3 },
      { coord: 30, order: 4 },
    ];
    const sorted = [...raw].sort((a, b) => a.coord - b.coord || a.order - b.order);

    const linear = (target: number) => {
      let best = raw[0]!;
      let bestDist = Math.abs(target - best.coord);
      for (let i = 1; i < raw.length; i++) {
        const d = Math.abs(target - raw[i]!.coord);
        if (d < bestDist) {
          best = raw[i]!;
          bestDist = d;
        }
      }
      return best;
    };

    for (let x = -5; x <= 55; x += 0.5) {
      const got = findNearestByCoord(sorted, x, (item) => item.order);
      expect(got).toEqual(linear(x));
    }
  });
});

describe('GridIndex2D', () => {
  it('indexes point columns like zero-area boxes, preserving ties and boundary cells', () => {
    const xs = Float64Array.from({ length: 512 }, (_, i) => (i % 32) - 16);
    const ys = Float64Array.from(xs, (_, i) => i % 8);
    for (const y of [ys, new Float64Array(xs.length)]) {
      const points = createGridIndex(xs.length, { xs, ys: y });
      const boxes = createGridIndex(xs.length, (i, box) => {
        box.minX = box.maxX = xs[i]!;
        box.minY = box.maxY = y[i]!;
        return true;
      });
      expect(points).toEqual(boxes);
      expect(points?.items).toHaveLength(xs.length);
    }
  });

  it('returns null below threshold and matches brute-force bounding queries at 10k items', () => {
    const small = createGridIndex(63, (_i, out) => {
      out.minX = 0;
      out.minY = 0;
      out.maxX = 10;
      out.maxY = 10;
      return true;
    });
    expect(small).toBeNull();

    const boxes = Array.from({ length: 10_000 }, (_, i) => {
      const x = (i * 17) % 1000;
      const y = ((i * 31) % 500) + 10;
      return { minX: x, minY: y, maxX: x + 6, maxY: y + 6 };
    });
    const grid = createGridIndex(boxes.length, (i, out) => {
      const b = boxes[i]!;
      out.minX = b.minX;
      out.minY = b.minY;
      out.maxX = b.maxX;
      out.maxY = b.maxY;
      return true;
    })!;
    expect(grid).not.toBeNull();

    // Point query parity
    for (const [qx, qy] of [
      [0, 10],
      [250, 145],
      [999, 512],
      [-20, 50],
    ] as const) {
      const expected = new Set<number>();
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i]!;
        if (qx >= b.minX && qx <= b.maxX && qy >= b.minY && qy <= b.maxY) expected.add(i);
      }
      const seen = new Set<number>();
      visitGridPoint(grid, qx, qy, (idx) => {
        const b = boxes[idx]!;
        if (qx >= b.minX && qx <= b.maxX && qy >= b.minY && qy <= b.maxY) seen.add(idx);
      });
      expect(seen).toEqual(expected);
    }

    // Box query parity (radius lookup)
    const r = 10;
    const cx = 420;
    const cy = 200;
    const expectedBox = new Set<number>();
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i]!;
      if (b.maxX >= cx - r && b.minX <= cx + r && b.maxY >= cy - r && b.minY <= cy + r) {
        expectedBox.add(i);
      }
    }
    const seenBox = new Set<number>();
    visitGridBox(grid, cx - r, cy - r, cx + r, cy + r, (idx) => {
      const b = boxes[idx]!;
      if (b.maxX >= cx - r && b.minX <= cx + r && b.maxY >= cy - r && b.minY <= cy + r) {
        seenBox.add(idx);
      }
    });
    expect(seenBox).toEqual(expectedBox);
  });
});
