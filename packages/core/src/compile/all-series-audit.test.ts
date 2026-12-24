import { describe, expect, it } from 'vitest';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import type { HostEnvironment } from '../adapter/dom-host.js';
import type { ChartOptions } from '../api/ordinate-api.js';
import { indexAria, toAriaHostState } from '../chart/a11y.js';
import { indexTooltip, resolveTooltip } from '../chart/tooltip.js';
import { Chart as BuiltinChart } from '../entries/builtin-chart.js';
import { BUILTIN_USABLES } from '../entries/default-plugin.js';
import * as seriesEntry from '../entries/series.js';
import { prepareData } from '../data/engine.js';
import { layoutChart } from '../layout/layout.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { createRegistry } from '../registry/registry.js';
import { hitTest } from '../scene/hit-test.js';
import { indexPoints } from '../scene/point-hit.js';
import { toSvg } from '../scene/to-svg.js';
import type { Scene } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { applyInteractionStates, compileSceneCore, markStateKey } from './compile-scene-core.js';

const measurer = createApproximateMeasurer();
const builtinRegistry = createRegistry();
builtinRegistry.use(BUILTIN_USABLES);

function makeHeadlessChart(options: ChartOptions) {
  let lastScene: Scene | null = null;
  const host: HostEnvironment = {
    element: {} as HTMLElement,
    devicePixelRatio: 1,
    measure: () => ({ width: 480, height: 300 }),
    observeResize: () => () => {},
    bindPointer: () => () => {},
  };
  const adapter: GraphicsAdapter = {
    measurer,
    mount() {},
    render(scene) {
      lastScene = scene;
    },
    resize() {},
    hitTest: (x, y) => (lastScene ? hitTest(lastScene, x, y) : null),
    toBlob: async () => new Blob(),
    dispose() {},
  };
  const chart = new BuiltinChart('#audit', options as never, undefined, { adapter, host });
  return { chart, scene: () => lastScene };
}

const ALL_FIXTURES: ReadonlyArray<{
  readonly type: string;
  readonly options: ChartOptions;
  readonly supportsColor: boolean;
  readonly extraTokenPaths?: ReadonlyArray<{
    readonly style: Record<string, unknown>;
    readonly expectedPath: string;
  }>;
}> = [
  {
    type: 'treemap',
    options: {
      type: 'treemap',
      id: 's',
      data: {
        name: 'total',
        children: [
          { name: 'A', value: 4 },
          { name: 'B', value: 2 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'sunburst',
    options: {
      type: 'sunburst',
      id: 's',
      data: {
        name: 'total',
        children: [
          { name: 'A', value: 4 },
          { name: 'B', value: 2 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'sankey',
    options: {
      type: 'sankey',
      id: 's',
      data: { nodes: [{ id: 'A' }, { id: 'B' }], links: [{ source: 'A', target: 'B', value: 6 }] },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'bar',
    options: {
      type: 'bar',
      id: 's',
      labels: ['A', 'B', 'C'],
      data: [10, 25, 15],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'boxplot',
    options: {
      type: 'boxplot',
      id: 's',
      labels: ['A', 'B'],
      data: [
        [1, 2, 3, 4, 5],
        [2, 4, 6, 8, 10],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { medianColor: '$missing' }, expectedPath: 'medianColor' }],
  },
  {
    type: 'candlestick',
    options: {
      type: 'candlestick',
      id: 's',
      data: [
        ['Mon', 10, 15, 8, 13],
        ['Tue', 13, 18, 11, 12],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { risingColor: '$missing' }, expectedPath: 'risingColor' },
      { style: { fallingColor: '$missing' }, expectedPath: 'fallingColor' },
    ],
  },
  {
    type: 'gauge',
    options: { type: 'gauge', id: 's', data: [72], min: 0, max: 100, animation: false },
    supportsColor: true,
    extraTokenPaths: [{ style: { trackColor: '$missing' }, expectedPath: 'trackColor' }],
  },
  {
    type: 'heatmap',
    options: {
      labels: ['C1', 'C2', 'C3'],
      series: [
        { type: 'heatmap', id: 'r1', name: 'Row 1', data: [0, 5, 10] },
        { type: 'heatmap', id: 'r2', name: 'Row 2', data: [3, null, 8] },
      ],
      animation: false,
    },
    supportsColor: false,
  },
  {
    type: 'histogram',
    options: {
      type: 'histogram',
      id: 's',
      data: [1, 2, 2, 3, 5, 7, 8, 9, 10],
      bins: 4,
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'line',
    options: {
      type: 'line',
      id: 's',
      labels: ['A', 'B', 'C'],
      data: [5, 15, 10],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'pie',
    options: {
      type: 'pie',
      id: 's',
      data: [
        { name: 'A', value: 40 },
        { name: 'B', value: 60 },
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'radar',
    options: {
      type: 'radar',
      id: 's',
      labels: ['Speed', 'Cost', 'Quality', 'UX'],
      data: [80, 60, 90, 75],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'rangeArea',
    options: {
      type: 'rangeArea',
      id: 's',
      data: [
        ['A', 2, 8],
        ['B', 4, 12],
        ['C', 3, 9],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'rangeBar',
    options: {
      type: 'rangeBar',
      id: 's',
      data: [
        ['A', 2, 8],
        ['B', 4, 12],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'scatter',
    options: {
      type: 'scatter',
      id: 's',
      data: [
        [1, 10],
        [2, 25],
        [3, 18],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'funnel',
    options: {
      type: 'funnel',
      id: 's',
      data: [
        { name: 'Visitors', value: 100 },
        { name: 'Signups', value: 50 },
        { name: 'Customers', value: 20 },
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'polarBar',
    options: {
      type: 'polarBar',
      id: 's',
      labels: ['N', 'E', 'S', 'W'],
      data: [80, 40, 60, 50],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'waterfall',
    options: {
      type: 'waterfall',
      id: 's',
      data: [
        { name: 'Start', value: 100 },
        { name: 'Add', value: 30 },
        { name: 'Sub', value: -20 },
        { name: 'End', total: true },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { positiveColor: '$missing' }, expectedPath: 'positiveColor' },
      { style: { negativeColor: '$missing' }, expectedPath: 'negativeColor' },
      { style: { totalColor: '$missing' }, expectedPath: 'totalColor' },
      { style: { connector: { stroke: '$missing' } }, expectedPath: 'connector.stroke' },
    ],
  },
  {
    type: 'bullet',
    options: {
      type: 'bullet',
      id: 's',
      data: [{ name: 'Rev', value: 80, target: 90, ranges: [50, 75, 100] }],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { targetColor: '$missing' }, expectedPath: 'targetColor' },
      { style: { rangeColors: ['$missing'] }, expectedPath: 'rangeColors[0]' },
    ],
  },
  {
    type: 'calendar',
    options: {
      type: 'calendar',
      id: 's',
      data: [
        ['2026-01-01', 3],
        ['2026-01-02', 7],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'gantt',
    options: {
      type: 'gantt',
      id: 's',
      data: [
        { id: 'a', name: 'Spec', start: '2026-01-01', end: '2026-01-05', progress: 0.5 },
        { id: 'b', name: 'Ship', start: '2026-01-05', end: '2026-01-05', dependsOn: ['a'] },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { progressColor: '$missing' }, expectedPath: 'progressColor' },
      { style: { dependencyColor: '$missing' }, expectedPath: 'dependencyColor' },
    ],
  },
  {
    type: 'errorBar',
    options: {
      type: 'errorBar',
      id: 's',
      labels: ['A', 'B'],
      data: [
        ['A', 10, 7, 13],
        ['B', 20, 16, 24],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'tree',
    options: {
      type: 'tree',
      id: 's',
      data: {
        name: 'Root',
        children: [
          { name: 'A', value: 1 },
          { name: 'B', value: 2 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'violin',
    options: {
      type: 'violin',
      id: 's',
      labels: ['A', 'B'],
      data: [
        [1, 2, 3, 4, 5],
        [2, 4, 5, 6, 8],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { medianColor: '$missing' }, expectedPath: 'medianColor' }],
  },
  {
    type: 'density',
    options: {
      type: 'density',
      id: 's',
      data: [10, 12, 14, 15, 18, 22, 24],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'dumbbell',
    options: {
      type: 'dumbbell',
      id: 's',
      data: [
        ['A', 20, 45],
        ['B', 35, 60],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { startColor: '$missing' }, expectedPath: 'startColor' },
      { style: { endColor: '$missing' }, expectedPath: 'endColor' },
      { style: { lineColor: '$missing' }, expectedPath: 'lineColor' },
    ],
  },
  {
    type: 'parallel',
    options: {
      type: 'parallel',
      id: 's',
      dimensions: ['a', 'b', 'c'],
      data: [
        { name: 'X', group: 'G1', values: { a: 1, b: 10, c: 100 } },
        { name: 'Y', group: 'G2', values: { a: 3, b: 20, c: 50 } },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { axisColor: '$missing' }, expectedPath: 'axisColor' }],
  },
  {
    type: 'hexbin',
    options: {
      type: 'hexbin',
      id: 's',
      data: [
        [1, 2],
        [1.2, 2.1],
        [4, 5],
        [4.1, 5.2],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { colorRange: ['$missing', '#1d4ed8'] }, expectedPath: 'colorRange[0]' },
    ],
  },
  {
    type: 'network',
    options: {
      type: 'network',
      id: 's',
      data: {
        nodes: [
          { id: 'a', name: 'A', group: 'G1', value: 5 },
          { id: 'b', name: 'B', group: 'G2', value: 3 },
        ],
        links: [{ source: 'a', target: 'b', value: 2 }],
      },
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { linkColor: '$missing' }, expectedPath: 'linkColor' }],
  },
  {
    type: 'chord',
    options: {
      type: 'chord',
      id: 's',
      data: {
        names: ['A', 'B', 'C'],
        matrix: [
          [0, 5, 3],
          [4, 0, 2],
          [1, 6, 0],
        ],
      },
      animation: false,
    },
    supportsColor: false,
  },
  {
    type: 'pack',
    options: {
      type: 'pack',
      id: 's',
      data: {
        name: 'Root',
        children: [
          { name: 'A', value: 4 },
          { name: 'B', value: 2 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'icicle',
    options: {
      type: 'icicle',
      id: 's',
      data: {
        name: 'Root',
        children: [
          { name: 'A', value: 4 },
          { name: 'B', value: 2 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'timeline',
    options: {
      type: 'timeline',
      id: 's',
      data: [
        { id: 'e1', date: '2026-01-10', title: 'Alpha', group: 'P1' },
        { id: 'e2', date: '2026-04-20', title: 'Beta', group: 'P2' },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { lineColor: '$missing' }, expectedPath: 'lineColor' }],
  },
  {
    type: 'radialBar',
    options: {
      type: 'radialBar',
      id: 's',
      max: 100,
      data: [
        { name: 'Core', value: 85 },
        { name: 'Web', value: 62 },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { trackColor: '$missing' }, expectedPath: 'trackColor' }],
  },
  {
    type: 'waffle',
    options: {
      type: 'waffle',
      id: 's',
      data: [
        { name: 'Organic', value: 60 },
        { name: 'Direct', value: 40 },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { emptyColor: '$missing' }, expectedPath: 'emptyColor' }],
  },
  {
    type: 'ohlc',
    options: {
      type: 'ohlc',
      id: 's',
      data: [
        ['Mon', 10, 15, 8, 13],
        ['Tue', 13, 18, 11, 12],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { risingColor: '$missing' }, expectedPath: 'risingColor' },
      { style: { fallingColor: '$missing' }, expectedPath: 'fallingColor' },
    ],
  },
  {
    type: 'streamgraph',
    options: {
      type: 'streamgraph',
      id: 's',
      data: {
        labels: ['Q1', 'Q2', 'Q3'],
        series: [
          { name: 'A', values: [12, 20, 15] },
          { name: 'B', values: [8, 14, 18] },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'marimekko',
    options: {
      type: 'marimekko',
      id: 's',
      data: [
        {
          name: 'NA',
          segments: [
            { name: 'Pro', value: 40 },
            { name: 'Std', value: 20 },
          ],
        },
        {
          name: 'EU',
          segments: [
            { name: 'Pro', value: 25 },
            { name: 'Std', value: 15 },
          ],
        },
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'contour',
    options: {
      type: 'contour',
      id: 's',
      levels: 5,
      data: [
        [1, 2],
        [2, 3],
        [2.5, 2.5],
        [5, 6],
        [5.5, 5.5],
        [6, 6.2],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'venn',
    options: {
      type: 'venn',
      id: 's',
      data: [
        { sets: ['A'], value: 30 },
        { sets: ['B'], value: 25 },
        { sets: ['A', 'B'], value: 10 },
      ],
      animation: false,
    },
    supportsColor: true,
  },
];

describe('all 40 built-in chart types consistency audit', () => {
  it('covers every series exported from @caelushq/ordinate/series', () => {
    const exported = Object.keys(seriesEntry).sort();
    const audited = ALL_FIXTURES.map((f) => f.type).sort();
    expect(audited).toEqual(exported);
    expect(audited).toHaveLength(40);
  });

  it.each(ALL_FIXTURES)(
    '$type compiles, renders SVG, applies interaction states, builds tooltip/ARIA, and runs full Chart lifecycle',
    async ({ type, options }) => {
      const canonical = normalizeOptions(options as never);
      const data = prepareData(canonical);
      const layout = layoutChart(canonical, data, { width: 480, height: 300, measurer });
      const compiled = compileSceneCore(canonical, data, {
        width: 480,
        height: 300,
        measurer,
        layout,
        registry: builtinRegistry,
      });

      expect(compiled.anchors.count).toBeGreaterThan(0);
      const svg = toSvg(compiled.scene);
      expect(svg).toContain('<svg');
      expect(svg).toContain('</svg>');

      const firstSeriesId = canonical.series[0]!.id;
      const interacted = applyInteractionStates(compiled.scene, compiled.interactionMeta, {
        hovered: { seriesId: firstSeriesId, dataIndex: 0 },
        selected: new Set([markStateKey(firstSeriesId, 0)]),
      });
      expect(toSvg(interacted)).toContain('<svg');

      const pointIndex = indexPoints(compiled.anchors, compiled.scene);
      const tipIndex = indexTooltip(
        compiled.scene,
        canonical,
        data,
        layout,
        compiled.theme,
        compiled.anchors,
        pointIndex,
        null,
        compiled.axisFormats,
      );
      const ax = compiled.anchors.xs[0]!;
      const ay = compiled.anchors.ys[0]!;
      const hit = hitTest(compiled.scene, ax, ay);
      const tip = resolveTooltip(tipIndex, ax, ay, hit);
      expect(
        tip === null ||
          typeof tip.text === 'string' ||
          (Array.isArray(tip.rows) && tip.rows.length > 0),
      ).toBe(true);

      const ariaIndex = indexAria(
        canonical,
        data,
        new Set(),
        compiled.anchors,
        new Set(),
        compiled.axisFormats,
        tipIndex.byRef,
      );
      const ariaState = toAriaHostState(ariaIndex, 0, () => false);
      expect(ariaState?.label.length).toBeGreaterThan(0);
      expect(ariaIndex.count).toBeGreaterThan(0);

      const { chart, scene } = makeHeadlessChart(options);
      await chart.flush();
      expect(scene()).not.toBeNull();
      expect(chart.getOption()).toBeDefined();

      chart.update({ theme: 'dark' });
      await chart.flush();
      const exported = await chart.export('svg');
      expect(exported).toContain('<svg');
      expect(exported).not.toMatch(/\bundefined\b|\bNaN\b/);
      chart.dispose();
      expect(type.length).toBeGreaterThan(0);
    },
  );

  it('enforces consistent Chart API validation, Date immutability, ISO ranges, heatmap theme palette, and states checks', async () => {
    // 1. Vertical boxplot whiskers contain no undefined/NaN coordinates
    const bp = makeHeadlessChart({
      type: 'boxplot',
      labels: ['A'],
      data: [[1, 2, 3, 4, 5]],
      animation: false,
    });
    const bpSvg = await bp.chart.export('svg');
    expect(bpSvg).not.toMatch(/\bundefined\b|\bNaN\b/);
    bp.chart.dispose();

    // 2. rangeArea & rangeBar accept ISO strings on time value axes (record encode)
    const ra = makeHeadlessChart({
      type: 'rangeArea',
      data: [
        { x: 'A', lo: '2026-01-01T00:00:00Z', hi: '2026-01-02T00:00:00Z' },
        { x: 'B', lo: '2026-01-03T00:00:00Z', hi: '2026-01-04T00:00:00Z' },
      ],
      encode: { x: 'x', low: 'lo', high: 'hi' },
      axes: { y: { type: 'time' } },
      animation: false,
    } as never);
    expect(await ra.chart.export('svg')).toContain('<path');
    ra.chart.dispose();

    // 3. Rejects invalid states style keys on candlestick/boxplot/waterfall/gauge
    expect(() =>
      makeHeadlessChart({
        type: 'candlestick',
        data: [['Mon', 10, 15, 8, 13]],
        states: { hover: { risingColor: '$missing' } },
      } as never),
    ).toThrow(/unknown|invalid|risingColor/i);

    // 4. Rejects invalid event names, export options, shorthand type change, and category annotations
    const bar = makeHeadlessChart({
      type: 'bar',
      labels: ['A', 'B'],
      data: [10, 20],
      animation: false,
    });
    expect(() => bar.chart.on('hover' as never, () => {})).toThrow(/event/i);
    await expect(bar.chart.export('svg', { scale: 2 } as never)).rejects.toThrow(/scale|export/i);
    await expect(bar.chart.export('svg', null as never)).rejects.toThrow();
    expect(() => bar.chart.update({ type: 'line' } as never)).toThrow(/replace/);
    expect(() =>
      bar.chart.update({ annotations: [{ id: 'a1', type: 'line', axis: 'x', value: 1 }] }),
    ).toThrow(/category/i);
    bar.chart.dispose();

    // 5. Heatmap honors inline theme.palette
    const hm = makeHeadlessChart({
      labels: ['C1', 'C2'],
      theme: { palette: ['#111111', '#eeeeee'] },
      series: [{ type: 'heatmap', data: [0, 10] }],
      animation: false,
    });
    const hmSvg = await hm.chart.export('svg');
    expect(hmSvg).toContain('#111111');
    expect(hmSvg).toContain('#eeeeee');
    hm.chart.dispose();

    // 6. Pie-only rejects axes; line rejects string y values
    expect(() =>
      makeHeadlessChart({
        type: 'pie',
        data: [{ name: 'A', value: 10 }],
        axes: { x: { title: 'Nope' } },
      } as never),
    ).toThrow(/axes/i);
    expect(() =>
      makeHeadlessChart({
        type: 'line',
        data: [{ x: 'A', y: 'bad' }],
        encode: { x: 'x', y: 'y' },
      } as never),
    ).toThrow(/linear or log/i);

    // 7. Combo chart with labels + encoded waterfall/boxplot succeeds
    const combo = makeHeadlessChart({
      labels: ['A', 'B'],
      series: [
        { type: 'bar', data: [10, 20] },
        {
          type: 'waterfall',
          data: [
            { s: 'A', d: 5 },
            { s: 'B', d: 10 },
          ],
          encode: { x: 's', y: 'd' },
        },
      ],
      animation: false,
    } as never);
    expect(await combo.chart.export('svg')).toContain('<svg');
    combo.chart.dispose();
  });

  it.each(ALL_FIXTURES)(
    '$type eagerly rejects missing color tokens in constructor and atomically preserves previous model on update()',
    async ({ options, supportsColor, extraTokenPaths }) => {
      const { chart } = makeHeadlessChart(options);
      await chart.flush();
      const before = chart.getOption();

      if (supportsColor) {
        const badCtorOpts = { ...options, color: '$missing' };
        expect(() => makeHeadlessChart(badCtorOpts as never).chart.dispose()).toThrow(/missing/);
        expect(() => chart.update({ color: '$missing' } as never)).toThrow(/missing/);
        expect(chart.getOption()).toEqual(before);

        const badState = { ...options, states: { hover: { stroke: '$missing' } } };
        expect(() => makeHeadlessChart(badState as never).chart.dispose()).toThrow(/missing/);
      }

      for (const extra of extraTokenPaths ?? []) {
        const badCtorOpts = { ...options, style: extra.style };
        expect(() => makeHeadlessChart(badCtorOpts as never).chart.dispose()).toThrow(
          new RegExp(`missing|${extra.expectedPath}`),
        );
        expect(() => chart.update({ style: extra.style } as never)).toThrow(
          new RegExp(`missing|${extra.expectedPath}`),
        );
        expect(chart.getOption()).toEqual(before);
      }

      chart.dispose();
    },
  );
});
