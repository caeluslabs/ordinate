import { describe, expect, it, vi } from 'vitest';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import type { HostEnvironment } from '../adapter/dom-host.js';
import type { ZoomEvent } from '../api/ordinate-api.js';
import { Chart as BuiltinChart } from '../entries/builtin-chart.js';
import { linkCharts } from './link.js';
import { normalizeOptions } from '../normalize/normalize.js';
import type { GroupNode, PathNode, RectNode, Scene } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';

function makeEnv(width = 480, height = 300) {
  let lastScene: Scene | null = null;
  let onDown: ((x: number, y: number) => boolean | void) | undefined;
  let onUp: ((x: number, y: number) => void) | undefined;
  let onMove: ((x: number, y: number) => void) | undefined;
  let onLeave: (() => void) | undefined;
  const cursor = vi.fn<(value: string) => void>();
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
    setCursor: cursor,
    bindPointer: (handlers) => {
      onDown = (x, y) => handlers.onDown?.(x, y);
      onUp = (x, y) => handlers.onUp?.(x, y);
      onMove = (x, y) => handlers.onMove(x, y);
      onLeave = () => handlers.onLeave();
      return () => {};
    },
  };
  return {
    services: { adapter, host },
    getScene: () => lastScene!,
    down: (x: number, y: number) => onDown?.(x, y),
    up: (x: number, y: number) => onUp?.(x, y),
    move: (x: number, y: number) => onMove?.(x, y),
    leave: () => onLeave?.(),
    cursor,
  };
}

function sliderGroup(scene: Scene): GroupNode | undefined {
  return scene.root.children.find(
    (node): node is GroupNode => node.kind === 'group' && node.id === 'zoom-slider',
  );
}

function trackRect(group: GroupNode): RectNode {
  return group.children[0] as RectNode;
}

describe('data zoom slider', () => {
  it('validates zoom.slider option values', () => {
    expect(
      normalizeOptions({
        type: 'line',
        data: [
          [0, 1],
          [10, 5],
        ],
        zoom: { slider: true },
      }).zoom.slider,
    ).toEqual({ height: 28 });
    expect(
      normalizeOptions({
        type: 'line',
        data: [
          [0, 1],
          [10, 5],
        ],
        zoom: { slider: { height: 36 } },
      }).zoom.slider,
    ).toEqual({ height: 36 });
    expect(
      normalizeOptions({
        type: 'line',
        data: [
          [0, 1],
          [10, 5],
        ],
        zoom: { slider: false },
      }).zoom.slider,
    ).toBeUndefined();
    expect(() =>
      normalizeOptions({
        type: 'line',
        data: [
          [0, 1],
          [10, 5],
        ],
        zoom: { slider: 'bottom' as never },
      }),
    ).toThrow(expect.objectContaining({ path: 'zoom.slider' }));
    expect(() =>
      normalizeOptions({
        type: 'line',
        data: [
          [0, 1],
          [10, 5],
        ],
        zoom: { slider: { height: 0 } },
      }),
    ).toThrow(expect.objectContaining({ path: 'zoom.slider.height' }));
  });

  it('renders slider with sparkline and omits it when disabled', async () => {
    const env = makeEnv();
    const withoutSlider = new BuiltinChart(
      '#c',
      {
        type: 'line',
        data: [
          [0, 1],
          [5, 8],
          [10, 3],
        ],
        zoom: true,
      },
      undefined,
      env.services,
    );
    await withoutSlider.flush();
    expect(sliderGroup(env.getScene())).toBeUndefined();
    withoutSlider.dispose();

    const chart = new BuiltinChart(
      '#c',
      {
        type: 'line',
        data: [
          [0, 1],
          [5, 8],
          [10, 3],
        ],
        zoom: { slider: { height: 32 } },
      },
      undefined,
      env.services,
    );
    await chart.flush();
    const group = sliderGroup(env.getScene())!;
    expect(group).toBeDefined();
    expect(trackRect(group).height).toBe(32);
    // Sparkline overview path + two handle grip lines.
    expect(group.children.filter((n): n is PathNode => n.kind === 'path').length).toBe(3);

    const svg = await chart.export('svg');
    expect(svg).toContain('height="32" rx="4"');
    expect(svg).toContain('width="8" height="28" rx="3"');
    chart.dispose();
  });

  it('supports handle dragging, window panning, track click, and linkCharts sync', async () => {
    const envA = makeEnv(480, 300);
    const envB = makeEnv(480, 300);
    const pts: Array<[number, number]> = [
      [0, 2],
      [25, 6],
      [50, 4],
      [75, 9],
      [100, 5],
    ];
    const chartA = new BuiltinChart(
      '#a',
      { type: 'line', data: pts, zoom: { slider: true } },
      undefined,
      envA.services,
    );
    const chartB = new BuiltinChart(
      '#b',
      { type: 'line', data: pts, zoom: { slider: true } },
      undefined,
      envB.services,
    );
    await Promise.all([chartA.flush(), chartB.flush()]);

    const aEvents: ZoomEvent[] = [];
    const bEvents: ZoomEvent[] = [];
    chartA.on('zoom', (e) => aEvents.push(e));
    chartB.on('zoom', (e) => bEvents.push(e));
    const unlink = linkCharts([chartA, chartB]);

    const track = trackRect(sliderGroup(envA.getScene())!);
    const cy = track.y + track.height / 2;

    // Hover and drag left handle to 25% of track width.
    envA.move(track.x, cy);
    expect(envA.cursor).toHaveBeenCalledWith('ew-resize');
    expect(envA.down(track.x, cy)).toBe(true);
    envA.move(track.x + track.width * 0.25, cy);
    envA.up(track.x + track.width * 0.25, cy);
    await Promise.all([chartA.flush(), chartB.flush()]);

    expect(aEvents.at(-1)!.ranges['x']![0]).toBeCloseTo(25, 0);
    expect(bEvents.at(-1)!.ranges['x']![0]).toBeCloseTo(25, 0);

    // Drag right handle inward to 75%.
    expect(envA.down(track.x + track.width, cy)).toBe(true);
    envA.move(track.x + track.width * 0.75, cy);
    envA.up(track.x + track.width * 0.75, cy);
    await chartA.flush();
    expect(aEvents.at(-1)!.ranges['x']![1]).toBeCloseTo(75, 0);

    // Pan active window left by 10% (25..75 -> 15..65).
    const winMid = track.x + track.width * 0.5;
    envA.move(winMid, cy);
    expect(envA.cursor).toHaveBeenCalledWith('grab');
    expect(envA.down(winMid, cy)).toBe(true);
    envA.move(winMid - track.width * 0.1, cy);
    envA.up(winMid - track.width * 0.1, cy);
    await chartA.flush();
    const panned = aEvents.at(-1)!.ranges['x']!;
    expect(panned[0]).toBeCloseTo(15, 0);
    expect(panned[1]).toBeCloseTo(65, 0);

    // Click right side of track to recenter window.
    expect(envA.down(track.x + track.width * 0.85, cy)).toBe(true);
    await chartA.flush();
    const jumped = aEvents.at(-1)!.ranges['x']!;
    expect(jumped[1]).toBeCloseTo(100, 0);
    expect(jumped[0]).toBeCloseTo(50, 0);

    // resetZoom() restores full window.
    chartA.resetZoom();
    await chartA.flush();
    expect(aEvents.at(-1)!.reset).toBe(true);

    unlink();
    chartA.dispose();
    chartB.dispose();
  });

  it('supports time-axis zoom sliders and cleans up on replace', async () => {
    const env = makeEnv();
    const t0 = Date.UTC(2025, 0, 1);
    const day = 86_400_000;
    const chart = new BuiltinChart(
      '#c',
      {
        data: [
          { t: new Date(t0), v: 10 },
          { t: new Date(t0 + 5 * day), v: 20 },
          { t: new Date(t0 + 10 * day), v: 15 },
        ],
        axes: { x: { type: 'time' } },
        zoom: { slider: true },
        series: [{ type: 'line', encode: { x: 't', y: 'v' } }],
      },
      undefined,
      env.services,
    );
    await chart.flush();
    const track = trackRect(sliderGroup(env.getScene())!);
    const events: ZoomEvent[] = [];
    chart.on('zoom', (e) => events.push(e));

    expect(env.down(track.x, track.y + track.height / 2)).toBe(true);
    env.move(track.x + track.width * 0.5, track.y + track.height / 2);
    env.up(track.x + track.width * 0.5, track.y + track.height / 2);
    await chart.flush();
    const [minMs, maxMs] = events.at(-1)!.ranges['x']!;
    expect(maxMs).toBeGreaterThan(minMs);
    expect(minMs).toBeGreaterThan(t0);

    chart.replace({ type: 'bar', data: [1, 2, 3] });
    await chart.flush();
    expect(sliderGroup(env.getScene())).toBeUndefined();
    chart.dispose();
  });
});
