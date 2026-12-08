import type { CornerRadii } from './types.js';

/**
 * Clamps and normalizes uniform or per-corner `[tl, tr, br, bl]` radii against `(width, height)`
 * using CSS Backgrounds & Borders / Canvas 2D `roundRect` overlap scaling.
 */
export function normalizeCornerRadii(
  radius: CornerRadii | undefined,
  width: number,
  height: number,
): readonly [number, number, number, number] {
  if (radius === undefined || width <= 0 || height <= 0) return [0, 0, 0, 0];
  const [r0, r1, r2, r3] = typeof radius === 'number' ? [radius, radius, radius, radius] : radius;
  const tl = r0 > 0 ? r0 : 0;
  const tr = r1 > 0 ? r1 : 0;
  const br = r2 > 0 ? r2 : 0;
  const bl = r3 > 0 ? r3 : 0;
  if (!(tl || tr || br || bl)) return [0, 0, 0, 0];
  const scale = Math.min(
    1,
    width / (tl + tr),
    width / (bl + br),
    height / (tl + bl),
    height / (tr + br),
  );
  return [tl * scale, tr * scale, br * scale, bl * scale];
}
