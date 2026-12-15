import { createPointHitIndex } from '../chart/scene-indexes.js';
import { describe, expect, it } from 'vitest';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { containsPoint } from '../scene/bounds.js';
import { hitTest } from '../scene/hit-test.js';
import { linkHitTestScene } from '../scene/link-hit-test.js';
import { findNearestPointHit } from '../scene/point-hit.js';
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

  it('clips stacked area geometry whose lower edge falls below a bounded axis', () => {
    const { scene, layout, anchors } = compile({
      axes: { y: { min: 50, max: 100 } },
      series: [
        {
          id: 'lower',
          type: 'line',
          stack: 'total',
          data: [
            [0, 20],
            [1, 20],
          ],
        },
        {
          id: 'upper',
          type: 'line',
          stack: 'total',
          area: true,
          data: [
            [0, 40],
            [1, 40],
          ],
        },
      ],
    });
    const upper = scene.root.children.find(
      (node) => node.kind === 'group' && node.id === 'series-upper',
    );

    expect(upper?.kind).toBe('group');
    if (upper?.kind !== 'group') return;
    const upperAnchors = anchors.filter((anchor) => anchor.seriesId === 'upper');
    expect(upperAnchors).toHaveLength(2);
    expect(upperAnchors.every((anchor) => containsPoint(layout.plot, anchor.x, anchor.y))).toBe(
      true,
    );
    const area = upper.children.find((node) => node.kind === 'path' && node.id === 'area-0');
    expect(area?.kind).toBe('path');
    if (area?.kind !== 'path') return;
    const areaValues = area.d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    expect(Math.max(...areaValues.filter((_, index) => index % 2 === 1))).toBeGreaterThan(
      layout.plot.y + layout.plot.height,
    );
    expect(upper.clip).toEqual(layout.plot);
  });

  it('clips numeric bezier paths that can overshoot bounded anchors', () => {
    const { scene, layout, anchors } = compile({
      type: 'line',
      data: [
        [0, 0],
        [1, 10],
        [2, 8],
      ],
      smooth: 0.8,
      axes: { y: { min: 0, max: 10 } },
    });
    const series = scene.root.children.find(
      (node) => node.kind === 'group' && node.id === 'series-__series_0',
    );

    expect(series?.kind).toBe('group');
    if (series?.kind !== 'group') return;
    expect(anchors.every((anchor) => containsPoint(layout.plot, anchor.x, anchor.y))).toBe(true);
    const line = series.children.find((node) => node.kind === 'path' && node.id === 'line-0');
    expect(line?.kind).toBe('path');
    if (line?.kind !== 'path') return;
    const values = line.d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    expect(Math.min(...values.filter((_, index) => index % 2 === 1))).toBeLessThan(layout.plot.y);
    expect(series.clip).toEqual(layout.plot);
  });
});
