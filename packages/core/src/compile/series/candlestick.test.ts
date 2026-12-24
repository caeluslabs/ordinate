import { describe, expect, it } from 'vitest';
import type { HostEnvironment, PointerHandlers } from '../../adapter/dom-host.js';
import type { GraphicsAdapter, RasterRequest } from '../../adapter/graphics-adapter.js';
import type { AriaHostState } from '../../chart/a11y.js';
import type { TooltipState } from '../../chart/tooltip.js';
import { prepareData } from '../../data/engine.js';
import { Chart as BuiltinChart } from '../../entries/builtin-chart.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import { hitTest } from '../../scene/hit-test.js';
import { toSvg } from '../../scene/to-svg.js';
import type { GroupNode, PathNode, RectNode, Scene, SceneNode } from '../../scene/types.js';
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

describe('candlestick validation and errors', () => {
  it('rejects non-finite values, invalid OHLC ordering, and malformed tuples with exact paths', () => {
    expect(() =>
      normalizeOptions({ type: 'candlestick', data: [['Mon', 100, 110, 105, 108]] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0][3]' }));

    expect(() =>
      normalizeOptions({ type: 'candlestick', data: [['Mon', 100, 105, 95, 108]] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0][2]' }));

    expect(() =>
      normalizeOptions({ type: 'candlestick', data: [['Mon', 100, Number.NaN, 95, 102]] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0][2]' }));

    expect(() =>
      normalizeOptions({ type: 'candlestick', data: [['Mon', 100, 110, 95]] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0]' }));

    expect(() =>
      normalizeOptions({
        type: 'candlestick',
        data: [{ d: 'Mon', o: 100, h: 110, l: 102, c: 105 }],
        encode: { x: 'd', open: 'o', high: 'h', low: 'l', close: 'c' },
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0].l' }));
  });

  it('rejects disallowed options, labels, invalid Y axis types, and non-positive log values', () => {
    expect(() =>
      normalizeOptions({
        type: 'candlestick',
        labels: ['Mon'],
        data: [['Mon', 100, 110, 95, 105]],
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'labels' }));

    for (const [extra, value] of [
      ['stack', 'a'],
      ['stackMode', 'normal'],
      ['smooth', true],
      ['step', 'after'],
      ['area', true],
      ['orientation', 'horizontal'],
      ['decimation', 'off'],
      ['innerRadius', '40%'],
      ['outerRadius', '80%'],
      ['bins', 4],
    ] as const) {
      expect(() =>
        normalizeOptions({
          type: 'candlestick',
          data: [['Mon', 100, 110, 95, 105]],
          [extra]: value,
        }),
      ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: extra }));
    }

    expect(() =>
      normalizeOptions({
        type: 'candlestick',
        axes: { y: { type: 'category' } },
        data: [['Mon', 100, 110, 95, 105]],
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'axes.y.type' }));

    const logOpts = normalizeOptions({
      type: 'candlestick',
      axes: { y: { type: 'log' } },
      data: [['Mon', 10, 12, 0, 11]],
    });
    expect(() => prepareData(logOpts)).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'axes.y' }),
    );
  });
});

describe('candlestick rendering, axes, dodging, and Chart lifecycle', () => {
  it('covers [min(low), max(high)] without forcing zero, draws wicks/bodies, and gives doji min 1px height', () => {
    const { scene, data } = render({
      type: 'candlestick',
      id: 'cs',
      data: [
        ['Mon', 100, 115, 95, 110],
        ['Tue', 110, 118, 102, 104],
        ['Wed', 104, 112, 98, 104],
      ],
      style: { wickWidth: 2, borderRadius: 2 },
    });

    const yAxis = data.axes.get('y')!;
    expect(yAxis.domain![0]).toBe(95);
    expect(yAxis.domain![1]).toBe(118);

    const group = scene.root.children.find((n): n is GroupNode => n.id === 'series-cs')!;
    const wicks = group.children.filter((n): n is PathNode => n.kind === 'path');
    const bodies = group.children.filter((n): n is RectNode => n.kind === 'rect');
    expect(wicks).toHaveLength(3);
    expect(bodies).toHaveLength(3);

    expect(bodies[0]!.style?.fill).toBe('#16a34a');
    expect(bodies[1]!.style?.fill).toBe('#dc2626');
    expect(bodies[2]!.style?.fill).toBe('#16a34a'); // close >= open
    expect(bodies[2]!.height).toBeGreaterThanOrEqual(1);
    expect(bodies[0]!.radius).toEqual([2, 2, 2, 2]);
    expect(wicks[0]!.style?.strokeWidth).toBe(2);
    expect(toSvg(scene)).toContain('<path');
  });

  it('supports time, linear, and log axes, record encode + dataKey, and dodging', () => {
    const timeRes = render({
      type: 'candlestick',
      axes: { x: { type: 'time' }, y: { type: 'log' } },
      zoom: true,
      data: [
        ['2026-01-01', 100, 140, 90, 130],
        ['2026-01-02', 130, 150, 110, 120],
        ['2026-01-03', 120, 200, 100, 180],
      ],
    });
    expect(timeRes.data.axes.get('x')?.type).toBe('time');
    expect(timeRes.data.axes.get('y')?.type).toBe('log');
    expect(timeRes.scene.root.children.some((n: SceneNode) => n.id?.startsWith('series-'))).toBe(
      true,
    );

    const recordRes = render({
      data: [
        { day: 1, o: 50, h: 60, l: 45, c: 58 },
        { day: 2, o: 58, h: 64, l: 52, c: 54 },
      ],
      dataKey: 'day',
      axes: { x: { type: 'linear' } },
      series: [
        {
          id: 'a',
          type: 'candlestick',
          encode: { x: 'day', open: 'o', high: 'h', low: 'l', close: 'c' },
          style: { risingColor: '$accent-1', fallingColor: '$accent-2' },
        },
        {
          id: 'b',
          type: 'candlestick',
          encode: { x: 'day', open: 'o', high: 'h', low: 'l', close: 'c' },
        },
      ],
    });
    const ga = recordRes.scene.root.children.find((n): n is GroupNode => n.id === 'series-a')!;
    const gb = recordRes.scene.root.children.find((n): n is GroupNode => n.id === 'series-b')!;
    const ra = ga.children.find((n): n is RectNode => n.kind === 'rect')!;
    const rb = gb.children.find((n): n is RectNode => n.kind === 'rect')!;
    expect(ra.x).toBeLessThan(rb.x);
    expect(ra.style?.fill).toBe(
      recordRes.scene.background === '#ffffff' ? '#5AA5FF' : ra.style?.fill,
    );
  });

  it('formats O / H / L / C in tooltips and ARIA using the value axis formatter', async () => {
    const env = createHeadlessChartEnv();
    const chart = new BuiltinChart(
      {} as HTMLElement,
      {
        type: 'candlestick',
        id: 'candles',
        animation: false,
        axes: { y: { format: { style: 'currency', currency: 'USD', maximumFractionDigits: 0 } } },
        aria: { dataTable: true },
        data: [
          ['Mon', 100, 112, 96, 108],
          ['Tue', 108, 115, 104, 105],
        ],
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();

    expect(env.aria?.dataTable?.headers).toEqual(['Category', 'OHLC']);
    expect(env.aria?.dataTable?.rows[0]).toEqual(['Mon', 'O $100 / H $112 / L $96 / C $108']);
    expect(env.aria?.description).toContain('O $100 / H $112 / L $96 / C $108');

    const group = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.id === 'series-candles',
    )!;
    const rect = group.children.find((n): n is RectNode => n.kind === 'rect')!;
    env.pointer!.onMove(rect.x + rect.width / 2, rect.y + rect.height / 2);
    const tip = env.tooltips.at(-1)!;
    expect(tip.title).toBe('Mon');
    expect(tip.rows![0]!.value).toBe('O $100 / H $112 / L $96 / C $108');

    chart.dispose();
  });
});

describe('ohlc series', () => {
  it('renders high-low spines with open/close ticks and rising/falling colors', () => {
    const out = render({
      type: 'ohlc',
      id: 'oh',
      data: [
        ['Mon', 100, 112, 96, 108],
        ['Tue', 108, 114, 100, 102],
      ],
    });
    const svg = toSvg(out.scene);
    expect(svg).toContain('#16a34a');
    expect(svg).toContain('#dc2626');
    expect(svg).toContain('M ');
  });

  it('rejects invalid OHLC ordering', () => {
    expect(() => normalizeOptions({ type: 'ohlc', data: [['Mon', 100, 110, 105, 108]] })).toThrow(
      /low must be <= min/,
    );
    expect(() => normalizeOptions({ type: 'ohlc', data: [['Mon', 100, 105, 95, 108]] })).toThrow(
      /high must be >= max/,
    );
  });
});
