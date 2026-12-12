import type { ArcNode } from './types.js';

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
