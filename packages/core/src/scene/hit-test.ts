import { createGridIndex, visitGridPoint, type Box2D, type GridIndex2D } from './spatial-index.js';
import type { ArcNode, NodeRef, Scene, SceneNode } from './types.js';

export interface HitResult {
  readonly ref: NodeRef;
  readonly x: number;
  readonly y: number;
}

interface IndexedSceneHit {
  readonly nodes: readonly SceneNode[];
  readonly grid: GridIndex2D;
}

const hitIndexCache = new WeakMap<Scene, IndexedSceneHit | null>();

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

function writeNodeBox(node: SceneNode, out: Box2D): boolean {
  switch (node.kind) {
    case 'rect':
      out.minX = Math.min(node.x, node.x + node.width);
      out.maxX = Math.max(node.x, node.x + node.width);
      out.minY = Math.min(node.y, node.y + node.height);
      out.maxY = Math.max(node.y, node.y + node.height);
      return true;
    case 'circle':
      out.minX = node.cx - node.r;
      out.maxX = node.cx + node.r;
      out.minY = node.cy - node.r;
      out.maxY = node.cy + node.r;
      return true;
    case 'arc':
      out.minX = node.cx - node.outerRadius;
      out.maxX = node.cx + node.outerRadius;
      out.minY = node.cy - node.outerRadius;
      out.maxY = node.cy + node.outerRadius;
      return true;
    default:
      return false;
  }
}

function collectHitNodes(node: SceneNode, out: SceneNode[]): void {
  if (node.kind === 'group') {
    for (let i = 0; i < node.children.length; i++) collectHitNodes(node.children[i]!, out);
    return;
  }
  if (node.ref && (node.kind === 'rect' || node.kind === 'circle' || node.kind === 'arc')) {
    out.push(node);
  }
}

function ensureHitIndex(scene: Scene): IndexedSceneHit | null {
  let cached = hitIndexCache.get(scene);
  if (cached !== undefined) return cached;
  const nodes: SceneNode[] = [];
  collectHitNodes(scene.root, nodes);
  const grid = createGridIndex(nodes.length, (i, out) => writeNodeBox(nodes[i]!, out));
  cached = grid ? { nodes, grid } : null;
  hitIndexCache.set(scene, cached);
  return cached;
}

/** Shares `source`'s spatial hit index with a style-only cloned `target` scene in O(1). */
export function linkHitTestScene(target: Scene, source: Scene): void {
  if (target === source) return;
  hitIndexCache.set(target, ensureHitIndex(source));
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
  const indexed = ensureHitIndex(scene);
  if (!indexed) {
    const node = visit(scene.root, x, y);
    return node?.ref ? { ref: node.ref, x, y } : null;
  }
  let bestIdx = -1;
  visitGridPoint(indexed.grid, x, y, (idx) => {
    if (idx > bestIdx && contains(indexed.nodes[idx]!, x, y)) bestIdx = idx;
  });
  if (bestIdx < 0) return null;
  const ref = indexed.nodes[bestIdx]!.ref;
  return ref ? { ref, x, y } : null;
}
