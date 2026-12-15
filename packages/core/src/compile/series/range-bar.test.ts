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
import type { GroupNode, RectNode, Scene } from '../../scene/types.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import { applyInteractionStates, compileScene, markStateKey } from '../compile-scene.js';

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

describe('rangeBar validation and errors', () => {
  it('rejects partial null pairs, low > high, non-finite values, and malformed tuples', () => {
    expect(() => normalizeOptions({ type: 'rangeBar', data: [['Jan', 10, null]] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[0][2]' }),
    );

    expect(() => normalizeOptions({ type: 'rangeBar', data: [['Jan', null, 20]] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[0][1]' }),
    );

    expect(() => normalizeOptions({ type: 'rangeBar', data: [['Jan', 30, 10]] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[0][1]' }),
    );

    expect(() =>
      normalizeOptions({ type: 'rangeBar', data: [['Jan', Number.NaN, 10]] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0][1]' }));

    expect(() => normalizeOptions({ type: 'rangeBar', data: [['Jan', 10]] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[0]' }),
    );

    expect(() =>
      normalizeOptions({
        type: 'rangeBar',
        data: [{ x: 'Jan', lo: 30, hi: 10 }],
        encode: { x: 'x', low: 'lo', high: 'hi' },
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0].lo' }));

    expect(() =>
      normalizeOptions({
        type: 'rangeBar',
        data: [{ x: 'Jan', lo: 10, hi: null }],
        encode: { x: 'x', low: 'lo', high: 'hi' },
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0].hi' }));
  });

  it('rejects disallowed options, unknown fields, labels, and log value axes', () => {
    expect(() =>
      normalizeOptions({ type: 'rangeBar', labels: ['A'], data: [['A', 1, 2]] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'labels' }));

    for (const extra of ['stack', 'smooth', 'step', 'area', 'decimation', 'bins'] as const) {
      const value =
        extra === 'stack'
          ? 's'
          : extra === 'step'
            ? 'after'
            : extra === 'decimation'
              ? 'off'
              : extra === 'bins'
                ? 4
                : true;
      expect(() =>
        normalizeOptions({ type: 'rangeBar', data: [['A', 1, 2]], [extra]: value }),
      ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: extra }));
    }

    expect(() =>
      normalizeOptions({
        type: 'rangeBar',
        data: [{ x: 'A', lo: 1, hi: 2 }],
        encode: { x: 'x', low: 'lo', high: 'missing' },
      }),
    ).toThrowError(expect.objectContaining({ code: 'unknown-field', path: 'encode.high' }));

    expect(() =>
      normalizeOptions({
        type: 'rangeBar',
        data: [['A', 1, 2]],
        axes: { y: { type: 'log' } },
      }),
    ).toThrowError(expect.objectContaining({ code: 'unsupported', path: 'axis' }));

    expect(() =>
      normalizeOptions({
        type: 'rangeBar',
        orientation: 'horizontal',
        data: [['A', 1, 2]],
        axes: { x: { type: 'log' } },
      }),
    ).toThrowError(expect.objectContaining({ code: 'unsupported', path: 'axis' }));

    expect(() =>
      normalizeOptions({
        type: 'rangeBar',
        data: [['A', 1, 2]],
        axes: { y: { type: 'category' } },
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'axes.y.type' }));
  });
});

describe('rangeBar rendering, axes, dodging, and Chart lifecycle', () => {
  it('renders identical floating bars for positional and record inputs without forcing a 0 baseline', () => {
    const pos = render({
      type: 'rangeBar',
      id: 'rb',
      data: [
        ['Jan', 20, 35],
        ['Feb', null, null],
        ['Mar', 25, 40],
      ],
      style: { borderRadius: 4 },
      states: { hover: { fill: '#ff0000', borderRadius: 8 } },
    });
    const rec = render({
      type: 'rangeBar',
      id: 'rb',
      data: [
        { m: 'Jan', lo: 20, hi: 35 },
        { m: 'Feb', lo: null, hi: null },
        { m: 'Mar', lo: 25, hi: 40 },
      ],
      encode: { x: 'm', low: 'lo', high: 'hi' },
      style: { borderRadius: 4 },
      states: { hover: { fill: '#ff0000', borderRadius: 8 } },
    });

    expect(toSvg(pos.scene)).toBe(toSvg(rec.scene));

    // Domain should float near [20, 40], not forced to 0
    const yTicks = pos.layout.axes.get('y');
    expect(yTicks).toBeDefined();
    expect(toSvg(pos.scene)).not.toContain('>0<');

    const group = pos.scene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-rb',
    )!;
    const rects = group.children.filter((c): c is RectNode => c.kind === 'rect');
    expect(rects).toHaveLength(2);
    expect(rects[0]!.radius).toEqual([4, 4, 4, 4]);
    expect(pos.anchors.map((a) => a.value)).toEqual([27.5, 32.5]);

    const hovered = applyInteractionStates(pos.scene, pos.interactionMeta, {
      hovered: { seriesId: 'rb', dataIndex: 0 },
    });
    const hGroup = hovered.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-rb',
    )!;
    const hRect = hGroup.children.find((c): c is RectNode => c.kind === 'rect')!;
    expect(hRect.style?.fill).toBe('#ff0000');
    expect(hRect.radius).toEqual([8, 8, 8, 8]);

    const selected = applyInteractionStates(pos.scene, pos.interactionMeta, {
      selected: new Set([markStateKey('rb', 0)]),
    });
    expect(toSvg(selected)).toContain('opacity="0.45"');
  });

  it('supports horizontal orientation, dodging across peer rangeBar series, encode.color, and time value axis', () => {
    const dodged = render({
      series: [
        {
          type: 'rangeBar',
          id: 'a',
          orientation: 'horizontal',
          data: [
            ['Task 1', 10, 30],
            ['Task 2', 20, 50],
          ],
        },
        {
          type: 'rangeBar',
          id: 'b',
          orientation: 'horizontal',
          data: [
            ['Task 1', 15, 40],
            ['Task 2', 25, 60],
          ],
        },
      ],
    });
    const aRect = dodged.scene.root.children
      .find((n): n is GroupNode => n.kind === 'group' && n.id === 'series-a')!
      .children.find((c): c is RectNode => c.kind === 'rect')!;
    const bRect = dodged.scene.root.children
      .find((n): n is GroupNode => n.kind === 'group' && n.id === 'series-b')!
      .children.find((c): c is RectNode => c.kind === 'rect')!;
    expect(aRect.y + aRect.height).toBeLessThan(bRect.y);
    expect(bRect.width).toBeGreaterThan(aRect.width);

    const colored = render({
      type: 'rangeBar',
      id: 'col',
      data: [
        { task: 'Design', start: new Date('2026-01-01'), end: new Date('2026-01-05'), team: 'UX' },
        { task: 'Build', start: new Date('2026-01-04'), end: new Date('2026-01-10'), team: 'Eng' },
      ],
      encode: { x: 'task', low: 'start', high: 'end', color: 'team' },
      orientation: 'horizontal',
      axes: { x: { type: 'time' } },
    });
    const cRects = colored.scene.root.children
      .find((n): n is GroupNode => n.kind === 'group' && n.id === 'series-col')!
      .children.filter((c): c is RectNode => c.kind === 'rect');
    expect(cRects).toHaveLength(2);
    expect(cRects[0]!.style?.fill).not.toBe(cRects[1]!.style?.fill);
    expect(cRects[0]!.x).toBeLessThan(cRects[1]!.x);
  });

  it('formats range tooltips and ARIA announcements/dataTable and supports legend toggling', async () => {
    const env = createHeadlessChartEnv(500, 300);
    const chart = new BuiltinChart(
      '#c',
      {
        series: [
          {
            type: 'rangeBar',
            id: 'temp',
            name: 'Temperature',
            data: [
              ['Jan', 12, 28],
              ['Feb', 15, 31],
            ],
          },
        ],
        axes: { y: { format: { maximumFractionDigits: 0 } } },
        aria: { keyboard: true, dataTable: true },
        animation: false,
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );

    const clicks: Array<{ datum: unknown; value: number | null }> = [];
    chart.on('click', (e) => clicks.push({ datum: e.datum, value: e.value }));
    await chart.flush();

    expect(env.aria?.dataTable?.headers).toEqual(['Category', 'Range']);
    expect(env.aria?.dataTable?.rows).toEqual([
      ['Jan', '12–28'],
      ['Feb', '15–31'],
    ]);
    expect(env.aria?.description).toContain('Jan: 12–28');

    const group = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-temp',
    )!;
    const first = group.children.find((c): c is RectNode => c.kind === 'rect')!;
    const cx = first.x + first.width / 2;
    const cy = first.y + first.height / 2;
    env.pointer!.onMove(cx, cy);
    env.pointer!.onClick(cx, cy);

    expect(env.tooltips.at(-1)?.title).toBe('Jan');
    expect(env.tooltips.at(-1)?.rows).toEqual([
      expect.objectContaining({ label: 'Temperature', value: '12–28' }),
    ]);
    expect(clicks).toEqual([{ datum: ['Jan', 12, 28], value: 20 }]);

    chart.dispose();
  });
});
