import { prepareData } from '../../data/engine.js';
import type { HierarchyNode } from '../../api/ordinate-api.js';
import { expect, it } from 'vitest';
import { normalizeOptions } from '../../normalize/normalize.js';
import { renderToSVG } from '../../entries/server.js';
const tree = {
  name: 'root',
  children: [
    { name: 'left', value: 3 },
    { name: 'right', value: 1 },
  ],
};
const nodes = [{ id: 'a' }, { id: 'b' }],
  link = { source: 'a', target: 'b', value: 2 };
it.each([
  [{ type: 'treemap', data: { name: 'bad', value: -1 } }, 'data.value'],
  [{ type: 'sunburst', data: { ...tree, value: 4 } }, 'data.value'],
  [
    { type: 'sankey', data: { nodes, links: [link, { ...link, target: 'a', source: 'b' }] } },
    'data.links',
  ],
  [{ type: 'sankey', data: { nodes, links: [{ ...link, target: 'x' }] } }, 'data.links[0].target'],
  [{ type: 'sankey', data: { nodes: [...nodes, ...nodes], links: [link] } }, 'data.nodes[2].id'],
  [{ type: 'pie', data: [3], brush: 'xy' }, 'brush'],
  [{ type: 'gauge', data: [4], axisPointer: 'cross' }, 'axisPointer'],
  [{ type: 'gauge', data: [4], dataLabels: true }, 'dataLabels'],
] as const)('validates %j', (options, path) => {
  expect(() => normalizeOptions(options)).toThrow(expect.objectContaining({ path }));
});
it('rejects cyclic input at the child', () => {
  const children: unknown[] = [];
  children.push({ name: 'cycle', children });
  expect(() => normalizeOptions({ type: 'treemap', data: children[0] })).toThrow(
    expect.objectContaining({ path: 'data.children[0]' }),
  );
});
it('preserves weight ratios and produces finite flow and radial paths', () => {
  const opts = { width: 500, height: 300 };
  const rects = [
    ...renderToSVG({ type: 'treemap', data: tree }, opts).matchAll(
      /<rect x="[^"]+" y="[^"]+" width="([^"]+)"/g,
    ),
  ];
  expect(Number(rects[0]![1]) / Number(rects[1]![1])).toBeCloseTo(3);
  const radial = renderToSVG({ type: 'sunburst', data: tree }, opts);
  expect(radial.match(/<path /g)).toHaveLength(2);
  const flow = renderToSVG({ type: 'sankey', data: { nodes, links: [link] } }, opts);
  expect(flow).toContain('<path');
  expect(flow + radial).not.toMatch(/NaN|Infinity/);
});

it('keeps deep trees off the call stack and preserves shared leaf occurrences', () => {
  let data: HierarchyNode = tree;
  for (let i = 0; i < 10000; i++) data = { name: 'parent', children: [data] };
  const opts = { width: 500, height: 300 };
  const svg = renderToSVG({ type: 'treemap', data }, opts);
  expect(svg).toContain('>left<');
  expect(svg).toContain('>right<');
  const shared = { name: 'leaf', value: 1 };
  const repeated = renderToSVG(
    { type: 'treemap', data: { name: 'root', children: [shared, shared] } },
    opts,
  );
  expect(repeated.match(/>leaf</g)).toHaveLength(2);
});

it.each([Number.MIN_VALUE, Number.MAX_VALUE])('lays out parallel flows with weight %s', (value) => {
  const data = {
    nodes: [...nodes, { id: 'c' }, { id: 'd' }],
    links: [
      { ...link, value },
      { source: 'c', target: 'd', value },
    ],
  };
  const svg = renderToSVG({ type: 'sankey', data }, { width: 500, height: 300 });
  expect(svg).not.toMatch(/Infinity|NaN/);
  expect(svg.match(/<path /g)).toHaveLength(2);
  const boxes = [...svg.matchAll(/<rect x="[^"]+" y="[^"]+" width="[^"]+" height="([^"]+)"/g)];
  expect(boxes).toHaveLength(4);
  expect(Number(boxes[0]![1])).toBeGreaterThan(100);
  expect(new Set(boxes.map((box) => box[1])).size).toBe(1);
});

it('uses Sankey IDs for stable event keys and preserves parallel edges', () => {
  const data = {
    nodes: [
      { id: 'b', name: 'Output' },
      { id: 'a', name: 'Input' },
    ],
    links: [link, link],
  };
  const options = normalizeOptions({ type: 'sankey', data });
  const table = prepareData(options).tables.get(options.series[0].id)!;
  expect(table.keys).toEqual(['b', 'a']);
  expect(table.rawData).toEqual(data.nodes);
  expect(table.col('value')(0)).toBe(4);
  const svg = renderToSVG({ type: 'sankey', data }, { width: 500, height: 300 });
  expect(svg.match(/<path /g)).toHaveLength(2);
  expect(svg).toContain('>Input<');
});

it('renders only positive hierarchy weights and rejects overflowing totals', () => {
  const data = {
    name: 'root',
    children: [
      { name: 'x', value: 0 },
      { name: 'y', value: 1 },
    ],
  };
  const svg = renderToSVG({ type: 'sunburst', data }, { width: 500, height: 300 });
  expect(svg.match(/<path /g)).toHaveLength(1);
  expect(svg).not.toContain('>x<');
  const large = { name: 'node', value: Number.MAX_VALUE };
  expect(() =>
    normalizeOptions({ type: 'treemap', data: { name: 'root', children: [large, large] } }),
  ).toThrow(expect.objectContaining({ path: 'data.children' }));
});

it.each([222, 224, 238, 400])('keeps compact sunburst labels distinct at height %i', (height) => {
  const data = {
    name: 'Root',
    children: [
      {
        name: 'Digital',
        children: [
          { name: 'Web', value: 42 },
          { name: 'Mobile', value: 24 },
          { name: 'Cloud', value: 18 },
        ],
      },
      {
        name: 'Retail',
        children: [
          { name: 'Stores', value: 35 },
          { name: 'Partners', value: 20 },
        ],
      },
      {
        name: 'Services',
        children: [
          { name: 'Support', value: 16 },
          { name: 'Training', value: 10 },
        ],
      },
    ],
  };
  const svg = renderToSVG({ type: 'sunburst', data }, { width: 360, height });
  for (const name of ['Services', 'Training', 'Support']) expect(svg).toContain('>' + name + '<');
  const labels = [
    ...svg.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="16"/g),
  ].map(([, x, y, w]) => ({ x: Number(x), y: Number(y), w: Number(w) }));
  expect(labels).toHaveLength(10);
  for (const [i, a] of labels.entries()) {
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.x + a.w).toBeLessThanOrEqual(360);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(a.y + 16).toBeLessThanOrEqual(height);
    for (const b of labels.slice(i + 1))
      expect(Math.abs(a.y - b.y) >= 16 || a.x + a.w <= b.x || b.x + b.w <= a.x).toBe(true);
  }
});

it('suppresses labels on crowded sunbursts without dropping the sectors', () => {
  const children = Array.from({ length: 500 }, (_, i) => ({ name: 'Part ' + i, value: 1 }));
  const svg = renderToSVG(
    { type: 'sunburst', data: { name: 'Root', children } },
    { width: 240, height: 240 },
  );
  expect(svg.match(/<path /g)).toHaveLength(500);
  expect(svg).not.toContain('>Part ');
});

it('validates drilldown option on series types and values', () => {
  expect(() =>
    normalizeOptions({ type: 'sankey', data: { nodes, links: [link] }, drilldown: true }),
  ).toThrow(expect.objectContaining({ path: 'drilldown' }));
  expect(() => normalizeOptions({ type: 'bar', data: [1, 2], drilldown: true })).toThrow(
    expect.objectContaining({ path: 'drilldown' }),
  );
  expect(() => normalizeOptions({ type: 'pie', data: [1, 2], drilldown: true })).toThrow(
    expect.objectContaining({ path: 'drilldown' }),
  );
  expect(() =>
    normalizeOptions({ type: 'treemap', data: tree, drilldown: 'yes' as unknown as boolean }),
  ).toThrow(expect.objectContaining({ path: 'drilldown' }));
  expect(
    normalizeOptions({ type: 'treemap', data: tree, drilldown: true }).series[0].drilldown,
  ).toBe(true);
  expect(
    normalizeOptions({ type: 'sunburst', data: tree, drilldown: false }).series[0].drilldown,
  ).toBe(false);
});

it('validates draggable option on series types and values', () => {
  expect(() => normalizeOptions({ type: 'treemap', data: tree, draggable: true })).toThrow(
    expect.objectContaining({ path: 'draggable' }),
  );
  expect(() => normalizeOptions({ type: 'sunburst', data: tree, draggable: true })).toThrow(
    expect.objectContaining({ path: 'draggable' }),
  );
  expect(() => normalizeOptions({ type: 'bar', data: [1, 2], draggable: true })).toThrow(
    expect.objectContaining({ path: 'draggable' }),
  );
  expect(() => normalizeOptions({ type: 'pie', data: [1, 2], draggable: true })).toThrow(
    expect.objectContaining({ path: 'draggable' }),
  );
  expect(() =>
    normalizeOptions({
      type: 'sankey',
      data: { nodes, links: [link] },
      draggable: 'yes' as unknown as boolean,
    }),
  ).toThrow(expect.objectContaining({ path: 'draggable' }));
  expect(
    normalizeOptions({ type: 'sankey', data: { nodes, links: [link] }, draggable: true }).series[0]
      .draggable,
  ).toBe(true);
});

it('renders horizontal and vertical tree diagrams and validates layout', () => {
  const h = renderToSVG(
    { type: 'tree', data: tree, layout: 'horizontal' },
    { width: 480, height: 300 },
  );
  const v = renderToSVG(
    { type: 'tree', data: tree, layout: 'vertical' },
    { width: 480, height: 300 },
  );
  expect(h).toContain('<circle ');
  expect(h).toContain(' C '); // cubic Bezier edges
  expect(h).not.toBe(v);
  expect(() => normalizeOptions({ type: 'tree', data: tree, layout: 'radial' as never })).toThrow(
    /layout/,
  );
});

it('renders circle packing and horizontal/vertical icicle charts', () => {
  const packSvg = renderToSVG({ type: 'pack', data: tree }, { width: 420, height: 320 });
  expect(packSvg).toContain('<circle ');
  expect(() => normalizeOptions({ type: 'pack', data: tree, drilldown: true as never })).toThrow(
    /drilldown/,
  );

  const icH = renderToSVG(
    { type: 'icicle', data: tree, layout: 'horizontal' },
    { width: 420, height: 280 },
  );
  const icV = renderToSVG(
    { type: 'icicle', data: tree, layout: 'vertical' },
    { width: 420, height: 280 },
  );
  expect(icH).toContain('<rect ');
  expect(icH).not.toBe(icV);
  expect(() => normalizeOptions({ type: 'icicle', data: tree, layout: 'radial' as never })).toThrow(
    /layout/,
  );
});

it('packs 80 wide sibling nodes with finite coordinates and zero pairwise overlap', () => {
  const wide: HierarchyNode = {
    name: 'root',
    children: Array.from({ length: 80 }, (_, i) => ({ name: `c${i}`, value: 10 + (i % 20) * 5 })),
  };
  const svg = renderToSVG({ type: 'pack', data: wide }, { width: 600, height: 600 });
  expect(svg).not.toMatch(/NaN|Infinity/);
  const circles = [...svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="([^"]+)"/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
    r: Number(m[3]),
  }));
  expect(circles).toHaveLength(81);
  const leaves = circles.slice(1);
  for (let i = 0; i < leaves.length; i++) {
    const a = leaves[i]!;
    for (let j = i + 1; j < leaves.length; j++) {
      const b = leaves[j]!;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      expect(dist).toBeGreaterThanOrEqual(a.r + b.r - 0.1);
    }
  }
});
