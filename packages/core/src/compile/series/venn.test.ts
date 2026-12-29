import { describe, expect, it } from 'vitest';
import { prepareData } from '../../data/engine.js';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import { hitTest } from '../../scene/hit-test.js';
import type { GroupNode } from '../../scene/types.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import { compileScene } from '../compile-scene.js';

describe('venn series', () => {
  const data = [
    { sets: ['Design'], value: 40 },
    { sets: ['Eng'], value: 55 },
    { sets: ['Product'], value: 30 },
    { sets: ['Design', 'Eng'], value: 14 },
    { sets: ['Eng', 'Product'], value: 12 },
    { sets: ['Design', 'Product'], value: 8 },
    { sets: ['Design', 'Eng', 'Product'], value: 5 },
  ];

  it('renders proportional overlapping circles and labels', () => {
    const svg = renderToSVG({ type: 'venn', data }, { width: 480, height: 320 });
    expect(svg).toContain('Design');
    expect(svg).toContain('Eng');
    expect(svg).toContain('Product');
    const circles = svg.match(/<circle [^>]*>/g)!;
    expect(circles.filter((tag) => !tag.includes('fill="transparent"'))).toHaveLength(6);
    expect(circles.filter((tag) => tag.includes('fill="transparent"'))).toHaveLength(4);
  });

  it.each(['light', 'dark'])('keeps counts and hit targets in the correct %s regions', (theme) => {
    const options = normalizeOptions({ type: 'venn', id: 'v', theme, data });
    const { scene, anchors } = compileScene(options, prepareData(options), {
      width: 480,
      height: 320,
      measurer: createApproximateMeasurer(),
    });
    const { children } = scene.root.children.find(
      (node): node is GroupNode => node.kind === 'group' && node.id === 'series-v',
    )!;
    const circles = children.filter((node) => node.kind === 'circle').slice(0, 3);
    expect(anchors).toHaveLength(data.length);
    for (const { x, y, dataIndex } of anchors) {
      const row = data[dataIndex]!;
      const members = circles.flatMap((c, i) =>
        Math.hypot(x - c.cx, y - c.cy) < c.r ? data[i]!.sets : [],
      );
      expect(members).toEqual(row.sets);
      expect(hitTest(scene, x, y)?.ref?.dataIndex).toBe(dataIndex);
      const index = children.findIndex((n) => n.kind === 'text' && n.text === String(row.value));
      expect(children[index]).toMatchObject({ x, y });
      expect(children[index - 1]).toMatchObject({
        kind: 'rect',
        style: { fill: theme === 'light' ? '#ffffff' : '#1e293b', opacity: 1 },
      });
    }
  });

  it('keeps a finite anchor and custom count for an empty overlap', () => {
    const options = normalizeOptions({
      type: 'venn',
      data: [
        { sets: ['A'], value: 10 },
        { sets: ['B'], value: 10 },
        { sets: ['B', 'A'], value: 0, label: 'None' },
      ],
    });
    const { scene, anchors } = compileScene(options, prepareData(options), {
      width: 320,
      height: 220,
      measurer: createApproximateMeasurer(),
    });
    const { x, y } = anchors[2]!;
    expect(x).toBeCloseTo((anchors[0]!.x + anchors[1]!.x) / 2);
    expect(hitTest(scene, x, y)?.ref?.dataIndex).toBe(2);
    const group = scene.root.children.find(
      (node): node is GroupNode => node.kind === 'group' && node.id?.startsWith('series-') === true,
    )!;
    expect(group.children).toContainEqual(
      expect.objectContaining({ kind: 'text', text: 'None', x, y }),
    );
  });

  it('rejects > 3 base sets, duplicate tuples, and axes', () => {
    expect(() =>
      normalizeOptions({
        type: 'venn',
        data: [
          { sets: ['A'], value: 10 },
          { sets: ['B'], value: 10 },
          { sets: ['C'], value: 10 },
          { sets: ['D'], value: 10 },
        ],
      }),
    ).toThrow(/at most 3/);
    expect(() =>
      normalizeOptions({
        type: 'venn',
        data: [
          { sets: ['A', 'B'], value: 5 },
          { sets: ['B', 'A'], value: 6 },
        ],
      }),
    ).toThrow(/Duplicate/);
    expect(() => normalizeOptions({ type: 'venn', data, axes: {} })).toThrow(/axes/);
  });
});
