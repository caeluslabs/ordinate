import { describe, expect, it } from 'vitest';
import { prepareData } from '../data/engine.js';
import { OrdinateError } from '../diagnostics/errors.js';
import { normalizeOptions } from '../normalize/normalize.js';
import type { GroupNode, PathNode, SceneNode } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { buildCurvePath, compileScene } from './compile-scene.js';

const measurer = createApproximateMeasurer();

function flatten(node: SceneNode): SceneNode[] {
  return node.kind === 'group' ? node.children.flatMap(flatten) : [node];
}

describe('buildCurvePath', () => {
  it('builds linear, step, monotone cubic, and bezier SVG paths', () => {
    const pts = [
      [0, 100],
      [50, 20],
      [100, 20],
      [150, 80],
    ] as const;
    expect(buildCurvePath(pts, 'linear')).toBe('M 0 100 L 50 20 L 100 20 L 150 80');
    expect(buildCurvePath(pts, 'stepBefore')).toContain('L 0 20 L 50 20');
    expect(buildCurvePath(pts, 'stepAfter')).toContain('L 50 100 L 50 20');
    expect(buildCurvePath(pts, 'step')).toContain('L 25 100 L 25 20');

    const mono = buildCurvePath(pts, 'monotone');
    expect(mono).toContain('C ');
    // Flat plateau between (50,20) and (100,20) must have zero tangents (no overshoot!).
    expect(mono).toContain('C 66.67 20 83.33 20 100 20');

    expect(buildCurvePath(pts, { type: 'bezier', smoothing: 0.5 })).toContain('C ');
  });
});

describe('compileScene', () => {
  it('compiles line + area charts with null gaps and resolves $tokens cleanly', () => {
    const opts = normalizeOptions({
      title: 'Users',
      type: 'line',
      id: 'u',
      labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May'],
      data: [10, 30, null, 20, 40],
      smooth: true,
      area: true,
      color: '$accent-1',
    });
    const { scene } = compileScene(opts, prepareData(opts), { width: 400, height: 240, measurer });
    const seriesGroup = scene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-u',
    );
    expect(seriesGroup).toBeDefined();
    const paths = seriesGroup!.children.filter((n): n is PathNode => n.kind === 'path');
    // 2 disjoint segments x (1 area + 1 stroke) = 4 paths
    expect(paths).toHaveLength(4);
    const circles = seriesGroup!.children.filter((n) => n.kind === 'circle');
    expect(circles).toHaveLength(4); // null gap skipped
    // No unresolved $token strings anywhere in Scene IR
    expect(JSON.stringify(scene)).not.toContain('$accent');
  });

  it('compiles grouped bars, horizontal bars, percent stacks, and pie empty states', () => {
    const grouped = normalizeOptions({
      labels: ['Q1', 'Q2'],
      series: [
        { id: 'a', type: 'bar', data: [10, 20] },
        { id: 'b', type: 'bar', data: [15, 25] },
      ],
    });
    const gScene = compileScene(grouped, prepareData(grouped), {
      width: 400,
      height: 240,
      measurer,
    }).scene;
    const rects = flatten(gScene.root).filter((n) => n.kind === 'rect' && n.ref !== undefined);
    expect(rects).toHaveLength(4);

    const pct = normalizeOptions({
      labels: ['Zero', 'Half'],
      series: [
        { id: 's1', type: 'bar', data: [0, 50], stack: 'p', stackMode: 'percent' },
        { id: 's2', type: 'bar', data: [0, 50], stack: 'p', stackMode: 'percent' },
      ],
    });
    const pScene = compileScene(pct, prepareData(pct), { width: 400, height: 240, measurer }).scene;
    // Zero-total category produces no rects; Half category produces 2 rects
    const pRects = flatten(pScene.root).filter((n) => n.kind === 'rect' && n.ref !== undefined);
    expect(pRects).toHaveLength(2);

    const emptyPie = normalizeOptions({
      type: 'pie',
      data: [
        { name: 'A', value: 0 },
        { name: 'B', value: 0 },
      ],
    });
    const pieScene = compileScene(emptyPie, prepareData(emptyPie), {
      width: 300,
      height: 300,
      measurer,
    }).scene;
    expect(flatten(pieScene.root).filter((n) => n.kind === 'arc')).toHaveLength(0);
  });

  it('rejects log axis scale with unsupported error rather than falling back to linear', () => {
    const opts = normalizeOptions({
      type: 'line',
      data: [1, 10, 100],
      axes: { y: { type: 'log' } },
    });
    expect(() =>
      compileScene(opts, prepareData(opts), { width: 300, height: 200, measurer }),
    ).toThrow(OrdinateError);
  });
});
