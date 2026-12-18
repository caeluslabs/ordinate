import { describe, expect, it } from 'vitest';
import type { Easing } from '../api/ordinate-api.js';
import type { NormalizedAnimation } from '../normalize/types.js';
import type { ArcNode, CircleNode, GroupNode, PathNode, RectNode, Scene } from '../scene/types.js';
import {
  computeTransitionDuration,
  createAnimator,
  evaluateEasing,
  interpolateColor,
  interpolatePathD,
  reconcileScene,
  shouldAnimate,
  type SeriesOrigin,
} from './reconciler.js';

const baseAnim = (over: Partial<NormalizedAnimation> = {}): NormalizedAnimation => ({
  enabled: true,
  duration: 400,
  easing: 'linear',
  reducedMotion: 'system',
  ...over,
});

const barScene = (heights: number[], bg = '#ffffff', fill = '#6366f1'): Scene => ({
  width: 200,
  height: 100,
  background: bg,
  root: {
    kind: 'group',
    children: [
      {
        kind: 'group',
        id: 'series-s',
        children: heights.map((h, i) => ({
          kind: 'rect' as const,
          x: 10 + i * 30,
          y: 100 - h,
          width: 20,
          height: h,
          radius: [4, 4, 0, 0] as const,
          style: { fill },
          ref: { seriesId: 's', dataIndex: i },
        })),
      },
    ],
  },
});

describe('easing, reduced motion, color & path interpolation', () => {
  it('evaluates all 7 contract easings cleanly within [0, 1]', () => {
    const names: Easing[] = [
      'linear',
      'quadIn',
      'quadOut',
      'quadInOut',
      'cubicIn',
      'cubicOut',
      'cubicInOut',
    ];
    for (const name of names) {
      expect(evaluateEasing(name, -0.5)).toBe(0);
      expect(evaluateEasing(name, 0)).toBe(0);
      expect(evaluateEasing(name, 1)).toBe(1);
      expect(evaluateEasing(name, 1.5)).toBe(1);
      expect(evaluateEasing(name, 0.25)).toBeLessThan(evaluateEasing(name, 0.75));
    }
    expect(evaluateEasing('quadOut', 0.5)).toBeGreaterThan(0.5);
    expect(evaluateEasing('cubicIn', 0.5)).toBeLessThan(0.5);
    expect(evaluateEasing('cubicInOut', 0.5)).toBe(0.5);
  });

  it('honors enabled and reducedMotion modes', () => {
    expect(shouldAnimate(baseAnim({ enabled: false }), false)).toBe(false);
    expect(shouldAnimate(baseAnim({ reducedMotion: 'always' }), false)).toBe(false);
    expect(shouldAnimate(baseAnim({ reducedMotion: 'system' }), true)).toBe(false);
    expect(shouldAnimate(baseAnim({ reducedMotion: 'system' }), false)).toBe(true);
    expect(shouldAnimate(baseAnim({ reducedMotion: 'never' }), true)).toBe(true);
  });

  it('interpolates hex/rgba colors and falls back gracefully for other CSS syntaxes', () => {
    expect(interpolateColor('#000000', '#ffffff', 0.5)).toBe('rgb(128, 128, 128)');
    expect(interpolateColor('#000', '#fff', 0)).toBe('#000');
    expect(interpolateColor('#000', '#fff', 1)).toBe('#fff');
    expect(interpolateColor('rgba(0, 100, 200, 0)', 'rgba(100, 200, 0, 1)', 0.5)).toBe(
      'rgba(50, 150, 100, 0.5)',
    );
    expect(interpolateColor('hsl(0 0% 0%)', 'hsl(0 0% 100%)', 0.2)).toBe('hsl(0 0% 0%)');
    expect(interpolateColor('hsl(0 0% 0%)', 'hsl(0 0% 100%)', 0.8)).toBe('hsl(0 0% 100%)');
  });

  it('never paints final boxplot segments over intermediate path geometry', () => {
    const sample = (y: number): Scene => ({
      width: 100,
      height: 100,
      root: {
        kind: 'group',
        children: [
          {
            kind: 'group',
            id: 'series-s',
            children: [
              { kind: 'path', id: 'median-0', d: `M 0 ${y} L 20 ${y}`, segments: [0, y, 20, y] },
            ],
          },
        ],
      },
    });
    const to = sample(20);
    const origins = new Map([['s', { horiz: false, basePx: 100 }]]);
    for (const from of [null, sample(100)]) {
      const frame = reconcileScene(from, to, 200, baseAnim(), origins);
      const child = (frame.root.children[0] as GroupNode).children[0] as PathNode;
      expect(child.d).toEqual('M 0 60 L 20 60');
      expect(child.segments).toBeUndefined();
    }
  });

  it('morphs matching SVG path command skeletons and returns null when commands differ', () => {
    expect(interpolatePathD('M 0 100 L 50 60', 'M 0 20 L 50 0', 0.5)).toBe('M 0 60 L 50 30');
    expect(interpolatePathD('M 0 100 C 10 80 20 60 30 40', 'M 0 100 L 30 40', 0.5)).toBeNull();
  });
});

describe('reconcileScene', () => {
  it('uses distinct phase times and only staggers the new marks', () => {
    const one = barScene([40]);
    const three = barScene([80, 50, 20]);
    const config = baseAnim({
      update: { duration: 100 },
      enter: { duration: 200, delay: 20 },
      exit: { duration: 300, delay: 30 },
      stagger: 40,
    });
    expect(computeTransitionDuration(one, one, config)).toBe(100);
    expect(computeTransitionDuration(one, three, config)).toBe(260);
    expect(computeTransitionDuration(three, one, config)).toBe(330);
    const heights = (from: Scene, to: Scene, time: number) => {
      const frame = reconcileScene(from, to, time, config);
      const group = frame.root.children[0] as GroupNode;
      return group.children.map((node) => (node as RectNode).height);
    };
    expect(heights(one, three, 120)).toEqual([80, 25, 6]);
    expect(heights(three, one, 180)).toEqual([40, 25, 10]);
    expect(heights(three, one, 330)).toEqual([40]);
  });

  it('preserves a clipped viewport on an exiting series group', () => {
    const clip = { x: 10, y: 12, width: 80, height: 60 };
    const from: Scene = {
      width: 100,
      height: 90,
      root: {
        kind: 'group',
        children: [
          {
            kind: 'group',
            id: 'series-clipped',
            clip,
            children: [
              {
                kind: 'rect',
                x: 20,
                y: 20,
                width: 30,
                height: 30,
                style: { fill: '#123456' },
                ref: { seriesId: 'clipped', dataIndex: 0 },
              },
            ],
          },
        ],
      },
    };
    const to: Scene = { width: 100, height: 90, root: { kind: 'group', children: [] } };
    const frame = reconcileScene(from, to, 50, baseAnim({ exit: { duration: 100 } }));

    expect(frame.root.children[0]).toMatchObject({ kind: 'group', clip });
  });

  it('grows entering bars from baseline with stagger and supports horizontal/negative origins', () => {
    const origins = new Map<string, SeriesOrigin>([['s', { horiz: false, basePx: 100 }]]);
    const target = barScene([80, 40]);
    const cfg = baseAnim({ duration: 200, stagger: 50 });
    expect(computeTransitionDuration(null, target, cfg)).toBe(250);

    // At 100ms: bar 0 is at 50% (height 40, y 60); bar 1 (delay 50ms) is at 25% (height 10, y 90)
    const mid = reconcileScene(null, target, 100, cfg, origins);
    const rects = (mid.root.children[0] as GroupNode).children as RectNode[];
    expect(rects[0]?.height).toBeCloseTo(40);
    expect(rects[0]?.y).toBeCloseTo(60);
    expect(rects[1]?.height).toBeCloseTo(10);
    expect(rects[1]?.y).toBeCloseTo(90);

    // Horizontal negative bar grows leftward from basePx = 100
    const hTarget: Scene = {
      width: 200,
      height: 100,
      root: {
        kind: 'group',
        children: [
          {
            kind: 'group',
            id: 'series-h',
            children: [
              {
                kind: 'rect',
                x: 40,
                y: 20,
                width: 60,
                height: 20,
                ref: { seriesId: 'h', dataIndex: 0 },
              },
            ],
          },
        ],
      },
    };
    const hMid = reconcileScene(
      null,
      hTarget,
      100,
      baseAnim({ duration: 200 }),
      new Map([['h', { horiz: true, basePx: 100 }]]),
    );
    const hr = ((hMid.root.children[0] as GroupNode).children[0] as RectNode)!;
    expect(hr.x).toBeCloseTo(70);
    expect(hr.width).toBeCloseTo(30);
  });

  it('interpolates updates, morphs line paths, strips ref on exiting ghosts, and differentiates pie initial vs wedge enter', () => {
    const origins = new Map<string, SeriesOrigin>([['s', { horiz: false, basePx: 100 }]]);
    const from = barScene([40, 80], '#000000', '#000000');
    const to = barScene([80], '#ffffff', '#ffffff');
    const cfg = baseAnim({ update: { duration: 200 }, exit: { duration: 100 } });

    const mid = reconcileScene(from, to, 50, cfg, origins, origins);
    expect(mid.background).toBe('rgb(64, 64, 64)');
    const group = mid.root.children[0] as GroupNode;
    expect(group.children).toHaveLength(2);
    // Bar 0 updating 25% of way from 40 -> 80 = 50
    expect((group.children[0] as RectNode).height).toBeCloseTo(50);
    // Bar 1 exiting 50% of way from 80 -> 0 = 40, ref stripped so hitTest ignores ghost
    const ghost = group.children[1] as RectNode;
    expect(ghost.height).toBeCloseTo(40);
    expect(ghost.ref).toBeUndefined();
    expect(ghost.style?.opacity).toBeCloseTo(0.5);

    // Line enter rises from baseline along with circle marker
    const lineTarget: Scene = {
      width: 100,
      height: 100,
      root: {
        kind: 'group',
        children: [
          {
            kind: 'group',
            id: 'series-l',
            children: [
              { kind: 'path', id: 'line-0', d: 'M 0 20 L 100 60', style: { stroke: '#6366f1' } },
              { kind: 'circle', cx: 0, cy: 20, r: 4, ref: { seriesId: 'l', dataIndex: 0 } },
            ],
          },
        ],
      },
    };
    const lMid = reconcileScene(
      null,
      lineTarget,
      100,
      baseAnim({ duration: 200 }),
      new Map([['l', { horiz: false, basePx: 100 }]]),
    );
    const lKids = (lMid.root.children[0] as GroupNode).children;
    expect((lKids[0] as PathNode).d).toBe('M 0 60 L 100 80');
    expect((lKids[1] as CircleNode).cy).toBeCloseTo(60);
    expect((lKids[1] as CircleNode).r).toBeCloseTo(2);

    // Pie initial mount fans from 0; subsequent slice enter wedges open from its startAngle
    const pieTo: Scene = {
      width: 100,
      height: 100,
      root: {
        kind: 'group',
        children: [
          {
            kind: 'group',
            id: 'series-p',
            children: [
              {
                kind: 'arc',
                cx: 50,
                cy: 50,
                innerRadius: 20,
                outerRadius: 40,
                startAngle: 1,
                endAngle: 3,
                ref: { seriesId: 'p', dataIndex: 0 },
              },
            ],
          },
        ],
      },
    };
    const pieGroup = pieTo.root.children[0] as GroupNode;
    const sector = pieGroup.children[0] as ArcNode;
    const rounded: Scene = {
      ...pieTo,
      root: {
        ...pieTo.root,
        children: [{ ...pieGroup, children: [{ ...sector, cornerRadius: 12 }] }],
      },
    };
    const halfway = reconcileScene(pieTo, rounded, 100, baseAnim({ duration: 200 }));
    expect((halfway.root.children[0] as GroupNode).children[0]).toMatchObject({ cornerRadius: 6 });

    const pieInitial = reconcileScene(null, pieTo, 100, baseAnim({ duration: 200 }));
    const a0 = (pieInitial.root.children[0] as GroupNode).children[0] as ArcNode;
    expect(a0.startAngle).toBeCloseTo(0.5);
    expect(a0.endAngle).toBeCloseTo(1.5);

    const pieUpdateEnter = reconcileScene(
      { width: 100, height: 100, root: { kind: 'group', children: [] } },
      pieTo,
      100,
      baseAnim({ duration: 200 }),
    );
    const a1 = (pieUpdateEnter.root.children[0] as GroupNode).children[0] as ArcNode;
    expect(a1.startAngle).toBeCloseTo(1);
    expect(a1.endAngle).toBeCloseTo(2);
  });
});

describe('createAnimator', () => {
  it('drives frames to exact target scene and smoothly retargets mid-flight', () => {
    let clock = 0;
    let pending: ((ts: number) => void) | null = null;
    const frames: Scene[] = [];
    const anim = createAnimator({
      now: () => clock,
      requestFrame: (cb) => {
        pending = cb;
        return () => {
          if (pending === cb) pending = null;
        };
      },
      onFrame: (s) => frames.push(s),
    });
    const origins = new Map<string, SeriesOrigin>([['s', { horiz: false, basePx: 100 }]]);
    const s1 = barScene([100]);
    const s2 = barScene([0]);

    anim.start(s1, baseAnim({ duration: 200 }), origins);
    expect(anim.active).toBe(true);
    expect(((frames.at(-1)!.root.children[0] as GroupNode).children[0] as RectNode).height).toBe(0);

    // Step to 100ms (bar height = 50), then retarget to height 0 over 200ms
    clock = 100;
    pending!(100);
    expect(
      ((frames.at(-1)!.root.children[0] as GroupNode).children[0] as RectNode).height,
    ).toBeCloseTo(50);

    anim.start(s2, baseAnim({ duration: 200 }), origins);
    clock = 200; // 100ms into second transition -> halfway from 50 to 0 = 25
    pending!(200);
    expect(
      ((frames.at(-1)!.root.children[0] as GroupNode).children[0] as RectNode).height,
    ).toBeCloseTo(25);

    clock = 300; // done -> emits exact s2 target reference
    pending!(300);
    expect(anim.active).toBe(false);
    expect(frames.at(-1)).toBe(s2);
  });

  it('separates raw keys, indices, series and IDs during a reorder', () => {
    const scene = (reverse: boolean): Scene => {
      const rect = { kind: 'rect', y: 0, height: 10, width: 10 } as const;
      const marks: RectNode[] = [
        { ...rect, x: 10, ref: { seriesId: 's', dataIndex: 0 } },
        { ...rect, x: 20, ref: { seriesId: 's', dataIndex: 1, key: 0 } },
        { ...rect, x: 30, ref: { seriesId: 's', dataIndex: 2, key: '' } },
        { ...rect, x: 40, ref: { seriesId: 's', dataIndex: 3, key: '0' } },
        { ...rect, x: 50, ref: { seriesId: 't', dataIndex: 4, key: 0 } },
        { ...rect, x: 60, id: '0' },
      ];
      return {
        width: 100,
        height: 100,
        root: {
          kind: 'group',
          children: [
            {
              kind: 'group',
              id: 'series-s',
              children: reverse ? marks.reverse().map((node) => ({ ...node, x: 0 })) : marks,
            },
          ],
        },
      };
    };
    const mid = reconcileScene(scene(false), scene(true), 200, baseAnim());
    const marks = (mid.root.children[0] as GroupNode).children as RectNode[];
    expect(marks.map((m) => m.x)).toEqual([30, 25, 20, 15, 10, 5]);
  });

  it('reconciles keyed marks across reordering, insertion, removal, value updates, and type-distinct keys (#28)', () => {
    const origins = new Map<string, SeriesOrigin>([['s', { horiz: false, basePx: 100 }]]);
    const keyedScene = (
      items: ReadonlyArray<{ key: string | number; x: number; h: number }>,
    ): Scene => ({
      width: 200,
      height: 100,
      root: {
        kind: 'group',
        children: [
          {
            kind: 'group',
            id: 'series-s',
            children: items.map((it, idx) => ({
              kind: 'rect' as const,
              x: it.x,
              y: 100 - it.h,
              width: 20,
              height: it.h,
              style: { fill: '#3b82f6' },
              ref: { seriesId: 's', dataIndex: idx, key: it.key },
            })),
          },
        ],
      },
    });

    // Pure reorder: A (h=10) at x=10, B (h=90) at x=60 -> B at x=10, A at x=60
    const before = keyedScene([
      { key: 'A', x: 10, h: 10 },
      { key: 'B', x: 60, h: 90 },
    ]);
    const reordered = keyedScene([
      { key: 'B', x: 10, h: 90 },
      { key: 'A', x: 60, h: 10 },
    ]);
    const mid = reconcileScene(
      before,
      reordered,
      100,
      baseAnim({ duration: 200, easing: 'linear' }),
      origins,
      origins,
    );
    const midRects = (mid.root.children[0] as GroupNode).children as RectNode[];
    // B moves x 60 -> 10 (mid 35) while keeping height 90 and updated dataIndex 0
    expect(midRects[0]).toMatchObject({
      x: 35,
      y: 10,
      height: 90,
      ref: { seriesId: 's', dataIndex: 0, key: 'B' },
    });
    // A moves x 10 -> 60 (mid 35) while keeping height 10 and updated dataIndex 1
    expect(midRects[1]).toMatchObject({
      x: 35,
      y: 90,
      height: 10,
      ref: { seriesId: 's', dataIndex: 1, key: 'A' },
    });

    // Simultaneous reorder + value change (A: 10 -> 50), insertion (C: 80), removal (B: 90)
    const mixed = keyedScene([
      { key: 'C', x: 10, h: 80 },
      { key: 'A', x: 60, h: 50 },
    ]);
    expect(computeTransitionDuration(before, mixed, baseAnim({ duration: 200 }))).toBe(200);
    const mixedMid = reconcileScene(
      before,
      mixed,
      100,
      baseAnim({ duration: 200, easing: 'linear' }),
      origins,
      origins,
    );
    const mixedChildren = (mixedMid.root.children[0] as GroupNode).children as RectNode[];
    expect(mixedChildren).toHaveLength(3);
    // C enters from baseline (height 0 -> 80 => 40 at t=0.5)
    expect(mixedChildren[0]).toMatchObject({
      x: 10,
      height: 40,
      ref: { seriesId: 's', dataIndex: 0, key: 'C' },
    });
    // A updates position (10 -> 60 => 35) AND value (10 -> 50 => 30)
    expect(mixedChildren[1]).toMatchObject({
      x: 35,
      height: 30,
      ref: { seriesId: 's', dataIndex: 1, key: 'A' },
    });
    // B exits toward baseline (90 -> 0 => 45) with ref stripped
    expect(mixedChildren[2]?.height).toBeCloseTo(45);
    expect(mixedChildren[2]?.ref).toBeUndefined();

    // Numeric key 1 and string key '1' do not collide; raw duplicate keys consume 1-to-1 FIFO
    const distinctBefore = keyedScene([
      { key: 1, x: 10, h: 20 },
      { key: '1', x: 60, h: 80 },
    ]);
    const distinctAfter = keyedScene([
      { key: '1', x: 10, h: 80 },
      { key: 1, x: 60, h: 20 },
    ]);
    const distinctMid = (
      reconcileScene(
        distinctBefore,
        distinctAfter,
        100,
        baseAnim({ duration: 200, easing: 'linear' }),
        origins,
        origins,
      ).root.children[0] as GroupNode
    ).children as RectNode[];
    expect(distinctMid[0]?.height).toBe(80);
    expect(distinctMid[1]?.height).toBe(20);

    const dupFrom = keyedScene([
      { key: 'dup', x: 10, h: 20 },
      { key: 'dup', x: 60, h: 80 },
    ]);
    const orderedDup = keyedScene([
      { key: 'dup', x: 10, h: 30 },
      { key: 'dup', x: 60, h: 40 },
    ]);
    const orderedFrame = reconcileScene(
      dupFrom,
      orderedDup,
      100,
      baseAnim({ duration: 200 }),
      origins,
      origins,
    );
    const orderedRects = (orderedFrame.root.children[0] as GroupNode).children as RectNode[];
    expect(orderedRects.map((rect) => rect.height)).toEqual([25, 60]);

    const dupTo = keyedScene([{ key: 'dup', x: 10, h: 20 }]);
    const durations = baseAnim({ update: { duration: 100 }, exit: { duration: 300 } });
    expect(computeTransitionDuration(dupFrom, dupFrom, durations)).toBe(100);
    expect(computeTransitionDuration(dupFrom, dupTo, durations)).toBe(300);
    const dupMid = (
      reconcileScene(
        dupFrom,
        dupTo,
        100,
        baseAnim({ duration: 200, easing: 'linear' }),
        origins,
        origins,
      ).root.children[0] as GroupNode
    ).children as RectNode[];
    expect(dupMid).toHaveLength(2); // 1 matched update + 1 exiting duplicate
    expect(dupMid[0]?.height).toBe(20);
    expect(dupMid[1]?.ref).toBeUndefined();

    // A shared node can occupy two paint slots. Only the first slot matches.
    const group = dupTo.root.children[0] as GroupNode;
    const repeated = {
      ...dupTo,
      root: {
        ...dupTo.root,
        children: [{ ...group, children: [...group.children, ...group.children] }],
      },
    };
    expect(computeTransitionDuration(repeated, dupTo, durations)).toBe(300);
    const sharedMid = reconcileScene(repeated, dupTo, 150, durations, origins, origins);
    const children = (sharedMid.root.children[0] as GroupNode).children;
    expect(children).toHaveLength(2);
    expect(children[0]?.ref).toBeDefined();
    expect(children[1]?.ref).toBeUndefined();
  });
});
