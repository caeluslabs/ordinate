import type { Rect } from '../layout/types.js';

/** Include marks rounded to the nearest hundredth of a CSS pixel at the plot edge. */
export function containsPoint(rect: Rect, x: number, y: number, pad = 0.005): boolean {
  return (
    x >= rect.x - pad &&
    x <= rect.x + rect.width + pad &&
    y >= rect.y - pad &&
    y <= rect.y + rect.height + pad
  );
}
