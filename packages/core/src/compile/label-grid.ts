import type { Rect } from '../layout/types.js';

// Reserve all the cells covered by a label, with work proportional to its
// footprint even for dense series. Positions are in chart CSS pixels.
export function labelGrid(plot: Rect, step = 8) {
  const occupied = new Set<number>();
  const stride = Math.ceil(plot.width / step) + 1;
  const cell = (x: number, y: number) =>
    Math.floor((y - plot.y) / step) * stride + Math.floor((x - plot.x) / step);
  return {
    has: (x: number, y: number) => occupied.has(cell(x, y)),
    reserve(x: number, y: number, width: number, height = 16) {
      const left = x - width / 2,
        halfH = height / 2;
      const start = cell(left, y - halfH),
        end = cell(left, y + halfH),
        span = cell(left + width, y - halfH) - start;
      for (let row = start; row <= end; row += stride)
        for (let j = row; j <= row + span; j++) if (occupied.has(j)) return false;
      for (let row = start; row <= end; row += stride)
        for (let j = row; j <= row + span; j++) occupied.add(j);
      return true;
    },
  };
}
