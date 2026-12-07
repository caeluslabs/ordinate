import type { ArcNode, NodeRef, Scene, SceneNode } from './types.js';

export interface HitResult {
  readonly ref: NodeRef;
  readonly x: number;
  readonly y: number;
}

const TAU = Math.PI * 2;
const mod = (value: number): number => ((value % TAU) + TAU) % TAU;

function arcContains(arc: ArcNode, x: number, y: number): boolean {
  const dx = x - arc.cx;
  const dy = y - arc.cy;
  const radius = Math.hypot(dx, dy);
  if (radius < arc.innerRadius || radius > arc.outerRadius) return false;
  const sweep = arc.endAngle - arc.startAngle;
  if (Math.abs(sweep) >= TAU - 1e-9) return true;
  const angle = Math.atan2(dx, -dy); // 0 at 12 o'clock, clockwise
  return sweep >= 0 ? mod(angle - arc.startAngle) <= sweep : mod(arc.startAngle - angle) <= -sweep;
}

function contains(node: SceneNode, x: number, y: number): boolean {
  switch (node.kind) {
    case 'rect':
      return x >= node.x && x <= node.x + node.width && y >= node.y && y <= node.y + node.height;
    case 'circle':
      return Math.hypot(x - node.cx, y - node.cy) <= node.r;
    case 'arc':
      return arcContains(node, x, y);
    default:
      return false; // paths and text are found by data (nearest point), not by shape
  }
}

function visit(node: SceneNode, x: number, y: number): SceneNode | null {
  if (node.kind === 'group') {
    for (let i = node.children.length - 1; i >= 0; i--) {
      const child = node.children[i];
      const found = child ? visit(child, x, y) : null;
      if (found) return found;
    }
    return null;
  }
  return node.ref && contains(node, x, y) ? node : null;
}

/**
 * Topmost data-linked mark under the point. Pure geometry over the Scene IR, so it works
 * for any adapter and without a DOM. Rects, circles and arcs only; line hover uses the
 * nearest-point search over data, which is both faster and more forgiving than stroke hits.
 */
export function hitTest(scene: Scene, x: number, y: number): HitResult | null {
  const node = visit(scene.root, x, y);
  return node?.ref ? { ref: node.ref, x, y } : null;
}
