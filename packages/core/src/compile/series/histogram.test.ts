import { describe, expect, it } from 'vitest';
import type { HistogramBin } from '../../api/ordinate-api.js';
import type { HostEnvironment, PointerHandlers } from '../../adapter/dom-host.js';
import type { GraphicsAdapter, RasterRequest } from '../../adapter/graphics-adapter.js';
import { prepareData } from '../../data/engine.js';
import { Chart as BuiltinChart } from '../../entries/builtin-chart.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import { hitTest } from '../../scene/hit-test.js';
import { toSvg } from '../../scene/to-svg.js';
import type { GroupNode, RectNode, Scene } from '../../scene/types.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import type { AriaHostState } from '../../chart/a11y.js';
import type { TooltipState } from '../../chart/tooltip.js';
import { applyInteractionStates, compileScene, markStateKey } from '../compile-scene.js';
import { computeHistogramBins } from './histogram.js';

function render(raw: unknown, hidden = new Set<string>()) {
  const options = normalizeOptions(raw);
  return compileScene(options, prepareData(options, hidden), {
    width: 500,
    height: 300,
    measurer: createApproximateMeasurer(),
    hidden,
  });
}

function createHeadlessChartEnv(width = 480, height = 280) {
  let lastScene: Scene | null = null;
  let pointer: PointerHandlers | null = null;
  const tooltips: Array<TooltipState | null> = [];
  let aria: AriaHostState | null = null;

  const adapter: GraphicsAdapter = {
    measurer: createApproximateMeasurer(),
    mount() {},
    render(scene) {
      lastScene = scene;
    },
    resize() {},
    hitTest(x, y) {
      return lastScene ? hitTest(lastScene, x, y) : null;
    },
    async toBlob(req: RasterRequest) {
      return new Blob(['fake'], { type: `image/${req.format}` });
    },
    dispose() {},
  };

  const host: HostEnvironment = {
    element: {} as HTMLElement,
    devicePixelRatio: 1,
    measure: () => ({ width, height }),
    observeResize: () => () => {},
    bindPointer(handlers) {
      pointer = handlers;
      return () => {
        pointer = null;
      };
    },
    setTooltip(state) {
      tooltips.push(state);
    },
    setAria(next) {
      aria = next;
    },
    dispose() {},
  };

  return {
    adapter,
    host,
    get lastScene() {
      return lastScene;
    },
    get pointer() {
      return pointer;
    },
    get tooltips() {
      return tooltips;
    },
    get aria() {
      return aria;
    },
  };
}

describe('computeHistogramBins', () => {
  it('auto-bins observations using Sturges count + nice edges preserving total count', () => {
    const values = [12, 14, 18, 21, 24, 29, 31, 35, 38, 42, 47, 53];
    const bins = computeHistogramBins(values);
    expect(bins.length).toBeGreaterThanOrEqual(2);
    expect(bins[0]!.x0).toBeLessThanOrEqual(12);
    expect(bins[bins.length - 1]!.x1).toBeGreaterThanOrEqual(53);
    for (let i = 0; i < bins.length; i++) {
      expect(bins[i]!.x1).toBeGreaterThan(bins[i]!.x0);
      if (i > 0) expect(bins[i]!.x0).toBe(bins[i - 1]!.x1);
    }
    const total = bins.reduce((sum, b) => sum + b.count, 0);
    expect(total).toBe(values.length);
  });

  it('partitions into exact integer bin counts across signed and large datasets', () => {
    const signed = computeHistogramBins([-2, -1, 0, 1, 2, 3], 5);
    expect(signed.map((b) => b.x0)).toEqual([-2, -1, 0, 1, 2]);
    expect(signed.map((b) => b.count)).toEqual([1, 1, 1, 1, 2]);
    const neg = computeHistogramBins([-10, -5, 0, 5, 10], 4);
    expect(neg).toEqual([
      { x0: -10, x1: -5, count: 1 },
      { x0: -5, x1: 0, count: 1 },
      { x0: 0, x1: 5, count: 1 },
      { x0: 5, x1: 10, count: 2 },
    ]);
    expect(computeHistogramBins([1, 2, 3, 4], 1)).toEqual([{ x0: 1, x1: 4, count: 4 }]);

    const many = Array.from({ length: 10_000 }, (_, i) => i * 0.25);
    const binned = computeHistogramBins(many, 20);
    expect(binned).toHaveLength(20);
    expect(binned.reduce((s, b) => s + b.count, 0)).toBe(10_000);
  });

  it('supports explicit threshold arrays with [x0, x1) half-open and last-bin [x0, x1] semantics', () => {
    const bins = computeHistogramBins([-5, 0, 5, 10, 20, 30, 35], [0, 10, 20, 30]);
    expect(bins).toEqual([
      { x0: 0, x1: 10, count: 2 },
      { x0: 10, x1: 20, count: 1 },
      { x0: 20, x1: 30, count: 2 },
    ]);

    expect(computeHistogramBins([0, 30], [0, 10, 20, 30])).toEqual([
      { x0: 0, x1: 10, count: 1 },
      { x0: 10, x1: 20, count: 0 },
      { x0: 20, x1: 30, count: 1 },
    ]);

    expect(computeHistogramBins([], [0, 10, 20])).toEqual([
      { x0: 0, x1: 10, count: 0 },
      { x0: 10, x1: 20, count: 0 },
    ]);
  });

  it('handles empty, constant, narrow epsilon, and extreme float ranges safely', () => {
    expect(computeHistogramBins([])).toEqual([]);
    expect(computeHistogramBins([], 5)).toEqual([]);
    expect(computeHistogramBins([-0])).toEqual([{ x0: 0, x1: 1, count: 1 }]);
    expect(computeHistogramBins([7, 7, 7])).toEqual([{ x0: 7, x1: 8, count: 3 }]);
    expect(computeHistogramBins([0, 0, 0])).toEqual([{ x0: 0, x1: 1, count: 3 }]);
    expect(computeHistogramBins([-5, -5], 4)).toEqual([{ x0: -5, x1: -4, count: 2 }]);
    expect(computeHistogramBins([1e-6, 1e-6])).toEqual([{ x0: 1e-6, x1: 1e-6 + 1e-6, count: 2 }]);

    for (const values of [
      [1, 1 + Number.EPSILON],
      [1, 1 + 1e-12, 1 + 5e-13],
      [-1e308, 1e308],
      [1e308, Number.MAX_VALUE],
      [0.9999999999, 10],
      [0, 10.0000000001],
    ]) {
      for (const b of [undefined, 5] as const) {
        const res = computeHistogramBins(values, b);
        expect(res.length).toBeGreaterThanOrEqual(1);
        expect(res.reduce((s, x) => s + x.count, 0)).toBe(values.length);
        for (const bin of res) {
          expect(Number.isFinite(bin.x0)).toBe(true);
          expect(Number.isFinite(bin.x1)).toBe(true);
          expect(bin.x1).toBeGreaterThan(bin.x0);
        }
      }
    }
  });
});

describe('histogram validation and errors', () => {
  it('rejects invalid bins configurations with exact error code and path', () => {
    const badBins = [0, -3, 2.5, Number.NaN, Infinity, 10_001, [], [10], 'auto'];
    for (const bins of badBins) {
      expect(() => normalizeOptions({ type: 'histogram', data: [1, 2, 3], bins })).toThrowError(
        expect.objectContaining({ code: 'invalid-option', path: 'bins' }),
      );
    }
    for (const bins of [
      [10, 10],
      [20, 10],
      [0, Number.NaN, 5],
    ]) {
      expect(() => normalizeOptions({ type: 'histogram', data: [1, 2, 3], bins })).toThrowError(
        expect.objectContaining({ code: 'invalid-option', path: 'bins[1]' }),
      );
    }
    expect(() =>
      normalizeOptions({ series: [{ type: 'histogram', data: [1, 2], bins: [0, Number.NaN, 5] }] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'series[0].bins[1]' }));
  });

  it('rejects unsupported histogram options, malformed sources, and non-linear axes', () => {
    expect(() =>
      normalizeOptions({ type: 'histogram', labels: ['A', 'B'], data: [1, 2] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'labels' }));

    expect(() =>
      normalizeOptions({
        type: 'histogram',
        data: [{ v: 1 }, { v: 2 }],
        dataKey: 'v',
        encode: { value: 'v' },
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'dataKey' }));

    for (const extra of ['stack', 'orientation', 'smooth', 'area', 'innerRadius'] as const) {
      const value =
        extra === 'stack'
          ? 's'
          : extra === 'orientation'
            ? 'horizontal'
            : extra === 'innerRadius'
              ? '50%'
              : true;
      expect(() =>
        normalizeOptions({ type: 'histogram', data: [1, 2, 3], [extra]: value }),
      ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: extra }));
    }

    expect(() => normalizeOptions({ type: 'histogram', data: [1, null, 2] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[1]' }),
    );
    expect(() => normalizeOptions({ type: 'histogram', data: [{ v: 1 }] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'encode' }),
    );
    expect(() =>
      normalizeOptions({ type: 'histogram', data: [{ v: 1 }], encode: { value: 'missing' } }),
    ).toThrowError(expect.objectContaining({ code: 'unknown-field', path: 'encode.value' }));

    expect(() =>
      normalizeOptions({
        type: 'histogram',
        data: [1, 2, 3],
        axes: { x: { type: 'log' } },
      }),
    ).toThrowError(expect.objectContaining({ code: 'unsupported', path: 'axis' }));

    expect(() =>
      normalizeOptions({
        type: 'histogram',
        data: [1, 2, 3],
        axes: { y: { type: 'log' } },
      }),
    ).toThrowError(expect.objectContaining({ code: 'unsupported', path: 'axis' }));

    for (const axisType of ['category', 'time'] as const) {
      const optsX = normalizeOptions({
        type: 'histogram',
        data: [1, 2, 3],
        axes: { x: { type: axisType } },
      });
      expect(() => prepareData(optsX)).toThrowError(
        expect.objectContaining({ code: 'invalid-option', path: 'axes.x.type' }),
      );

      const optsY = normalizeOptions({
        type: 'histogram',
        data: [1, 2, 3],
        axes: { y: { type: axisType } },
      });
      expect(() => prepareData(optsY)).toThrowError(
        expect.objectContaining({ code: 'invalid-option', path: 'axes.y.type' }),
      );
    }
  });
});

describe('histogram rendering and Chart lifecycle', () => {
  it('renders identical rects for positional and record inputs and supports top borderRadius + states', () => {
    const rawValues = [2, 4, 7, 11, 13, 18, 22, 24, 29];
    const records = rawValues.map((latency) => ({ latency }));
    const a = render({
      type: 'histogram',
      id: 'h',
      data: rawValues,
      bins: [0, 10, 20, 30],
      style: { borderRadius: 4 },
      states: { hover: { fill: '#ff0000', borderRadius: 8 } },
    });
    const b = render({
      type: 'histogram',
      id: 'h',
      data: records,
      encode: { value: 'latency' },
      bins: [0, 10, 20, 30],
      style: { borderRadius: 4 },
      states: { hover: { fill: '#ff0000', borderRadius: 8 } },
    });
    expect(toSvg(a.scene)).toBe(toSvg(b.scene));

    const group = a.scene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-h',
    )!;
    const rects = group.children.filter((c): c is RectNode => c.kind === 'rect');
    expect(rects).toHaveLength(3);
    // Count 3 on [0,10), 3 on [10,20), 3 on [20,30] -> equal heights and top-only radii
    expect(rects[0]!.radius).toEqual([4, 4, 0, 0]);
    expect(rects[1]!.x).toBeGreaterThan(rects[0]!.x + rects[0]!.width * 0.5);
    expect(a.anchors.map((anc) => anc.value)).toEqual([3, 3, 3]);

    const hovered = applyInteractionStates(a.scene, a.interactionMeta, {
      hovered: { seriesId: 'h', dataIndex: 1 },
    });
    const hoverGroup = hovered.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-h',
    )!;
    const hoverRects = hoverGroup.children.filter((c): c is RectNode => c.kind === 'rect');
    expect(hoverRects[1]!.style?.fill).toBe('#ff0000');
    expect(hoverRects[1]!.radius).toEqual([8, 8, 0, 0]);

    const selected = applyInteractionStates(a.scene, a.interactionMeta, {
      selected: new Set([markStateKey('h', 0)]),
    });
    expect(toSvg(selected)).toContain('opacity="0.45"');
  });

  it('handles empty histogram data cleanly without NaNs or errors', async () => {
    const env = createHeadlessChartEnv();
    const chart = new BuiltinChart(
      '#c',
      { type: 'histogram', id: 'empty', data: [], animation: false },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();
    const svg = await chart.export('svg');
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg).not.toContain('NaN');
    chart.dispose();
  });

  it('supports update(bins), reset bins: null, multi-series overlay, tooltips, ARIA, events, and zoom', async () => {
    const env = createHeadlessChartEnv(500, 300);
    const chart = new BuiltinChart(
      '#c',
      {
        type: 'histogram',
        id: 'latency',
        name: 'Latency',
        data: [5, 12, 14, 18, 22, 24, 28, 35],
        bins: [0, 10, 20, 30, 40],
        zoom: true,
        aria: { keyboard: true, dataTable: true },
        animation: false,
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );

    const clicks: Array<{ datum: HistogramBin; value: number | null; key: unknown }> = [];
    chart.on('click', (e) =>
      clicks.push({ datum: e.datum as HistogramBin, value: e.value, key: e.key }),
    );
    await chart.flush();

    expect(env.aria?.dataTable?.headers).toEqual(['Range', 'Count']);
    expect(env.aria?.dataTable?.rows).toEqual([
      ['0–10', '1'],
      ['10–20', '3'],
      ['20–30', '3'],
      ['30–40', '1'],
    ]);

    const group = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-latency',
    )!;
    const secondBin = group.children.filter((c): c is RectNode => c.kind === 'rect')[1]!;
    const cx = secondBin.x + secondBin.width / 2;
    const cy = secondBin.y + secondBin.height / 2;
    env.pointer!.onMove(cx, cy);
    env.pointer!.onClick(cx, cy);

    expect(clicks).toEqual([{ datum: { x0: 10, x1: 20, count: 3 }, value: 3, key: 1 }]);
    const tip = env.tooltips.at(-1)!;
    expect(tip).not.toBeNull();
    expect(tip.title).toBe('10–20');
    expect(tip.rows).toEqual([expect.objectContaining({ label: 'Latency', value: '3' })]);

    // Update explicit bins count & reset to auto via null
    chart.update({ series: [{ id: 'latency', bins: 2 }] });
    await chart.flush();
    expect(env.aria?.dataTable?.rows).toHaveLength(2);

    chart.update({ series: [{ id: 'latency', bins: null }] });
    await chart.flush();
    expect((env.aria?.dataTable?.rows.length ?? 0) >= 2).toBe(true);

    // Multi-series histogram keeps item tooltips and preserves full X extent across series
    chart.dispose();
    const multiEnv = createHeadlessChartEnv(500, 300);
    const multi = new BuiltinChart(
      '#c',
      {
        axes: { x: { title: 'Duration (ms)' }, y: { title: 'Samples' } },
        aria: { dataTable: true },
        animation: false,
        series: [
          {
            type: 'histogram',
            id: 'a',
            name: 'Baseline',
            data: [5, 15, 25],
            bins: [0, 10, 20, 30],
          },
          {
            type: 'histogram',
            id: 'b',
            name: 'Canary',
            data: [12, 35, 38],
            bins: [10, 20, 30, 40],
          },
        ],
      },
      undefined,
      { adapter: multiEnv.adapter, host: multiEnv.host },
    );
    await multi.flush();
    expect(multiEnv.aria?.dataTable?.headers).toEqual(['Series', 'Duration (ms)', 'Samples']);
    const bGroup = multiEnv.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-b',
    )!;
    const lastBinB = bGroup.children.filter((c): c is RectNode => c.kind === 'rect').at(-1)!;
    multiEnv.pointer!.onMove(lastBinB.x + lastBinB.width / 2, lastBinB.y + lastBinB.height / 2);
    expect(multiEnv.tooltips.at(-1)?.title).toBe('30–40');
    expect(multiEnv.tooltips.at(-1)?.rows).toEqual([
      expect.objectContaining({ label: 'Canary', value: '2' }),
    ]);

    multi.dispose();
  });
});
