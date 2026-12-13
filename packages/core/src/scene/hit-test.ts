import type { Rect } from '../layout/types.js';
import { arcCorner } from './arc-corner.js';
import { containsPoint } from './bounds.js';
import { normalizeCornerRadii } from './corner-radii.js';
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
  RectNode,
  Scene,
  SceneNode,
} from './types.js';

export interface HitResult {
  readonly ref: NodeRef;
  readonly x: number;
  readonly y: number;
}

type HitLeaf = RectNode | CircleNode | ArcNode;

interface OverlayHit {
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

const hitIndexCache = new WeakMap<Scene, SceneHitIndex | null>();
const TAU = Math.PI * 2;
const mod = (v: number): number => ((v % TAU) + TAU) % TAU;
const isHitLeaf = (n: SceneNode): n is HitLeaf =>
  n.ref !== undefined && (n.kind === 'rect' || n.kind === 'circle' || n.kind === 'arc');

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
  const r = n.kind === 'circle' ? n.r : n.kind === 'arc' ? n.outerRadius : -1;
  if (r < 0) return false;
  const { cx, cy } = n as CircleNode | ArcNode;
  out.minX = cx - r;
  out.maxX = cx + r;
  out.minY = cy - r;
  out.maxY = cy + r;
  return true;
}

function sameGeomAndRef(a: HitLeaf, b: HitLeaf): boolean {
  if (
    a.kind !== b.kind ||
    a.ref!.seriesId !== b.ref!.seriesId ||
    a.ref!.dataIndex !== b.ref!.dataIndex ||
    a.ref!.key !== b.ref!.key
  ) {
    return false;
  }
  if (a.kind === 'rect') {
    const br = b as RectNode;
    const ar = a.radius;
    const rr = br.radius;
    return (
      a.x === br.x &&
      a.y === br.y &&
      a.width === br.width &&
      a.height === br.height &&
      (ar === rr || (Array.isArray(ar) && Array.isArray(rr) && ar.every((v, i) => v === rr[i])))
    );
  }
  if (a.cx !== (b as CircleNode | ArcNode).cx || a.cy !== (b as CircleNode | ArcNode).cy)
    return false;
  if (a.kind === 'circle')
    return a.r === (b as CircleNode).r && a.shape === (b as CircleNode).shape;
  const ba = b as ArcNode;
  return (
    a.cornerRadius === ba.cornerRadius &&
    a.innerRadius === ba.innerRadius &&
    a.outerRadius === ba.outerRadius &&
    a.startAngle === ba.startAngle &&
    a.endAngle === ba.endAngle
  );
}

function ensureHitIndex(scene: Scene): SceneHitIndex | null {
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

/**
 * Links an interaction scene to its immutable neutral source grid. Unchanged subtrees are skipped;
 * changed groups are traversed in paint order. Overlay entries sort after their preceding base
 * position, with subOrder distinguishing insertions at the same position.
 */
export function linkHitTestScene(target: Scene, source: Scene): void {
  if (target === source || hitIndexCache.has(target)) return;
  const srcIdx = ensureHitIndex(source);
  if (!srcIdx || !srcIdx.groupCounts) {
    if (!srcIdx) hitIndexCache.set(target, null);
    return;
  }

  const superseded = new Set<number>();
  const overlay: OverlayHit[] = [];
  const counts = srcIdx.groupCounts;
  let clips = srcIdx.clips;
  const trackClip = (group: GroupNode): void => {
    if (group.clip && !clips.includes(group.clip)) clips = [...clips, group.clip];
  };
  let cursor = 0;
  let lastPos = -1;
  let sub = 0;

  const hitCount = (n: SceneNode): number =>
    n.kind === 'group' ? (counts.get(n) ?? 0) : isHitLeaf(n) ? 1 : 0;

  const advance = (c: number): void => {
    if (!c) return;
    cursor += c;
    lastPos = cursor - 1;
    sub = 0;
  };

  const supersede = (n: SceneNode): void => {
    const c = hitCount(n);
    for (let i = 0; i < c; i++) superseded.add(cursor + i);
    advance(c);
  };

  const pushOverlay = (n: SceneNode): void => {
    if (n.kind === 'group') {
      trackClip(n);
      for (const child of n.children) pushOverlay(child);
    } else if (isHitLeaf(n)) {
      overlay.push({ node: n, basePos: lastPos, subOrder: ++sub });
    }
  };

  const diff = (src: GroupNode, dst: GroupNode): void => {
    trackClip(dst);
    const shared = Math.min(src.children.length, dst.children.length);
    for (let i = 0; i < shared; i++) {
      const s = src.children[i]!;
      const d = dst.children[i]!;
      if (s === d) {
        advance(hitCount(s));
      } else if (s.kind === 'group' && d.kind === 'group') {
        diff(s, d);
      } else if (isHitLeaf(s) && isHitLeaf(d)) {
        const idx = cursor;
        advance(1);
        if (!sameGeomAndRef(s, d)) {
          superseded.add(idx);
          overlay.push({ node: d, basePos: idx, subOrder: 0 });
        }
      } else {
        supersede(s);
        pushOverlay(d);
      }
    }
    for (let i = shared; i < src.children.length; i++) supersede(src.children[i]!);
    for (let i = shared; i < dst.children.length; i++) pushOverlay(dst.children[i]!);
  };

  if (source.root !== target.root) diff(source.root, target.root);
  hitIndexCache.set(
    target,
    superseded.size === 0 && overlay.length === 0 && clips === srcIdx.clips
      ? srcIdx
      : { nodes: srcIdx.nodes, grid: srcIdx.grid, clips, superseded, overlay },
  );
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
