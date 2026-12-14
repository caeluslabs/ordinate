import type { ArcNode, CircleNode, CornerRadii } from './types.js';

/** Deterministic number formatting so output is stable across runs and platforms. */
export const n = (value: number): string => String(Math.round(value * 1000) / 1000);

/** A circle tangent to a radial side and the inner or outer rim of a sector. */
export function arcCorner(arc: ArcNode, outer: boolean) {
  const { innerRadius, outerRadius, startAngle, endAngle } = arc;
  const rim = outer ? outerRadius : innerRadius;
  const sign = outer ? 1 : -1;
  // A corner center sits at rim ± radius. Limit its angle to half the slice
  // so the two corners on this rim can meet, but never cross.
  const sine = Math.sin(Math.min(Math.PI, Math.abs(endAngle - startAngle)) / 2);
  const radius = Math.min(
    arc.cornerRadius ?? 0,
    (outerRadius - innerRadius) / 2,
    (rim * sine) / (1 + sign * sine),
  );
  const center = rim - sign * radius;
  const edge = Math.sqrt(center * center - radius * radius);
  return { radius, edge, offset: Math.atan2(radius, edge) };
}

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

export function markerPath({ cx: x, cy: y, r, shape }: CircleNode): string {
  return shape === 'diamond'
    ? `M${n(x)} ${n(y - r)}L${n(x + r)} ${n(y)}L${n(x)} ${n(y + r)}L${n(x - r)} ${n(y)}Z`
    : `M${n(x - r)} ${n(y - r)}H${n(x + r)}V${n(y + r)}H${n(x - r)}Z`;
}

/** Path data for a pie/donut/radial-bar segment. */
export function arcPath(arc: ArcNode): string {
  const { cx, cy, innerRadius: r0, outerRadius: r1 } = arc;
  const sweep = arc.endAngle - arc.startAngle;
  const point = (r: number, angle: number): string =>
    `${n(cx + r * Math.sin(angle))} ${n(cy - r * Math.cos(angle))}`;

  const arcTo = (r: number, large: number, forward: number, target: string): string =>
    `A ${n(r)} ${n(r)} 0 ${large} ${forward} ${target}`;
  if (Math.abs(sweep) >= Math.PI * 2 - 1e-9) {
    const circle = (r: number, flag: 0 | 1): string => {
      const top = `${n(cx)} ${n(cy - r)}`;
      const bottom = `${n(cx)} ${n(cy + r)}`;
      return `M ${top} ${arcTo(r, 1, flag, bottom)} ${arcTo(r, 1, flag, top)} Z`;
    };
    return r0 > 0 ? `${circle(r1, 1)} ${circle(r0, 0)}` : circle(r1, 1);
  }

  const forward = sweep >= 0 ? 1 : 0;
  const rim = (r: number, start: number, end: number, outer: boolean): string => {
    const corner = arc.cornerRadius && r > 0 ? arcCorner(arc, outer) : undefined;
    const offset = corner?.offset ?? 0;
    const delta = end >= start ? offset : -offset;
    const large = Math.abs(sweep) - 2 * offset > Math.PI ? 1 : 0;
    const curve = arcTo(r, large, outer ? forward : 1 - forward, point(r, end - delta));
    if (!corner?.radius) return `${point(r, start)} ${curve}`;
    const { radius, edge } = corner;
    const first = arcTo(radius, 0, forward, point(r, start + delta));
    const last = arcTo(radius, 0, forward, point(edge, end));
    return `${point(edge, start)} ${first} ${curve} ${last}`;
  };
  const outer = rim(r1, arc.startAngle, arc.endAngle, true);
  const inner = r0 > 0 ? rim(r0, arc.endAngle, arc.startAngle, false) : point(0, 0);
  return `M ${outer} L ${inner} Z`;
}
