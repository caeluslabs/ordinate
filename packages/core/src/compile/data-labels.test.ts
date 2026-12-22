import { expect, it, vi } from 'vitest';
import { prepareData } from '../data/engine.js';
import { pieLegendId } from '../layout/legend.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { hitTest } from '../scene/hit-test.js';
import type { GroupNode, TextNode, RectNode } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { compileScene } from './compile-scene.js';
import { dataLabels } from './data-labels.js';

function compile(input: unknown, hidden = new Set<string>()) {
  const options = normalizeOptions(input),
    data = prepareData(options, hidden);
  const built = compileScene(options, data, {
    width: 500,
    height: 360,
    measurer: createApproximateMeasurer(),
    hidden,
  });
  const group = built.scene.root.children.find(
    (node): node is GroupNode => node.kind === 'group' && node.id === 'data-labels',
  );
  return {
    ...built,
    labels: group?.children.filter((node): node is TextNode => node.kind === 'text') ?? [],
    boxes: group?.children.filter((node): node is RectNode => node.kind === 'rect') ?? [],
  };
}

it.each(['horizontal', 'vertical'])(
  'labels signed stack segments on %s bars and leaves hit targets intact',
  (orientation) => {
    const { scene, labels } = compile({
      labels: ['a', 'b'],
      series: [
        { type: 'bar', id: 'a', stack: 's', orientation, data: [2, -2], dataLabels: true },
        { type: 'bar', id: 'b', stack: 's', orientation, data: [3, -3], dataLabels: true },
      ],
    });
    expect(labels.map((l) => l.text)).toEqual(['2', '-2', '3', '-3']);
    expect(labels.map((l) => hitTest(scene, l.x, l.y)?.ref.seriesId)).toEqual(['a', 'a', 'b', 'b']);
  },
);
it('labels visible slices only', () => {
  const { labels } = compile(
    { type: 'pie', id: 'p', dataLabels: true, data: [1, 2, 0, 5] },
    new Set([pieLegendId('p', 1)]),
  );
  expect(labels.map((l) => l.text)).toEqual(['1', '5']);
});
it('skips nulls, clipped anchors and opted-out series', () => {
  const { labels } = compile({
    axes: { y: { min: 0, max: 5 } },
    series: [
      {
        type: 'line',
        dataLabels: true,
        data: [
          [1, 1],
          [2, null],
          [3, 3],
          [4, 8],
        ],
      },
      {
        type: 'scatter',
        data: [
          [1, 4],
          [2, 5],
        ],
      },
    ],
  });
  expect(labels.map((l) => l.text)).toEqual(['1', '3']);
});
it('bounds point labels by the plot and avoids overlap', () => {
  const {
    boxes,
    layout: { plot },
  } = compile({
    type: 'scatter',
    dataLabels: true,
    data: [
      [1, 1],
      [1, 1],
      [2, 3],
      [3, 1],
    ],
  });
  expect(boxes).toHaveLength(3);
  for (const box of boxes) {
    expect(box.x).toBeGreaterThanOrEqual(plot.x - 1e-6);
    expect(box.y).toBeGreaterThanOrEqual(plot.y - 1e-6);
    expect(box.x + box.width).toBeLessThanOrEqual(plot.x + plot.width + 1e-6);
    expect(box.y + box.height).toBeLessThanOrEqual(plot.y + plot.height + 1e-6);
  }
});
it('avoids repeated measurement for dense overlapping points', () => {
  const measure = vi.fn(() => ({ width: 10, height: 12 }));
  const count = 10000;
  const result = dataLabels(
    normalizeOptions({ type: 'line', id: 's', data: [1], dataLabels: true }),
    {
      count,
      allCircle: true,
      xs: new Float64Array(count).fill(30),
      ys: new Float64Array(count).fill(30),
      values: new Float64Array(count).fill(42),
      seriesIds: ['s'],
      dataIndices: new Int32Array(count),
      seriesColors: ['blue'],
    },
    { x: 0, y: 0, width: 80, height: 60 },
    { measure },
    'black',
    'white',
  );
  expect(measure).toHaveBeenCalledTimes(1);
  expect(result.children).toHaveLength(2);
});
