import { describe, expect, it, vi } from 'vitest';
import type { Inspection, NormalizedPoint, NormalizedRect } from '../adapter/inspection.js';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import type { HostEnvironment } from '../adapter/dom-host.js';
import { OrdinateError } from '../diagnostics/errors.js';
import { Chart as BuiltinChart } from '../entries/builtin-chart.js';
import type { GroupNode, RectNode, Scene } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import type { BrushEvent, ZoomEvent } from '../api/ordinate-api.js';
import { linkCharts } from './link.js';

interface FakeInspection {
  config: Inspection;
  setPointer: ReturnType<typeof vi.fn<(pos: NormalizedPoint | null) => void>>;
  setBrush: ReturnType<
    typeof vi.fn<
      (
        norm: NormalizedRect | null,
      ) => { x: number; y: number; width: number; height: number } | null
    >
  >;
  reset: ReturnType<typeof vi.fn<() => void>>;
  dispose: ReturnType<typeof vi.fn<() => void>>;
}

function makeEnv(width = 400, height = 300) {
  const inspections: FakeInspection[] = [];
  let lastScene: Scene | null = null;
  let onClick: ((x: number, y: number) => void) | undefined;
  const adapter: GraphicsAdapter = {
    measurer: createApproximateMeasurer(),
    mount: () => {},
    render: (scene) => {
      lastScene = scene;
    },
    resize: () => {},
    hitTest: () => null,
    toBlob: () => Promise.reject(new Error('not implemented')),
    dispose: () => {},
  };
  const host: HostEnvironment = {
    element: {} as HTMLElement,
    devicePixelRatio: 1,
    measure: () => ({ width, height }),
    observeResize: () => () => {},
    bindPointer: (handlers) => {
      onClick = (x, y) => handlers.onClick(x, y);
      return () => {};
    },
    bindInspection: (config) => {
      const fake: FakeInspection = {
        config,
        setPointer: vi.fn(),
        setBrush: vi.fn((norm) => {
          const p = config.plot();
          if (!norm || !p) return null;
          return {
            x: config.options.brush === 'y' ? p.x : p.x + norm.rx * p.width,
            y: config.options.brush === 'x' ? p.y : p.y + norm.ry * p.height,
            width: config.options.brush === 'y' ? p.width : norm.rw * p.width,
            height: config.options.brush === 'x' ? p.height : norm.rh * p.height,
          };
        }),
        reset: vi.fn(),
        dispose: vi.fn(),
      };
      inspections.push(fake);
      return fake;
    },
  };
  return {
    services: {
      adapter,
      host,
      schedule: (cb: () => void) => {
        cb();
        return () => {};
      },
    },
    inspections,
    getScene: () => lastScene!,
    click: (x: number, y: number) => onClick?.(x, y),
  };
}

function makeChart(options: Record<string, unknown>, width = 400, height = 300) {
  const env = makeEnv(width, height);
  const chart = new BuiltinChart('#c', options as never, undefined, env.services);
  return {
    chart,
    latest: () => env.inspections.at(-1)!,
    getScene: env.getScene,
    click: env.click,
  };
}

describe('linkCharts', () => {
  it('syncs setZoom, resetZoom, and partial axis overlap without loops', () => {
    const a = makeChart({
      type: 'line',
      data: [
        [0, 1],
        [5, 5],
        [10, 10],
      ],
      zoom: { axes: ['x', 'y'] },
    });
    const b = makeChart({
      type: 'line',
      data: [
        [0, 2],
        [5, 4],
        [10, 8],
      ],
      zoom: { axes: ['x'] },
    });
    const c = makeChart({ type: 'bar', data: [1, 2, 3] }); // zoom disabled

    const bEvents: ZoomEvent[] = [];
    const aEvents: ZoomEvent[] = [];
    a.chart.on('zoom', (e) => aEvents.push(e));
    b.chart.on('zoom', (e) => bEvents.push(e));

    const unlink = linkCharts([a.chart, b.chart, c.chart]);

    a.chart.setZoom({ x: [2, 8], y: [2, 8] });
    expect(aEvents).toHaveLength(1);
    expect(bEvents).toHaveLength(1);
    expect(bEvents[0]!.ranges['x']).toEqual([2, 8]);
    expect(bEvents[0]!.ranges['y']).toBeUndefined();

    b.chart.resetZoom();
    expect(aEvents).toHaveLength(2);
    expect(aEvents[1]!.reset).toBe(true);
    expect(aEvents[1]!.ranges['x']).toEqual([0, 10]);
    expect(aEvents[1]!.ranges['y']![0]).toBeLessThanOrEqual(1);

    // Calling unlink twice is idempotent and stops further sync.
    unlink();
    unlink();
    a.chart.setZoom({ x: [1, 4] });
    expect(bEvents).toHaveLength(2);

    a.chart.dispose();
    b.chart.dispose();
    c.chart.dispose();
  });

  it('syncs axisPointer crosshairs and pointer leave across charts', () => {
    const a = makeChart({ type: 'line', data: [1, 2, 3], axisPointer: 'cross' });
    const b = makeChart({ type: 'bar', data: [3, 2, 1], axisPointer: 'x' });
    const c = makeChart({ type: 'bar', data: [1, 1, 1] }); // no axisPointer

    const unlink = linkCharts([a.chart, b.chart, c.chart], { zoom: false, brush: false });
    a.latest().config.onPointer?.({ rx: 0.25, ry: 0.75 });
    expect(b.latest().setPointer).toHaveBeenCalledWith({ rx: 0.25, ry: 0.75 });
    expect(a.latest().setPointer).not.toHaveBeenCalled();

    a.latest().config.onPointer?.(null);
    expect(b.latest().setPointer).toHaveBeenLastCalledWith(null);

    unlink();
    a.latest().config.onPointer?.({ rx: 0.5, ry: 0.5 });
    expect(b.latest().setPointer).toHaveBeenCalledTimes(2);

    a.chart.dispose();
    b.chart.dispose();
    c.chart.dispose();
  });

  it('syncs brush selection normalized across different plot sizes and clears on null', () => {
    const a = makeChart(
      {
        type: 'scatter',
        data: [
          [0, 0],
          [5, 5],
          [10, 10],
        ],
        brush: 'xy',
      },
      400,
      300,
    );
    const b = makeChart(
      {
        type: 'scatter',
        data: [
          [0, 0],
          [5, 5],
          [10, 10],
        ],
        brush: 'x',
      },
      800,
      300,
    );

    const bBrush: BrushEvent[] = [];
    b.chart.on('brush', (e) => bBrush.push(e));
    const unlink = linkCharts([a.chart, b.chart]);

    const pa = a.latest().config.plot()!;
    a.latest().config.commit({
      x: pa.x + pa.width * 0.2,
      y: pa.y + pa.height * 0.2,
      width: pa.width * 0.6,
      height: pa.height * 0.6,
    });

    expect(bBrush).toHaveLength(1);
    const pb = b.latest().config.plot()!;
    expect(bBrush[0]!.bounds!.x).toBeCloseTo(pb.x + pb.width * 0.2, 4);
    expect(bBrush[0]!.bounds!.width).toBeCloseTo(pb.width * 0.6, 4);
    // b uses brush: 'x', so height spans full plot height.
    expect(bBrush[0]!.bounds!.height).toBeCloseTo(pb.height, 4);
    expect(bBrush[0]!.items.map((item) => item.dataIndex)).toEqual([1]);

    // Clearing propagates null bounds and empty items.
    a.latest().config.commit(null);
    expect(bBrush).toHaveLength(2);
    expect(bBrush[1]).toEqual({ bounds: null, items: [] });

    unlink();
    a.chart.dispose();
    b.chart.dispose();
  });

  it('keeps remaining charts linked when one peer is disposed and validates inputs', () => {
    const a = makeChart({
      type: 'line',
      data: [
        [0, 1],
        [10, 10],
      ],
      zoom: true,
    });
    const b = makeChart({
      type: 'line',
      data: [
        [0, 1],
        [10, 10],
      ],
      zoom: true,
    });
    const c = makeChart({
      type: 'line',
      data: [
        [0, 1],
        [10, 10],
      ],
      zoom: true,
    });

    const cEvents: ZoomEvent[] = [];
    c.chart.on('zoom', (e) => cEvents.push(e));
    linkCharts([a.chart, b.chart, c.chart]);

    b.chart.dispose();
    a.chart.setZoom({ x: [2, 6] });
    expect(cEvents).toHaveLength(1);
    expect(cEvents[0]!.ranges['x']).toEqual([2, 6]);

    expect(() => linkCharts('nope' as never)).toThrow(OrdinateError);
    expect(() => linkCharts([a.chart, {} as never])).toThrow(OrdinateError);
    expect(() => linkCharts([a.chart, b.chart])).toThrow(
      expect.objectContaining({ code: 'disposed' }),
    );
    expect(() => linkCharts([a.chart, c.chart], { tooltip: true } as never)).toThrow(OrdinateError);

    a.chart.dispose();
    c.chart.dispose();
  });

  it('resets linked peers and emits post-toggle ranges when a zoomed legend item is toggled', () => {
    const a = makeChart({
      axes: { x: { type: 'linear' } },
      zoom: { axes: ['x', 'y'] },
      legend: { interactive: true },
      series: [
        {
          id: 'low',
          type: 'line',
          data: [
            [0, 1],
            [10, 5],
          ],
        },
        {
          id: 'high',
          type: 'line',
          data: [
            [0, 1],
            [10, 100],
          ],
        },
      ],
    });
    const b = makeChart({
      axes: { x: { type: 'linear' } },
      zoom: { axes: ['x', 'y'] },
      series: [
        {
          id: 'peer',
          type: 'line',
          data: [
            [0, 1],
            [10, 50],
          ],
        },
      ],
    });

    const aZoom: ZoomEvent[] = [];
    const bZoom: ZoomEvent[] = [];
    a.chart.on('zoom', (e) => aZoom.push(e));
    b.chart.on('zoom', (e) => bZoom.push(e));
    linkCharts([a.chart, b.chart]);

    a.chart.setZoom({ x: [2, 8] });
    expect(bZoom.at(-1)!.ranges['x']).toEqual([2, 8]);

    // Toggle 'high' series hidden -> 'a' must emit post-toggle y-max (~5, not 100) and reset 'b'.
    const legendGroup = a
      .getScene()
      .root.children.find((n): n is GroupNode => n.kind === 'group' && n.id === 'legend')!;
    const highRect = (legendGroup.children[1] as GroupNode).children[0] as RectNode;
    a.click(highRect.x + highRect.width / 2, highRect.y + highRect.height / 2);

    expect(aZoom.at(-1)!.reset).toBe(true);
    expect(aZoom.at(-1)!.ranges['y']![1]).toBeLessThanOrEqual(10);
    expect(bZoom.at(-1)!.reset).toBe(true);
    expect(bZoom.at(-1)!.ranges['x']).toEqual([0, 10]);

    a.chart.dispose();
    b.chart.dispose();
  });
});
