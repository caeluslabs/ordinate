import {
  contains,
  ensureHitIndex,
  hitIndexCache,
  isHitLeaf,
  writeNodeBox,
  type HitLeaf,
} from './hit-test.js';
import {
  createGridIndex,
  SPATIAL_INDEX_THRESHOLD,
  visitGridPoint,
  type GridIndex2D,
} from './spatial-index.js';
import type {
  ArcNode,
  CircleNode,
  GroupNode,
  PathNode,
  RectNode,
  Scene,
  SceneNode,
} from './types.js';

interface OverlayHit {
  readonly node: HitLeaf;
  readonly basePos: number;
  readonly subOrder: number;
}

function makeOverlayQuery(overlay: readonly OverlayHit[]) {
  let overlayGrid: GridIndex2D | null | undefined;
  return (x: number, y: number, bestPos: number, bestNode: HitLeaf | null): HitLeaf | null => {
    let bestSub = bestNode ? 0 : -1;
    if (overlayGrid === undefined) {
      overlayGrid =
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
    if (overlayGrid) visitGridPoint(overlayGrid, x, y, check);
    else for (let i = 0; i < overlay.length; i++) check(i);
    return bestNode;
  };
}

// The interaction pass only changes styles, marker sizes and corner radii.
// Standalone /internal callers can also replace geometry and datum references.
export function linkInteractionScene(target: Scene, source: Scene) {
  linkScenes(target, source, (a, b) =>
    a.kind === 'circle'
      ? a.r === (b as CircleNode).r
      : a.kind === 'rect'
        ? a.radius === (b as RectNode).radius
        : a.kind === 'arc'
          ? a.cornerRadius === (b as ArcNode).cornerRadius
          : a.hitPolygons === (b as PathNode).hitPolygons,
  );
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
  if (a.kind === 'path') {
    const bp = b as PathNode;
    return a.d === bp.d && a.hitPolygons === bp.hitPolygons;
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

export function linkHitTestScene(target: Scene, source: Scene): void {
  linkScenes(target, source, sameGeomAndRef);
}

/**
 * Links an interaction scene to its immutable neutral source grid. Unchanged subtrees are skipped;
 * changed groups are traversed in paint order. Overlay entries sort after their preceding base
 * position, with subOrder distinguishing insertions at the same position.
 */
function linkScenes(
  target: Scene,
  source: Scene,
  unchanged: (a: HitLeaf, b: HitLeaf) => boolean,
): void {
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
        if (!unchanged(s, d)) {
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
      : {
          nodes: srcIdx.nodes,
          grid: srcIdx.grid,
          clips,
          superseded,
          ...(overlay.length > 0 && { queryOverlay: makeOverlayQuery(overlay) }),
        },
  );
}
