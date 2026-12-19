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
];

describe('all 13 chart types consistency audit', () => {
  it('covers every series exported from @caelushq/ordinate/series', () => {
    const exported = Object.keys(seriesEntry).sort();
    const audited = ALL_FIXTURES.map((f) => f.type).sort();
    expect(audited).toEqual(exported);
    expect(audited).toHaveLength(13);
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
      chart.dispose();
      expect(type.length).toBeGreaterThan(0);
    },
  );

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
