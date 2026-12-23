import { createPointHitIndex } from '../chart/scene-indexes.js';
import { describe, expect, it, vi } from 'vitest';
import type { DatumAnchor } from '../compile/series-compiler.js';
import { hitTest } from './hit-test.js';
import { linkHitTestScene } from './link-hit-test.js';
import { findNearestPointHit, POINT_HIT_RADIUS } from './point-hit.js';
import * as spatialIndex from './spatial-index.js';
import type { CircleNode, GroupNode, RectNode, Scene, SceneNode } from './types.js';

const scene = (children: Scene['root']['children']): Scene => ({
  width: 100,
  height: 100,
  root: { kind: 'group', children },
});

describe('hitTest', () => {
  it('finds a rect and reports its data reference', () => {
    const s = scene([
      { kind: 'rect', x: 10, y: 10, width: 20, height: 20, ref: { seriesId: 'rev', dataIndex: 2 } },
    ]);
    expect(hitTest(s, 15, 15)).toEqual({ ref: { seriesId: 'rev', dataIndex: 2 }, x: 15, y: 15 });
    expect(hitTest(s, 40, 15)).toBeNull();
  });

  it('prefers the topmost mark and ignores nodes without a reference', () => {
    const s = scene([
      { kind: 'rect', x: 0, y: 0, width: 50, height: 50, ref: { seriesId: 'a', dataIndex: 0 } },
      { kind: 'rect', x: 0, y: 0, width: 50, height: 50, ref: { seriesId: 'b', dataIndex: 0 } },
      { kind: 'rect', x: 0, y: 0, width: 50, height: 50 },
    ]);
    expect(hitTest(s, 5, 5)?.ref.seriesId).toBe('b');
  });

  it('hits circles and looks inside groups', () => {
    const s = scene([
      {
        kind: 'group',
        children: [{ kind: 'circle', cx: 50, cy: 50, r: 5, ref: { seriesId: 's', dataIndex: 1 } }],
      },
    ]);
    expect(hitTest(s, 52, 52)).not.toBeNull();
    expect(hitTest(s, 60, 60)).toBeNull();
  });

  it('reveals the underlying mark when a linked group acquires a smaller clip', () => {
    const rect: RectNode = {
      kind: 'rect',
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      ref: { seriesId: 'back', dataIndex: 0 },
    };
    const front: GroupNode = {
      kind: 'group',
      children: Array.from({ length: 80 }, (_, dataIndex) => ({
        ...rect,
        ref: { seriesId: 'front', dataIndex },
      })),
    };
    const base = scene([rect, front]);
    const linked = scene([rect, { ...front, clip: { x: 10, y: 10, width: 10, height: 10 } }]);
    linkHitTestScene(linked, base);
    expect(hitTest(linked, 5, 5)?.ref.seriesId).toBe('back');
    expect(hitTest(linked, 12, 12)?.ref).toEqual({ seriesId: 'front', dataIndex: 79 });
  });

  it('hits arcs by angle and radius, including the donut hole and wrap-around', () => {
    const arc = (startAngle: number, endAngle: number, innerRadius = 0): Scene =>
      scene([
        {
          kind: 'arc',
          cx: 50,
          cy: 50,
          innerRadius,
          outerRadius: 40,
          startAngle,
          endAngle,
          ref: { seriesId: 'pie', dataIndex: 0 },
        },
      ]);
    const quarter = arc(0, Math.PI / 2); // 12 o'clock to 3 o'clock
    expect(hitTest(quarter, 60, 40)).not.toBeNull(); // upper right
    expect(hitTest(quarter, 40, 40)).toBeNull(); // upper left
    expect(hitTest(arc(0, Math.PI / 2, 20), 52, 48)).toBeNull(); // inside the hole
    const wrapped = arc(-Math.PI / 4, Math.PI / 4); // straddles 12 o'clock
    expect(hitTest(wrapped, 50, 20)).not.toBeNull();
    expect(hitTest(wrapped, 80, 50)).toBeNull();
  });

  it('uses spatial index above threshold and preserves topmost paint-order winner', () => {
    const nodes: Scene['root']['children'][number][] = [];
    for (let i = 0; i < 120; i++) {
      const col = i % 12;
      const row = Math.floor(i / 12);
      nodes.push({
        kind: 'rect',
        x: col * 8,
        y: row * 8,
        width: 12,
        height: 12,
        ref: { seriesId: 's', dataIndex: i },
      });
    }
    // Overlapping cluster at same spot — topmost index (121) must win over 120 and earlier rects
    nodes.push({
      kind: 'circle',
      cx: 10,
      cy: 10,
      r: 8,
      ref: { seriesId: 'under', dataIndex: 120 },
    });
    nodes.push({
      kind: 'rect',
      x: 4,
      y: 4,
      width: 12,
      height: 12,
      ref: { seriesId: 'top', dataIndex: 121 },
    });
    const s = scene(nodes);
    expect(hitTest(s, 10, 10)).toEqual({ ref: { seriesId: 'top', dataIndex: 121 }, x: 10, y: 10 });
    expect(hitTest(s, 17, 10)?.ref.seriesId).toBe('under');
    expect(hitTest(s, 200, 200)).toBeNull();
  });

  it('hits path nodes via even-odd hitPolygons (polygon, hole, multi-polygon)', () => {
    const outer = [10, 10, 60, 10, 60, 60, 10, 60];
    const hole = [25, 25, 45, 25, 45, 45, 25, 45];
    const island = [70, 70, 90, 70, 90, 90, 70, 90];
    const s = scene([
      {
        kind: 'path',
        d: 'M10 10L60 10L60 60L10 60Z',
        hitPolygons: [outer, hole, island],
        ref: { seriesId: 'map', dataIndex: 3 },
      },
      {
        kind: 'path',
        d: 'M0 0L5 0L5 5Z',
        ref: { seriesId: 'no-poly', dataIndex: 0 },
      },
    ]);
    expect(hitTest(s, 15, 15)).toEqual({ ref: { seriesId: 'map', dataIndex: 3 }, x: 15, y: 15 });
    expect(hitTest(s, 35, 35)).toBeNull(); // inside hole (even-odd)
    expect(hitTest(s, 80, 80)).toEqual({ ref: { seriesId: 'map', dataIndex: 3 }, x: 80, y: 80 });
    expect(hitTest(s, 2, 2)).toBeNull(); // path without hitPolygons is ignored
    expect(hitTest(s, 65, 65)).toBeNull(); // outside all rings
  });
});

describe('PointHitIndex and findNearestPointHit (#42)', () => {
  const anchor = (
    seriesId: string,
    dataIndex: number,
    x: number,
    y: number,
    kind: DatumAnchor['kind'] = 'circle',
  ): DatumAnchor => ({
    seriesId,
    dataIndex,
    key: dataIndex,
    x,
    y,
    color: '#6366f1',
    kind,
    value: dataIndex,
  });

  it('indexes only point (circle) anchors and enforces inclusive Euclidean radius', () => {
    const idx = createPointHitIndex([
      anchor('bars', 0, 20, 20, 'rect'),
      anchor('pie', 0, 20, 20, 'arc'),
      anchor('line', 0, 20, 20, 'circle'),
    ]);
    expect(idx.points).toHaveLength(1);
    expect(findNearestPointHit(idx, 20, 20)).toEqual({
      ref: { seriesId: 'line', dataIndex: 0 },
      x: 20,
      y: 20,
    });
    // Exact boundary (d === POINT_HIT_RADIUS) is inclusive
    expect(findNearestPointHit(idx, 20 + POINT_HIT_RADIUS, 20)).toEqual({
      ref: { seriesId: 'line', dataIndex: 0 },
      x: 20,
      y: 20,
    });
    // Just outside radius returns null
    expect(findNearestPointHit(idx, 20 + POINT_HIT_RADIUS + 0.01, 20)).toBeNull();
    // Invalid or negative radius returns null
    expect(findNearestPointHit(idx, 20, 20, -1)).toBeNull();
    expect(findNearestPointHit(idx, 20, 20, Number.NaN)).toBeNull();
  });

  it('breaks exact distance ties in favor of the later anchor in compile order (linear and grid)', () => {
    // Below SPATIAL_INDEX_THRESHOLD (linear scan)
    const small = createPointHitIndex([anchor('s1', 0, 50, 50), anchor('s2', 1, 50, 50)]);
    expect(findNearestPointHit(small, 53, 54)).toEqual({
      ref: { seriesId: 's2', dataIndex: 1 },
      x: 50,
      y: 50,
    });

    // Above SPATIAL_INDEX_THRESHOLD (2D uniform grid)
    const denseAnchors: DatumAnchor[] = [];
    for (let i = 0; i < 120; i++) {
      denseAnchors.push(anchor('s0', i, i * 3, 100));
    }
    denseAnchors.push(anchor('s1', 50, 150, 100)); // coincides with s0[50] at (150, 100)
    const large = createPointHitIndex(denseAnchors);
    expect(findNearestPointHit(large, 150, 100)).toEqual({
      ref: { seriesId: 's1', dataIndex: 50 },
      x: 150,
      y: 100,
    });
    expect(findNearestPointHit(large, 150, 100 + POINT_HIT_RADIUS)).toEqual({
      ref: { seriesId: 's1', dataIndex: 50 },
      x: 150,
      y: 100,
    });
    expect(findNearestPointHit(large, 150, 100 + POINT_HIT_RADIUS + 1)).toBeNull();
  });
});

describe('linkHitTestScene interaction-modified geometry (#43)', () => {
  const buildDenseCircles = (count = 80): CircleNode[] =>
    Array.from({ length: count }, (_, i) => ({
      kind: 'circle',
      cx: 20 + (i % 10) * 20,
      cy: 20 + Math.floor(i / 10) * 20,
      r: 3.5,
      ref: { seriesId: 's0', dataIndex: i },
    }));

  const cloneFresh = (s: Scene): Scene => ({
    ...s,
    root: { ...s.root, children: [...s.root.children] },
  });

  it('matches fresh hitTest for expanded and shrunk markers without rebuilding base grid', () => {
    const baseCircles = buildDenseCircles(80);
    const baseGroup: GroupNode = { kind: 'group', id: 'series-s0', children: baseCircles };
    const baseScene = scene([baseGroup]);

    const spy = vi.spyOn(spatialIndex, 'createGridIndex');
    try {
      // Prime base index once
      expect(hitTest(baseScene, 20, 20)?.ref).toEqual({ seriesId: 's0', dataIndex: 0 });
      expect(spy).toHaveBeenCalledTimes(1);

      // 1. Expand marker 0 from r=3.5 to r=4.5; query 4px from center
      const expandedChildren = baseCircles.map((c, i) => (i === 0 ? { ...c, r: 4.5 } : c));
      const expandedLinked = scene([{ ...baseGroup, children: expandedChildren }]);
      const expandedFresh = cloneFresh(expandedLinked);

      linkHitTestScene(expandedLinked, baseScene);
      expect(hitTest(expandedLinked, 24, 20)).toEqual(hitTest(expandedFresh, 24, 20));
      expect(hitTest(expandedLinked, 24, 20)?.ref).toEqual({ seriesId: 's0', dataIndex: 0 });

      // 2. Shrink marker 0 from r=3.5 to r=2; query 3px from center (must miss, not stick)
      const shrunkChildren = baseCircles.map((c, i) => (i === 0 ? { ...c, r: 2 } : c));
      const shrunkLinked = scene([{ ...baseGroup, children: shrunkChildren }]);
      const shrunkFresh = cloneFresh(shrunkLinked);

      linkHitTestScene(shrunkLinked, baseScene);
      expect(hitTest(shrunkLinked, 23, 20)).toEqual(hitTest(shrunkFresh, 23, 20));
      expect(hitTest(shrunkLinked, 23, 20)).toBeNull();

      // Base grid was built once; expandedFresh + shrunkFresh each built 1 fresh grid (total 3),
      // while linked scenes added 0 full grid rebuilds.
      expect(spy).toHaveBeenCalledTimes(3);
    } finally {
      spy.mockRestore();
    }
  });

  it('matches fresh hitTest for changed bar geometry (borderRadius and bounds)', () => {
    const baseBars: RectNode[] = Array.from({ length: 80 }, (_, i) => ({
      kind: 'rect',
      x: 10 + (i % 10) * 30,
      y: 10 + Math.floor(i / 10) * 30,
      width: 24,
      height: 24,
      ref: { seriesId: 'bars', dataIndex: i },
    }));
    const baseGroup: GroupNode = { kind: 'group', id: 'series-bars', children: baseBars };
    const baseScene = scene([baseGroup]);

    expect(hitTest(baseScene, 11, 11)?.ref).toEqual({ seriesId: 'bars', dataIndex: 0 });

    // Round bar 0 corners to radius 12 -> corner (11, 11) is now outside the rounded arc
    const roundedLinked = scene([
      {
        ...baseGroup,
        children: baseBars.map((b, i) => (i === 0 ? { ...b, radius: 12 } : b)),
      },
    ]);
    const roundedFresh = cloneFresh(roundedLinked);
    linkHitTestScene(roundedLinked, baseScene);

    // Corner clipped by borderRadius misses in both linked and fresh
    expect(hitTest(roundedLinked, 11, 11)).toBeNull();
    expect(hitTest(roundedLinked, 11, 11)).toEqual(hitTest(roundedFresh, 11, 11));
    // Center still hits
    expect(hitTest(roundedLinked, 22, 22)?.ref).toEqual({ seriesId: 'bars', dataIndex: 0 });

    // Expanded bar width hits outside original bounds in both linked and fresh
    const widerLinked = scene([
      {
        ...baseGroup,
        children: baseBars.map((b, i) => (i === 0 ? { ...b, width: 28 } : b)),
      },
    ]);
    const widerFresh = cloneFresh(widerLinked);
    linkHitTestScene(widerLinked, baseScene);
    expect(hitTest(widerLinked, 36, 22)).toEqual(hitTest(widerFresh, 36, 22));
    expect(hitTest(widerLinked, 36, 22)?.ref).toEqual({ seriesId: 'bars', dataIndex: 0 });
  });

  it('hits transient markers and preserves exact paint-order precedence across groups', () => {
    const bars: RectNode[] = Array.from({ length: 80 }, (_, i) => ({
      kind: 'rect',
      x: 10 + (i % 10) * 20,
      y: 10 + Math.floor(i / 10) * 20,
      width: 16,
      height: 16,
      ref: { seriesId: 'bars', dataIndex: i },
    }));
    const barGroup: GroupNode = { kind: 'group', id: 'series-bars', children: bars };
    const linePath: SceneNode = { kind: 'path', id: 'line-0', d: 'M 10 10 L 100 10' };

    // Case A: markerless line group painted AFTER bars -> transient marker wins over bar 0
    const lineAfterBase = scene([
      barGroup,
      { kind: 'group', id: 'series-line', children: [linePath] },
    ]);
    const transient: CircleNode = {
      kind: 'circle',
      id: 'active-marker-0',
      cx: 18,
      cy: 18,
      r: 5,
      ref: { seriesId: 'line', dataIndex: 0 },
    };
    const lineAfterLinked = scene([
      barGroup,
      { kind: 'group', id: 'series-line', children: [linePath, transient] },
    ]);
    const lineAfterFresh = cloneFresh(lineAfterLinked);
    linkHitTestScene(lineAfterLinked, lineAfterBase);
    expect(hitTest(lineAfterLinked, 18, 18)).toEqual(hitTest(lineAfterFresh, 18, 18));
    expect(hitTest(lineAfterLinked, 18, 18)?.ref).toEqual({ seriesId: 'line', dataIndex: 0 });

    // Case B: markerless line group painted BEFORE bars -> bar 0 wins over transient marker
    const lineBeforeBase = scene([
      { kind: 'group', id: 'series-line', children: [linePath] },
      barGroup,
    ]);
    const lineBeforeLinked = scene([
      { kind: 'group', id: 'series-line', children: [linePath, transient] },
      barGroup,
    ]);
    const lineBeforeFresh = cloneFresh(lineBeforeLinked);
    linkHitTestScene(lineBeforeLinked, lineBeforeBase);
    expect(hitTest(lineBeforeLinked, 18, 18)).toEqual(hitTest(lineBeforeFresh, 18, 18));
    expect(hitTest(lineBeforeLinked, 18, 18)?.ref).toEqual({ seriesId: 'bars', dataIndex: 0 });
  });

  it('returns updated stable keys and matches a fresh index for large overlays (#43)', () => {
    const children = buildDenseCircles().map((n, i) => ({
      ...n,
      ref: { seriesId: 's0', dataIndex: i, key: `old-${i}` },
    }));
    const source = scene(children);
    const target = scene(children.map((n, i) => ({ ...n, ref: { ...n.ref, key: `new-${i}` } })));
    linkHitTestScene(target, source);
    const fresh = cloneFresh(target);
    for (let i = 0; i < children.length; i++) {
      const { cx, cy } = children[i]!;
      expect(hitTest(target, cx, cy)).toEqual(hitTest(fresh, cx, cy));
      expect(hitTest(target, cx, cy)?.ref.key).toBe(`new-${i}`);
    }
  });

  it('matches fresh hit testing with asymmetric oversized rounded corners (#43)', () => {
    const bars: RectNode[] = Array.from({ length: 80 }, (_, i) => ({
      kind: 'rect',
      x: (i % 10) * 30,
      y: Math.floor(i / 10) * 30,
      width: 24,
      height: 24,
      ref: { seriesId: 'bars', dataIndex: i },
    }));
    const source = scene(bars);
    const target = scene(
      bars.map((bar, i) => (i === 0 ? { ...bar, radius: [48, 0, 24, 0] as const } : bar)),
    );
    linkHitTestScene(target, source);
    const fresh = cloneFresh(target);
    for (let x = 0; x <= 24; x++) {
      for (let y = 0; y <= 24; y++) {
        expect(hitTest(target, x, y)).toEqual(hitTest(fresh, x, y));
      }
    }
    expect(hitTest(target, 0, 0)).toBeNull();
    expect(hitTest(target, 24, 0)?.ref.dataIndex).toBe(0);
  });

  it('matches fresh hit testing for deterministic randomized scene edits', () => {
    let seed = 0x43;
    const rand = (max: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % max;
    };
    for (let trial = 0; trial < 32; trial++) {
      const groups: GroupNode[] = Array.from({ length: 4 }, (_, g) => ({
        kind: 'group',
        children: Array.from({ length: trial % 2 === 0 ? 8 : 24 }, (_, i): CircleNode => ({
          kind: 'circle',
          cx: rand(100),
          cy: rand(100),
          r: rand(12) + 1,
          ref: { seriesId: `s${g}`, dataIndex: i },
        })),
      }));
      const source = scene(groups);
      const edited: GroupNode[] = groups.map((group, g) => ({
        ...group,
        children: [
          ...group.children.flatMap<SceneNode>((n) => {
            if (n.kind !== 'circle') return [n];
            const op = rand(5);
            if (op === 0) return [];
            if (op === 1) return [{ ...n, r: rand(16) + 1 }];
            if (op === 2) return [{ ...n, cx: rand(100), cy: rand(100) }];
            if (op === 3) return [{ ...n, style: { opacity: 0.3 } }];
            return [n];
          }),
          {
            kind: 'circle',
            cx: 50,
            cy: 50,
            r: 5,
            ref: { seriesId: `s${g}`, dataIndex: 100 },
          },
        ],
      }));
      // Every group inserts a transient mark at the same point; later groups win.
      const target = scene(edited);
      linkHitTestScene(target, source);
      const fresh = cloneFresh(target);
      expect(hitTest(target, 50, 50)?.ref).toEqual({ seriesId: 's3', dataIndex: 100 });
      for (let i = 0; i < 128; i++) {
        const x = rand(120) - 10;
        const y = rand(120) - 10;
        expect(hitTest(target, x, y)).toEqual(hitTest(fresh, x, y));
      }
      // Remove the topmost transient mark in the next independently linked frame.
      const last = edited[3]!;
      const next = scene([
        ...edited.slice(0, 3),
        { ...last, children: last.children.slice(0, -1) },
      ]);
      linkHitTestScene(next, source);
      expect(hitTest(next, 50, 50)).toEqual(hitTest(cloneFresh(next), 50, 50));
      expect(hitTest(next, 50, 50)?.ref).not.toEqual({ seriesId: 's3', dataIndex: 100 });
    }
  });
});
