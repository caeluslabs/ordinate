import { describe, expect, it } from 'vitest';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { hitTest, linkHitTestScene } from '../scene/hit-test.js';
import { createPointHitIndex, findNearestPointHit } from '../scene/point-hit.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { compileScene } from './compile-scene.js';

function compile(raw: unknown) {
  const options = normalizeOptions(raw);
  return compileScene(options, prepareData(options), {
    width: 480,
    height: 280,
    measurer: createApproximateMeasurer(),
  });
}

describe('explicit axis bounds', () => {
  it.each([2, 80])('clips bar hits to the plot with %i marks', (count) => {
    const { scene, layout, anchors } = compile({
      type: 'bar',
      id: 'sales',
      title: 'Revenue',
      data: Array.from({ length: count }, () => 20),
      axes: { y: { min: 0, max: 10 } },
    });
    const x = anchors[0]!.x;
    const y = layout.plot.y;
    expect(hitTest(scene, x, y + 2)?.ref).toMatchObject({ seriesId: 'sales', dataIndex: 0 });
    expect(hitTest(scene, x, y - 2)).toBeNull();
    const linked = { ...scene, root: { ...scene.root } };
    linkHitTestScene(linked, scene);
    expect(hitTest(linked, x, y - 2)).toBeNull();
  });

  it('keeps full data while limiting markerless point hits at a bounded axis', () => {
    const { scene, layout, anchors } = compile({
      type: 'line',
      data: Array.from({ length: 500 }, (_, x) => [x, x === 250 ? 10.1 : 10]),
      axes: { y: { min: 0, max: 10 } },
    });
    expect(anchors).toHaveLength(500);
    const index = createPointHitIndex(anchors, scene);
    const { x, y } = anchors[250]!;
    expect(y).toBeLessThan(layout.plot.y);
    expect(findNearestPointHit(index, x, y)).toBeNull();
    expect(findNearestPointHit(index, x, layout.plot.y)?.ref.dataIndex).not.toBe(250);
    expect(findNearestPointHit(index, anchors[400]!.x, layout.plot.y)?.ref.dataIndex).toBe(400);
  });

  it('keeps bounded endpoint markers unclipped when their anchors stay within min and max', () => {
    const { scene, anchors } = compile({
      type: 'line',
      labels: ['start', 'end'],
      data: [0, 10],
      axes: { y: { min: 0, max: 10 } },
    });
    const series = scene.root.children.find(
      (node) => node.kind === 'group' && node.id === 'series-__series_0',
    );

    expect(series?.kind).toBe('group');
    if (series?.kind !== 'group') return;
    expect(series.clip).toBeUndefined();
    for (const anchor of anchors) {
      expect(hitTest(scene, anchor.x, anchor.y)?.ref.dataIndex).toBe(anchor.dataIndex);
    }
  });

  it('omits clips from explicit bounds when bar rectangles remain inside the plot', () => {
    const { scene } = compile({
      type: 'bar',
      labels: ['Jan', 'Feb', 'Mar'],
      data: [25, 55, 80],
      axes: { y: { min: 10, max: 90 } },
    });
    const series = scene.root.children.find(
      (node) => node.kind === 'group' && node.id === 'series-__series_0',
    );

    expect(series?.kind).toBe('group');
    if (series?.kind !== 'group') return;
    expect(series.clip).toBeUndefined();
  });
});
