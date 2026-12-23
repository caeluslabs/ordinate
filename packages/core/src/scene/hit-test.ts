import type { Rect } from '../layout/types.js';
import { containsPoint } from './bounds.js';
import { arcCorner, normalizeCornerRadii } from './geometry.js';
import {
  createGridIndex,
  SPATIAL_INDEX_THRESHOLD,
  visitGridPoint,
  type Box2D,
  type GridIndex2D,
} from './spatial-index.js';
import type {
  ArcNode,
  CircleNode,
  GroupNode,
  NodeRef,
  PathNode,
  RectNode,
  Scene,
  SceneNode,
} from './types.js';

export interface HitResult {
  readonly ref: NodeRef;
  readonly x: number;
  readonly y: number;
}

export type HitLeaf = RectNode | CircleNode | ArcNode | PathNode;

export interface OverlayHit {
  readonly node: HitLeaf;
  readonly basePos: number;
  readonly subOrder: number;
}

interface SceneHitIndex {
  readonly nodes: readonly HitLeaf[];
  readonly grid: GridIndex2D;
  readonly clips: readonly Rect[];
  readonly groupCounts?: ReadonlyMap<GroupNode, number>;
  readonly superseded?: ReadonlySet<number>;
  readonly overlay?: readonly OverlayHit[];
  overlayGrid?: GridIndex2D | null;
}

export const hitIndexCache = new WeakMap<Scene, SceneHitIndex | null>();
const TAU = Math.PI * 2;
const mod = (v: number): number => ((v % TAU) + TAU) % TAU;
export const isHitLeaf = (n: SceneNode): n is HitLeaf =>
  n.ref !== undefined &&
  (n.kind === 'rect' ||
    n.kind === 'circle' ||
    n.kind === 'arc' ||
    (n.kind === 'path' && n.hitPolygons !== undefined));

function rectContains(r: RectNode, x: number, y: number): boolean {
  const x0 = Math.min(r.x, r.x + r.width);
  const x1 = Math.max(r.x, r.x + r.width);
  const y0 = Math.min(r.y, r.y + r.height);
  const y1 = Math.max(r.y, r.y + r.height);
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  if (r.radius === undefined) return true;
  const [tl, tr, br, bl] = normalizeCornerRadii(r.radius, x1 - x0, y1 - y0);
  const ok = (dx: number, dy: number, c: number): boolean =>
    dx >= c || dy >= c || Math.hypot(c - dx, c - dy) <= c;
  return (
    ok(x - x0, y - y0, tl) &&
    ok(x1 - x, y - y0, tr) &&
    ok(x1 - x, y1 - y, br) &&
    ok(x - x0, y1 - y, bl)
  );
}

function contains(n: SceneNode, x: number, y: number): boolean {
  if (n.kind === 'rect') return rectContains(n, x, y);
  if (n.kind === 'circle') {
    const dx = Math.abs(x - n.cx);
    const dy = Math.abs(y - n.cy);
    return (
      (n.shape === 'diamond'
        ? dx + dy
        : n.shape === 'square'
          ? Math.max(dx, dy)
          : Math.hypot(dx, dy)) <= n.r
    );
  }
  if (n.kind === 'arc') {
    const dx = x - n.cx;
    const dy = y - n.cy;
    const r = Math.hypot(dx, dy);
    if (r < n.innerRadius || r > n.outerRadius) return false;
    const sweep = n.endAngle - n.startAngle;
    if (Math.abs(sweep) >= TAU - 1e-9) return true;
    const a = Math.atan2(dx, -dy);
    const angle = sweep >= 0 ? mod(a - n.startAngle) : mod(n.startAngle - a);
    const nearest = Math.min(angle, Math.abs(sweep) - angle);
    if (nearest < 0) return false;
    if (n.cornerRadius && nearest < Math.PI / 2) {
      // Project onto the nearer radial side, then test the tangent circle
      // only past the point where that side ends.
      const along = r * Math.cos(nearest);
      // At half thickness the two tangency points meet at the geometric mean.
      const outer = along * along >= n.innerRadius * n.outerRadius;
      const { radius, edge, offset } = arcCorner(n, outer);
      if (nearest < offset && (outer ? along > edge : along < edge)) {
        return Math.hypot(along - edge, r * Math.sin(nearest) - radius) <= radius;
      }
    }
    return true;
  }
  if (n.kind === 'path' && n.hitPolygons) {
    let inside = false;
    for (const ring of n.hitPolygons) {
      const len = ring.length;
      if (len < 6) continue;
      let j = len - 2;
      for (let i = 0; i < len; i += 2) {
        const xi = ring[i]!,
          yi = ring[i + 1]!,
          xj = ring[j]!,
          yj = ring[j + 1]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
        j = i;
      }
    }
    return inside;
  }
  return false;
}

function writeNodeBox(n: SceneNode, out: Box2D): boolean {
  if (n.kind === 'rect') {
    out.minX = Math.min(n.x, n.x + n.width);
    out.maxX = Math.max(n.x, n.x + n.width);
    out.minY = Math.min(n.y, n.y + n.height);
    out.maxY = Math.max(n.y, n.y + n.height);
    return true;
  }
  if (n.kind === 'path' && n.hitPolygons) {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const ring of n.hitPolygons) {
      for (let i = 0; i < ring.length; i += 2) {
        const px = ring[i]!,
          py = ring[i + 1]!;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
    if (minX > maxX) return false;
    out.minX = minX;
    out.maxX = maxX;
    out.minY = minY;
    out.maxY = maxY;
    return true;
  }
  const r = n.kind === 'circle' ? n.r : n.kind === 'arc' ? n.outerRadius : -1;
  if (r < 0) return false;
  const { cx, cy } = n as CircleNode | ArcNode;
  out.minX = cx - r;
  out.maxX = cx + r;
  out.minY = cy - r;
  out.maxY = cy + r;
  return true;
}

export function ensureHitIndex(scene: Scene): SceneHitIndex | null {
  let cached = hitIndexCache.get(scene);
  if (cached !== undefined) return cached;
  const nodes: HitLeaf[] = [];
  const clips = new Set<Rect>();
  const groupCounts = new Map<GroupNode, number>();
  const collect = (n: SceneNode): void => {
    if (n.kind === 'group') {
      if (n.clip) clips.add(n.clip);
      const start = nodes.length;
      for (const child of n.children) collect(child);
      groupCounts.set(n, nodes.length - start);
    } else if (isHitLeaf(n)) {
      nodes.push(n);
    }
  };
  collect(scene.root);
  const grid = createGridIndex(nodes.length, (i, out) => writeNodeBox(nodes[i]!, out));
  cached = grid ? { nodes, grid, groupCounts, clips: [...clips] } : null;
  hitIndexCache.set(scene, cached);
  return cached;
}

function visit(node: SceneNode, x: number, y: number): SceneNode | null {
  if (node.kind === 'group') {
    if (node.clip && !containsPoint(node.clip, x, y)) return null;
    for (let i = node.children.length - 1; i >= 0; i--) {
      const found = visit(node.children[i]!, x, y);
      if (found) return found;
    }
    return null;
  }
  return node.ref && contains(node, x, y) ? node : null;
}

/** Topmost data-linked mark under `(x, y)` using pure Scene IR geometry (rects, circles, arcs). */
export function hitTest(scene: Scene, x: number, y: number): HitResult | null {
  const indexed = ensureHitIndex(scene);
  // Outside a viewport, skip its whole subtree while still considering other groups in paint order.
  if (!indexed || indexed.clips.some((clip) => !containsPoint(clip, x, y))) {
    const node = visit(scene.root, x, y);
    return node?.ref ? { ref: node.ref, x, y } : null;
  }

  let bestNode: HitLeaf | null = null;
  let bestPos = -2;
  let bestSub = -1;

  visitGridPoint(indexed.grid, x, y, (idx) => {
    if (idx <= bestPos || indexed.superseded?.has(idx)) return;
    const node = indexed.nodes[idx]!;
    if (contains(node, x, y)) {
      bestPos = idx;
      bestSub = 0;
      bestNode = node;
    }
  });

  const overlay = indexed.overlay;
  if (overlay && overlay.length > 0) {
    if (indexed.overlayGrid === undefined) {
      indexed.overlayGrid =
        overlay.length >= SPATIAL_INDEX_THRESHOLD
          ? createGridIndex(overlay.length, (i, out) => writeNodeBox(overlay[i]!.node, out))
          : null;
    }
    const check = (i: number): void => {
      const e = overlay[i]!;
      if (e.basePos < bestPos || (e.basePos === bestPos && e.subOrder <= bestSub)) return;
      if (contains(e.node, x, y)) {
        bestPos = e.basePos;
        bestSub = e.subOrder;
        bestNode = e.node;
      }
    };
    if (indexed.overlayGrid) visitGridPoint(indexed.overlayGrid, x, y, check);
    else for (let i = 0; i < overlay.length; i++) check(i);
  }

  const ref = (bestNode as HitLeaf | null)?.ref;
  return ref ? { ref, x, y } : null;
}
