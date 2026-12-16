import { describe, expect, it } from 'vitest';
import type { HostEnvironment, PointerHandlers } from '../../adapter/dom-host.js';
import type { GraphicsAdapter, RasterRequest } from '../../adapter/graphics-adapter.js';
import type { AriaHostState } from '../../chart/a11y.js';
import type { TooltipState } from '../../chart/tooltip.js';
import { prepareData } from '../../data/engine.js';
import { Chart as BuiltinChart } from '../../entries/builtin-chart.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import { hitTest } from '../../scene/hit-test.js';
import type { GroupNode, PathNode, RectNode, Scene } from '../../scene/types.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import { compileScene } from '../compile-scene.js';

function render(raw: unknown, hidden = new Set<string>()) {
  const options = normalizeOptions(raw);
  const data = prepareData(options, hidden);
  return {
    data,
    ...compileScene(options, data, {
      width: 500,
      height: 300,
      measurer: createApproximateMeasurer(),
      hidden,
    }),
  };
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

describe('waterfall validation and errors', () => {
  it('rejects an overflowing total at the offending observation', () => {
    expect(() => normalizeOptions({ type: 'waterfall', data: [1e308, 1e308] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[1]' }),
    );
  });

  it('rejects malformed items, mismatched labels, log value axes, and disallowed options', () => {
    expect(() =>
      normalizeOptions({ type: 'waterfall', data: [{ name: 'A', extra: 1 }] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0].extra' }));

    expect(() => normalizeOptions({ type: 'waterfall', data: [{ name: 'A' }] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[0].value' }),
    );

    expect(() =>
      normalizeOptions({ type: 'waterfall', data: [{ name: 'A', value: 10, total: 'yes' }] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0].total' }));

    expect(() =>
      normalizeOptions({ type: 'waterfall', labels: ['A'], data: [10, 20] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'labels' }));

    expect(() =>
      normalizeOptions({ type: 'waterfall', axes: { y: { type: 'log' } }, data: [10, 20] }),
    ).toThrowError(expect.objectContaining({ code: 'unsupported', path: 'axis' }));

    for (const [extra, value] of [
      ['stack', 'a'],
      ['stackMode', 'normal'],
      ['smooth', true],
      ['step', 'after'],
      ['area', true],
      ['decimation', 'off'],
      ['innerRadius', '40%'],
      ['outerRadius', '80%'],
      ['bins', 4],
    ] as const) {
      expect(() =>
        normalizeOptions({ type: 'waterfall', data: [10, -5], [extra]: value }),
      ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: extra }));
    }
  });
});

describe('waterfall cumulative geometry, domains, connectors, and Chart lifecycle', () => {
  it('computes cumulative steps, total bars, null gaps, domain with 0, and outer cap radius', () => {
    const { scene, data } = render({
      type: 'waterfall',
      id: 'wf',
      data: [
        { name: 'Start', value: 100 },
        { name: 'Gain', value: 40 },
        { name: 'Gap', value: null },
        { name: 'Loss', value: -160 },
        { name: 'Net', total: true },
      ],
      style: { borderRadius: 4 },
    });

    const yAxis = data.axes.get('y')!;
    // Running totals: [0,100], [100,140], gap, [140,-20], total [0,-20] => domain spans [-20, 140]
    expect(yAxis.domain![0]).toBe(-20);
    expect(yAxis.domain![1]).toBe(140);

    const group = scene.root.children.find((n): n is GroupNode => n.id === 'series-wf')!;
    const rects = group.children.filter((n): n is RectNode => n.kind === 'rect');
    const connectors = group.children.filter((n): n is PathNode => n.kind === 'path');
    // 4 visible bars (Gap omitted), and connectors only between Start->Gain and Loss->Net (not across null gap)
    expect(rects).toHaveLength(4);
    expect(connectors).toHaveLength(2);

    expect(rects[0]!.style?.fill).toBe('#16a34a');
    expect(rects[1]!.style?.fill).toBe('#16a34a');
    expect(rects[2]!.style?.fill).toBe('#dc2626');
    expect(rects[3]!.style?.fill).toBe('#5AA5FF');

    // Positive vertical bars round top corners; negative vertical bars round bottom corners
    expect(rects[0]!.radius).toEqual([4, 4, 0, 0]);
    expect(rects[2]!.radius).toEqual([0, 0, 4, 4]);
    expect(rects[3]!.radius).toEqual([0, 0, 4, 4]);
  });

  it('supports NumericData + labels, record encode + total field, horizontal orientation, dodging, and connector styling', () => {
    const numRes = render({
      type: 'waterfall',
      id: 'n',
      labels: ['Q1', 'Q2', 'Q3'],
      data: [50, -15, 25],
      style: { connector: false, positiveColor: '$accent-1', negativeColor: '$accent-2' },
    });
    const ng = numRes.scene.root.children.find((n): n is GroupNode => n.id === 'series-n')!;
    expect(ng.children.filter((n) => n.kind === 'path')).toHaveLength(0);
    const nRects = ng.children.filter((n): n is RectNode => n.kind === 'rect');
    expect(nRects[0]!.style?.fill).toBe('#5AA5FF');
    expect(nRects[1]!.style?.fill).toBe('#F06565');

    const horizRes = render({
      data: [
        { k: 'A', v: 40, t: false },
        { k: 'B', v: -10, t: false },
        { k: 'Sum', v: 999, t: true },
      ],
      dataKey: 'k',
      series: [
        {
          id: 'w1',
          type: 'waterfall',
          orientation: 'horizontal',
          encode: { x: 'k', y: 'v', total: 't' },
          style: { totalColor: '#2563eb', borderRadius: 3, connector: { stroke: '#94a3b8' } },
        },
        {
          id: 'w2',
          type: 'waterfall',
          orientation: 'horizontal',
          encode: { x: 'k', y: 'v', total: 't' },
        },
      ],
    });
    const g1 = horizRes.scene.root.children.find((n): n is GroupNode => n.id === 'series-w1')!;
    const g2 = horizRes.scene.root.children.find((n): n is GroupNode => n.id === 'series-w2')!;
    const r1 = g1.children.filter((n): n is RectNode => n.kind === 'rect');
    const r2 = g2.children.filter((n): n is RectNode => n.kind === 'rect');
    expect(r1[0]!.y).toBeLessThan(r2[0]!.y);
    expect(r1[2]!.style?.fill).toBe('#2563eb');
    // Sum bar ignores v=999 and spans [0, 30]
    expect(r1[2]!.width).toBeLessThan(r1[0]!.width);
    expect(g1.children.filter((n): n is PathNode => n.kind === 'path')[0]!.style?.stroke).toBe(
      '#94a3b8',
    );
  });

  it('formats delta + running total and summary total in tooltips and ARIA', async () => {
    const env = createHeadlessChartEnv();
    const chart = new BuiltinChart(
      {} as HTMLElement,
      {
        type: 'waterfall',
        id: 'wf',
        animation: false,
        axes: { y: { format: { style: 'currency', currency: 'USD', maximumFractionDigits: 0 } } },
        aria: { dataTable: true },
        data: [
          { name: 'Base', value: 100 },
          { name: 'Cost', value: -35 },
          { name: 'Net', total: true },
        ],
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();

    expect(env.aria?.dataTable?.rows).toEqual([
      ['Base', '+$100 (Total $100)'],
      ['Cost', '-$35 (Total $65)'],
      ['Net', 'Total $65'],
    ]);

    const group = env.lastScene!.root.children.find((n): n is GroupNode => n.id === 'series-wf')!;
    const rects = group.children.filter((n): n is RectNode => n.kind === 'rect');

    env.pointer!.onMove(rects[1]!.x + rects[1]!.width / 2, rects[1]!.y + rects[1]!.height / 2);
    expect(env.tooltips.at(-1)!.rows![0]!.value).toBe('-$35 (Total $65)');

    env.pointer!.onMove(rects[2]!.x + rects[2]!.width / 2, rects[2]!.y + rects[2]!.height / 2);
    expect(env.tooltips.at(-1)!.rows![0]!.value).toBe('Total $65');

    chart.dispose();
  });
});
