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
import type {
  ArcNode,
  CircleNode,
  PathNode,
  Scene,
  SceneNode,
  TextNode,
} from '../../scene/types.js';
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

function flatten(node: SceneNode): SceneNode[] {
  return node.kind === 'group' ? node.children.flatMap(flatten) : [node];
}

describe('gauge validation and errors', () => {
  it('rejects mixing with other series, axes, invalid bounds, angles, radii, and data length', () => {
    expect(() =>
      normalizeOptions({
        series: [
          { type: 'gauge', data: [50] },
          { type: 'bar', data: [10] },
        ],
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'series[1].type' }));

    expect(() =>
      normalizeOptions({ type: 'gauge', data: [50], axes: { y: { min: 0 } } }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'axes' }));

    expect(() =>
      normalizeOptions({ type: 'gauge', data: [50], tooltip: { trigger: 'axis' } }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'tooltip.trigger' }));

    expect(() => normalizeOptions({ type: 'gauge', data: [50], min: 100, max: 100 })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'min' }),
    );

    expect(() =>
      normalizeOptions({ type: 'gauge', data: [50], startAngle: 90, endAngle: 90 }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'startAngle' }));

    expect(() =>
      normalizeOptions({ type: 'gauge', data: [50], startAngle: -200, endAngle: 200 }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'endAngle' }));

    expect(() =>
      normalizeOptions({ type: 'gauge', data: [50], innerRadius: '80%', outerRadius: '60%' }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'innerRadius' }));

    expect(() => normalizeOptions({ type: 'gauge', data: [10, 20] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data' }),
    );

    expect(() => normalizeOptions({ type: 'gauge', data: [50], stack: 's' })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'stack' }),
    );
  });
});

describe('gauge compilation and interaction', () => {
  it('keeps gauge slots fixed when the preceding gauge is hidden', () => {
    const options = {
      legend: false,
      series: ['a', 'b'].map((id) => ({ id, type: 'gauge', data: [50] })),
    };
    const both = render(options);
    const one = render(options, new Set(['a']));
    expect(one.anchors).toHaveLength(1);
    expect(one.anchors[0]).toEqual(both.anchors[1]);
    expect(one.anchors[0]!.x).toBeGreaterThan(250);
  });

  it('emits track and clamped progress arcs, center value text, and optional pointer', () => {
    const out = render({
      type: 'gauge',
      id: 'cpu',
      data: [{ name: 'CPU', value: 120 }],
      min: 0,
      max: 100,
      startAngle: -135,
      endAngle: 135,
      innerRadius: '60%',
      outerRadius: '90%',
      style: { trackColor: '#cbd5e1', borderRadius: 6, pointer: true, valueText: true },
    });

    const nodes = flatten(out.scene.root);
    const arcs = nodes.filter((n): n is ArcNode => n.kind === 'arc');
    expect(arcs).toHaveLength(2);
    const [track, progress] = arcs;
    expect(track!.id).toBe('track');
    expect(track!.style?.fill).toBe('#cbd5e1');
    expect(track!.startAngle).toBeCloseTo((-135 * Math.PI) / 180);
    expect(track!.endAngle).toBeCloseTo((135 * Math.PI) / 180);

    // Value 120 clamps to max=100 (endAngle) while preserving raw value 120 in text
    expect(progress!.ref).toBeDefined();
    expect(progress!.cornerRadius).toBe(6);
    expect(progress!.endAngle).toBeCloseTo((135 * Math.PI) / 180);

    const pointer = nodes.find((n): n is PathNode => n.kind === 'path' && n.id === 'pointer');
    const pivot = nodes.find((n): n is CircleNode => n.kind === 'circle' && n.id === 'pivot');
    const text = nodes.find((n): n is TextNode => n.kind === 'text' && n.id === 'value-text');
    expect(pointer).toBeDefined();
    expect(pivot).toBeDefined();
    expect(text?.text).toBe('120');
    expect(toSvg(out.scene)).toContain('<svg');
  });

  it('maps the midpoint of very large finite bounds to the middle of the arc', () => {
    const out = render({ type: 'gauge', min: -1e308, max: 1e308, data: [0] });
    const arcs = flatten(out.scene.root).filter((n): n is ArcNode => n.kind === 'arc');
    expect(arcs[1]?.endAngle).toBeCloseTo(0);
  });

  it('omits pointer and value text when disabled and clamps below min', () => {
    const out = render({
      type: 'gauge',
      data: [-10],
      min: 0,
      max: 100,
      style: { valueText: false, pointer: false },
    });
    const nodes = flatten(out.scene.root);
    const arcs = nodes.filter((n): n is ArcNode => n.kind === 'arc');
    expect(arcs[1]!.endAngle).toBeCloseTo(arcs[1]!.startAngle);
    expect(nodes.some((n) => n.kind === 'text' && n.id === 'value-text')).toBe(false);
    expect(nodes.some((n) => n.id === 'pointer')).toBe(false);
  });

  it('formats item tooltip and ARIA label with value and % of [min, max]', async () => {
    const env = createHeadlessChartEnv();
    const chart = new BuiltinChart(
      '#c',
      {
        type: 'gauge',
        id: 'kpi',
        animation: false,
        min: 20,
        max: 120,
        data: [{ name: 'Throughput', value: 70 }],
        aria: { keyboard: true, dataTable: true },
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();

    expect(env.aria?.dataTable?.rows[0]).toEqual(['Throughput', '70 (50%)']);

    const progress = flatten(env.lastScene!.root).find(
      (n): n is ArcNode => n.kind === 'arc' && n.ref !== undefined,
    )!;
    const midR = (progress.innerRadius + progress.outerRadius) / 2;
    const midA = (progress.startAngle + progress.endAngle) / 2;
    env.pointer?.onMove(progress.cx + midR * Math.sin(midA), progress.cy - midR * Math.cos(midA));
    const tip = env.tooltips.at(-1);
    expect(tip?.rows?.[0]?.value).toBe('70 (50%)');

    chart.dispose();
  });
});
