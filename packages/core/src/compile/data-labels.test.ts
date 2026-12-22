import { expect, it, vi } from 'vitest';
import { prepareData } from '../data/engine.js';
import { pieLegendId } from '../layout/legend.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { hitTest } from '../scene/hit-test.js';
import { toSvg } from '../scene/to-svg.js';
import type { ArcNode, GroupNode, RectNode, TextNode } from '../scene/types.js';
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

it('places vertical bar labels at top, inside and outside (including negative bars)', () => {
  const mk = (position: 'top' | 'inside' | 'outside') =>
    compile({
      labels: ['pos', 'neg'],
      axes: { y: { min: -20, max: 20 } },
      series: [{ type: 'bar', id: 'b', data: [10, -10], dataLabels: { position } }],
    });
  const top = mk('top');
  const inside = mk('inside');
  const outside = mk('outside');
  const bars = (
    top.scene.root.children.find((n): n is GroupNode => n.kind === 'group' && n.id === 'series-b')!
      .children as RectNode[]
  ).filter((n) => n.kind === 'rect');
  const [posBar, negBar] = bars as [RectNode, RectNode];

  // 'inside' centers on each bar
  expect(inside.labels[0]!.y).toBeCloseTo(posBar.y + posBar.height / 2, 1);
  expect(inside.labels[1]!.y).toBeCloseTo(negBar.y + negBar.height / 2, 1);
  // 'top' puts both above their bar's top edge
  expect(top.labels[0]!.y).toBeLessThan(posBar.y);
  expect(top.labels[1]!.y).toBeLessThan(negBar.y);
  // 'outside' puts positive above top edge and negative below bottom edge
  expect(outside.labels[0]!.y).toBeLessThan(posBar.y);
  expect(outside.labels[1]!.y).toBeGreaterThan(negBar.y + negBar.height);
});

it('places horizontal bar labels outside both positive and negative ends', () => {
  const { scene, labels } = compile({
    labels: ['pos', 'neg'],
    axes: { x: { min: -20, max: 20 } },
    series: [
      {
        type: 'bar',
        id: 'h',
        orientation: 'horizontal',
        data: [10, -10],
        dataLabels: { position: 'outside' },
      },
    ],
  });
  const bars = (
    scene.root.children.find((n): n is GroupNode => n.kind === 'group' && n.id === 'series-h')!
      .children as RectNode[]
  ).filter((n) => n.kind === 'rect');
  const [posBar, negBar] = bars as [RectNode, RectNode];
  expect(labels[0]!.x).toBeGreaterThan(posBar.x + posBar.width);
  expect(labels[1]!.x).toBeLessThan(negBar.x);
});

it('places pie labels outside the outer radius along slice bisectors', () => {
  const { scene, labels } = compile({
    type: 'pie',
    id: 'p',
    data: [1, 1],
    dataLabels: { position: 'outside', show: 'percent' },
  });
  const arcs = (
    scene.root.children.find((n): n is GroupNode => n.kind === 'group' && n.id === 'series-p')!
      .children as ArcNode[]
  ).filter((n) => n.kind === 'arc');
  const arc = arcs[0]!;
  expect(labels.map((l) => l.text)).toEqual(['50%', '50%']);
  const dist0 = Math.hypot(labels[0]!.x - arc.cx, labels[0]!.y - arc.cy);
  expect(dist0).toBeGreaterThan(arc.outerRadius);
});

it('computes percentages for pie, stacked bars (including unlabelled siblings), unstacked and zero series', () => {
  const pie = compile(
    {
      type: 'pie',
      id: 'p',
      locale: 'en-US',
      data: [1, 2, 3],
      dataLabels: { show: 'both' },
    },
    new Set([pieLegendId('p', 1)]),
  );
  expect(pie.labels.map((l) => l.text)).toEqual(['1 (25%)', '3 (75%)']);

  const stacked = compile({
    locale: 'en-US',
    labels: ['Q1', 'Q2'],
    series: [
      { type: 'bar', id: 'a', stack: 's', data: [1, 3], dataLabels: { show: 'percent' } },
      { type: 'bar', id: 'b', stack: 's', data: [3, 1] },
    ],
  });
  expect(stacked.labels.map((l) => l.text)).toEqual(['25%', '75%']);

  const zeros = compile({
    type: 'bar',
    locale: 'en-US',
    data: [0, 0],
    dataLabels: { show: 'percent' },
  });
  expect(zeros.labels.map((l) => l.text)).toEqual(['0%', '0%']);
});

it('applies custom format, theme tokens, typography and transparent backgrounds across Canvas and SVG', () => {
  const { scene, labels, boxes } = compile({
    type: 'bar',
    locale: 'en-US',
    data: [1200, 3400],
    dataLabels: {
      position: 'outside',
      format: { style: 'currency', currency: 'USD', maximumFractionDigits: 0 },
      style: {
        color: '$accent-1',
        background: 'transparent',
        fontSize: 14,
        fontFamily: 'Georgia, serif',
        fontWeight: 700,
      },
    },
  });
  expect(labels.map((l) => l.text)).toEqual(['$1,200', '$3,400']);
  expect(boxes).toHaveLength(0);
  expect(labels[0]!.fontSize).toBe(14);
  expect(labels[0]!.fontFamily).toBe('Georgia, serif');
  expect(labels[0]!.fontWeight).toBe(700);
  expect(labels[0]!.style?.fill).toMatch(/^#/);
  const svg = toSvg(scene);
  expect(svg).toContain('font-size="14"');
  expect(svg).toContain('font-weight="700"');
  expect(svg).toContain('$1,200');
});

it('supports callback formatters with value and percent show modes', () => {
  const { labels } = compile({
    type: 'line',
    data: [25, 75],
    dataLabels: {
      show: 'percent',
      format: (v: unknown) => `${Math.round(Number(v) * 100)} pts`,
    },
  });
  expect(labels.map((l) => l.text)).toEqual(['25 pts', '75 pts']);
});
