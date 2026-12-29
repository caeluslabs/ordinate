import { describe, expect, it } from 'vitest';
import { ALL_FIXTURES } from '../../test/series-fixtures.js';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import type { HostEnvironment } from '../adapter/dom-host.js';
import type { ChartOptions } from '../api/ordinate-api.js';
import { indexAria, nextFocus, toAriaHostState } from '../chart/a11y.js';
import { indexTooltip, resolveTooltip } from '../chart/tooltip.js';
import { Chart as BuiltinChart } from '../entries/builtin-chart.js';
import { BUILTIN_USABLES } from '../entries/default-plugin.js';
import { map as mapSeries } from '../entries/geo.js';
import * as seriesEntry from '../entries/series.js';
import { prepareData } from '../data/engine.js';
import { layoutChart } from '../layout/layout.js';
import { normalizeOptionsCore } from '../normalize/normalize-core.js';
import { createRegistry } from '../registry/registry.js';
import { hitTest } from '../scene/hit-test.js';
import { indexPoints } from '../scene/point-hit.js';
import { toSvg } from '../scene/to-svg.js';
import type { Scene } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import type { SeriesCompiler } from '../compile/series-compiler.js';
import { applyInteractionStates, compileSceneCore, markStateKey } from './compile-scene-core.js';

const measurer = createApproximateMeasurer();
const builtinRegistry = createRegistry();
builtinRegistry.use(BUILTIN_USABLES);
builtinRegistry.use(mapSeries);
BuiltinChart.use(mapSeries);
const normalize = (opts: unknown) =>
  normalizeOptionsCore(
    opts,
    (type) => builtinRegistry.require<SeriesCompiler>('series', type).normalizer!,
  );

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

describe('all 41 built-in chart types consistency audit', () => {
  it('covers every series exported from @caelushq/ordinate/series plus geo map', () => {
    const exported = [...Object.keys(seriesEntry), 'map'].sort();
    const audited = ALL_FIXTURES.map((f) => f.type).sort();
    expect(audited).toEqual(exported);
    expect(audited).toHaveLength(41);
  });

  it.each(ALL_FIXTURES)(
    '$type compiles, renders SVG, applies interaction states, builds tooltip/ARIA, and runs full Chart lifecycle',
    async ({ type, options }) => {
      const canonical = normalize(options);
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

      const ariaCanonical = normalize({ ...options, aria: { keyboard: true, dataTable: true } });
      const ariaIndex = indexAria(
        ariaCanonical,
        data,
        new Set(),
        compiled.anchors,
        new Set(),
        compiled.axisFormats,
        tipIndex.byRef,
      );
      const ariaState = toAriaHostState(ariaIndex, 0, () => false);
      expect(ariaState?.label.length).toBeGreaterThan(0);
      expect(ariaIndex.description.length).toBeGreaterThan(0);
      expect(ariaIndex.count).toBeGreaterThan(0);
      const badText = (s: string | undefined) => !s || /\b(?:undefined|NaN)\b|\[object /.test(s);
      expect(badText(ariaState?.label)).toBe(false);
      expect(badText(ariaIndex.description)).toBe(false);
      expect(badText(ariaIndex.itemAt(0)?.announcement)).toBe(false);
      expect(badText(ariaIndex.itemAt(ariaIndex.count - 1)?.announcement)).toBe(false);
      const dt = ariaIndex.dataTable!;
      expect(dt).toBeDefined();
      expect(dt.headers.length).toBeGreaterThanOrEqual(2);
      expect(dt.rows).toHaveLength(ariaIndex.count);
      for (const h of dt.headers) expect(badText(h)).toBe(false);
      for (const row of dt.rows) {
        expect(row).toHaveLength(dt.headers.length);
        for (const cell of row) expect(badText(cell)).toBe(false);
      }
      expect(nextFocus('Home', null, ariaIndex.count)).toBe(0);
      expect(nextFocus('End', 0, ariaIndex.count)).toBe(ariaIndex.count - 1);
      expect(nextFocus('ArrowRight', ariaIndex.count - 1, ariaIndex.count)).toBe(0);
      expect(nextFocus('ArrowLeft', 0, ariaIndex.count)).toBe(ariaIndex.count - 1);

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

  it('fixes cross-chart hit testing, tooltips/ARIA, numeric shorthand, state validation, log KDE, and legend:false', async () => {
    // 1. Direct hitTest succeeds on previously unhittable series (streamgraph, violin, funnel, contour, ohlc, parallel, venn intersection, map)
    for (const type of [
      'streamgraph',
      'violin',
      'funnel',
      'contour',
      'ohlc',
      'parallel',
      'venn',
      'map',
    ]) {
      const fixture = ALL_FIXTURES.find((f) => f.type === type)!;
      const canonical = normalize(fixture.options);
      const data = prepareData(canonical);
      const layout = layoutChart(canonical, data, { width: 480, height: 300, measurer });
      const compiled = compileSceneCore(canonical, data, {
        width: 480,
        height: 300,
        measurer,
        layout,
        registry: builtinRegistry,
      });
      let hitCount = 0;
      for (let i = 0; i < compiled.anchors.count; i++) {
        if (hitTest(compiled.scene, compiled.anchors.xs[i]!, compiled.anchors.ys[i]!)) hitCount++;
      }
      expect(hitCount, `${type} anchors should be directly hit-testable`).toBeGreaterThan(0);
      if (type === 'streamgraph' || type === 'violin' || type === 'funnel' || type === 'ohlc') {
        expect(hitCount, `${type} every anchor hit`).toBe(compiled.anchors.count);
      }
      if (type === 'venn') {
        const lastIdx = compiled.anchors.count - 1;
        const interHit = hitTest(
          compiled.scene,
          compiled.anchors.xs[lastIdx]!,
          compiled.anchors.ys[lastIdx]!,
        );
        expect(interHit?.ref.dataIndex).toBe(lastIdx);
      }
    }

    // 2. Meaningful tooltip/ARIA labels for bullet, gantt, timeline, streamgraph, marimekko, parallel
    const checkAria = (opts: ChartOptions, expectSub: string) => {
      const c = normalize(opts);
      const d = prepareData(c);
      const l = layoutChart(c, d, { width: 480, height: 300, measurer });
      const comp = compileSceneCore(c, d, {
        width: 480,
        height: 300,
        measurer,
        layout: l,
        registry: builtinRegistry,
      });
      const aria = indexAria(c, d, new Set(), comp.anchors, new Set(), comp.axisFormats);
      expect(aria.itemAt(0)?.announcement).toContain(expectSub);
    };
    checkAria(
      { type: 'bullet', data: [{ name: 'Revenue', value: 80, target: 90, ranges: [50, 100] }] },
      'Revenue:',
    );
    checkAria(
      {
        type: 'gantt',
        data: [{ id: 'a', name: 'Spec Phase', start: '2026-01-01', end: '2026-01-05' }],
      },
      'Spec Phase:',
    );
    checkAria(
      { type: 'timeline', data: [{ id: 'e1', date: '2026-01-10', title: 'Alpha Launch' }] },
      'Alpha Launch:',
    );
    checkAria(
      {
        type: 'streamgraph',
        data: { labels: ['Q1', 'Q2'], series: [{ name: 'Stream', values: [12, 20] }] },
      },
      'Stream: 32',
    );
    checkAria(
      {
        type: 'marimekko',
        data: [{ name: 'NA', segments: [{ name: 'Enterprise', value: 40 }] }],
      },
      'Enterprise:',
    );
    checkAria(
      {
        type: 'parallel',
        dimensions: ['mpg', 'hp'],
        data: [{ name: 'Car', values: { mpg: 32, hp: 180 } }],
      },
      'mpg: 32',
    );

    // 3. radialBar and waffle numeric shorthand with labels preserve category names
    for (const type of ['radialBar', 'waffle'] as const) {
      const c = normalize({ type, labels: ['Alpha', 'Beta'], data: [60, 40], animation: false });
      const d = prepareData(c);
      const l = layoutChart(c, d, { width: 480, height: 300, measurer });
      const comp = compileSceneCore(c, d, {
        width: 480,
        height: 300,
        measurer,
        layout: l,
        registry: builtinRegistry,
      });
      const svg = toSvg(comp.scene);
      expect(svg).toContain('Alpha');
      expect(svg).toContain('Beta');
    }

    // 4. Newer series reject series-specific keys & missing tokens inside states.*
    expect(() =>
      makeHeadlessChart({
        type: 'bullet',
        data: [{ name: 'A', value: 50, ranges: [100] }],
        states: { hover: { targetColor: '$missing' } },
      } as never),
    ).toThrow(/unknown|invalid|targetColor/i);
    expect(() =>
      makeHeadlessChart({
        type: 'ohlc',
        data: [['Mon', 10, 15, 8, 13]],
        states: { hover: { risingColor: '$missing' } },
      } as never),
    ).toThrow(/unknown|invalid|risingColor/i);
    expect(() =>
      makeHeadlessChart({
        type: 'contour',
        data: [
          [1, 2],
          [3, 4],
        ],
        states: { hover: { colorRange: ['$missing', '#000'] } },
      } as never),
    ).toThrow(/unknown|invalid|colorRange/i);

    // 5. violin and density work cleanly on log axes with strictly positive observations
    const vd = makeHeadlessChart({
      type: 'density',
      data: [1, 2, 3, 4, 5],
      axes: { x: { type: 'log' } },
      animation: false,
    });
    expect(await vd.chart.export('svg')).toContain('<path');
    vd.chart.dispose();

    const vv = makeHeadlessChart({
      type: 'violin',
      labels: ['A'],
      data: [[1, 2, 3, 4, 5]],
      axes: { y: { type: 'log' } },
      animation: false,
    });
    expect(await vv.chart.export('svg')).toContain('<path');
    vv.chart.dispose();

    // 6. legend: false suppresses inline group legends
    const ganttNoLeg = makeHeadlessChart({
      type: 'gantt',
      legend: false,
      data: [
        { id: 'a', name: 'A', start: '2026-01-01', end: '2026-01-05', group: 'Plan' },
        { id: 'b', name: 'B', start: '2026-01-06', end: '2026-01-10', group: 'Build' },
      ],
      animation: false,
    });
    const gSvg = await ganttNoLeg.chart.export('svg');
    expect(gSvg).not.toContain('>Plan<');
    ganttNoLeg.chart.dispose();
  });
});
