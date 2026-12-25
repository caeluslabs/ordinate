import { describe, expect, it } from 'vitest';
import type { ChartOptions, MapData, ThemeRegistration } from '../api/ordinate-api.js';
import { map } from './geo.js';
import { bar } from './series.js';
import {
  OrdinateError,
  compileScene,
  createApproximateMeasurer,
  renderToSVG,
  token,
} from './server.js';

const ALL_TYPES: ReadonlyArray<{ type: string; options: ChartOptions }> = [
  { type: 'bar', options: { type: 'bar', labels: ['A', 'B'], data: [10, 20] } },
  {
    type: 'boxplot',
    options: {
      type: 'boxplot',
      labels: ['A', 'B'],
      data: [
        [1, 2, 3, 4, 5],
        [2, 4, 6, 8, 10],
      ],
    },
  },
  {
    type: 'candlestick',
    options: {
      type: 'candlestick',
      data: [
        ['Mon', 10, 15, 8, 13],
        ['Tue', 13, 18, 11, 12],
      ],
    },
  },
  { type: 'gauge', options: { type: 'gauge', data: [65] } },
  {
    type: 'heatmap',
    options: {
      labels: ['C1', 'C2'],
      series: [
        { type: 'heatmap', name: 'R1', data: [0, 5] },
        { type: 'heatmap', name: 'R2', data: [2, null] },
      ],
    },
  },
  { type: 'histogram', options: { type: 'histogram', data: [1, 2, 3, 4, 5, 6], bins: 3 } },
  { type: 'line', options: { type: 'line', labels: ['A', 'B'], data: [5, 15] } },
  {
    type: 'pie',
    options: {
      type: 'pie',
      data: [
        { name: 'A', value: 40 },
        { name: 'B', value: 60 },
      ],
    },
  },
  {
    type: 'radar',
    options: { type: 'radar', labels: ['A', 'B', 'C', 'D'], data: [4, 7, 5, 8] },
  },
  {
    type: 'rangeArea',
    options: {
      type: 'rangeArea',
      data: [
        ['A', 2, 8],
        ['B', 4, 12],
      ],
    },
  },
  {
    type: 'rangeBar',
    options: {
      type: 'rangeBar',
      data: [
        ['A', 2, 8],
        ['B', 4, 12],
      ],
    },
  },
  {
    type: 'scatter',
    options: {
      type: 'scatter',
      data: [
        [1, 10],
        [2, 20],
      ],
    },
  },
  {
    type: 'waterfall',
    options: {
      type: 'waterfall',
      data: [
        { name: 'Start', value: 100 },
        { name: 'Delta', value: -20 },
        { name: 'End', total: true },
      ],
    },
  },
];

describe('@caelushq/ordinate/server', () => {
  it.each(ALL_TYPES)('renders $type to deterministic vector SVG in Node', ({ options }) => {
    const first = renderToSVG(options as never, { width: 480, height: 300 });
    const second = renderToSVG(options as never, { width: 480, height: 300 });
    expect(first).toBe(second);
    expect(first).toContain('<svg');
    expect(first).toContain('viewBox="0 0 480 300"');
    expect(first).toContain('</svg>');
  });

  it('supports background colors, tokens, custom measurer, fullResolution, named themes, and minimal mode', () => {
    const brand: ThemeRegistration = {
      kind: 'theme',
      id: 'ssr-brand',
      definition: { tokens: { 'accent-1': '#123456', background: '#fafafa' } },
    };
    const scene = compileScene(
      { type: 'bar', labels: ['A', 'B'], data: [10, 20], theme: 'ssr-brand' },
      {
        width: 500,
        height: 250,
        background: token('accent-1'),
        measurer: createApproximateMeasurer(0.6, 1.3),
        use: brand,
      },
    );
    expect(scene.width).toBe(500);
    expect(scene.height).toBe(250);
    expect(scene.background).toBe('#123456');
    expect(scene.root).toBeDefined();
    expect(scene.toSvg()).toContain('#123456');
    expect(scene.toSvg({ background: '#000000' })).toContain('#000000');

    // Minimal mode loads only explicitly registered series
    const minSvg = renderToSVG(
      { type: 'bar', labels: ['A'], data: [10] },
      { minimal: true, use: [bar] },
    );
    expect(minSvg).toContain('<svg');
    expect(() =>
      renderToSVG({ type: 'line', labels: ['A'], data: [10] }, { minimal: true, use: [bar] }),
    ).toThrow(OrdinateError);

    // fullResolution compiles dense lines without decimation
    const dense = Array.from({ length: 2000 }, (_, i) => [i, Math.sin(i * 0.1) * 50] as const);
    const fullSvg = renderToSVG(
      { type: 'line', data: dense },
      { width: 400, height: 200, fullResolution: true },
    );
    expect(fullSvg).toContain('<svg');
  });

  it('throws OrdinateError for invalid server options, tokens, and chart config', () => {
    const barOpts = { type: 'bar', labels: ['A'], data: [10] } as const;
    expect(() => renderToSVG(barOpts, { width: 0 })).toThrow(OrdinateError);
    expect(() => renderToSVG(barOpts, { height: Number.NaN })).toThrow(OrdinateError);
    expect(() => renderToSVG(barOpts, { background: '$missing' })).toThrow(OrdinateError);
    // Shorthand record inference works without explicit generic parameter
    const rows = [
      { month: 'Jan', rev: 100 },
      { month: 'Feb', rev: 200 },
    ];
    expect(renderToSVG({ type: 'bar', data: rows, encode: { x: 'month', y: 'rev' } })).toContain(
      '<svg',
    );
    expect(() =>
      renderToSVG({ type: 'gauge', data: [50], style: { trackColor: '$missing' } }),
    ).toThrow(OrdinateError);
  });

  it('infers shorthand MapData cleanly when geo map registration is passed via use', () => {
    const data: MapData = {
      geo: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            id: 'A',
            properties: { name: 'Alpha' },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [0, 0],
                  [10, 0],
                  [10, 10],
                  [0, 10],
                  [0, 0],
                ],
              ],
            },
          },
        ],
      },
      values: [{ id: 'A', value: 42 }],
    };
    const svg = renderToSVG({ type: 'map', data }, { width: 400, height: 240, use: map });
    expect(svg).toBe(renderToSVG({ type: 'map', data }, { width: 400, height: 240, use: map }));
    expect(svg).toContain('<path ');
  });
});

it.each([
  [{ minimal: 'false' }, 'server.minimal'],
  [{ widht: 400 }, 'server.widht'],
  [{ width: null }, 'server.width'],
  [{ measurer: {} }, 'server.measurer.measure'],
  [{ measurer: { measure: () => ({}), measureMax: true } }, 'server.measurer.measureMax'],
  [{ use: [null] }, 'server.use[0]'],
] as const)('rejects invalid server configuration at %s', (config, path) => {
  expect(() => renderToSVG({ type: 'bar', data: [1] }, config as never)).toThrowError(
    expect.objectContaining({ code: 'invalid-option', path }),
  );
});
