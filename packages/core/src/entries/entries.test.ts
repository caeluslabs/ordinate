import { describe, expect, it } from 'vitest';
import type { HostEnvironment, PointerHandlers } from '../adapter/dom-host.js';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import { Chart as InternalCoreChart } from '../chart/chart.js';
import { OrdinateError } from '../diagnostics/errors.js';
import { Chart as RootChart, OrdinateError as RootError } from '../index.js';
import { createRegistry } from '../registry/registry.js';
import { hitTest } from '../scene/hit-test.js';
import type { GroupNode, Scene } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { Chart as AllChart, OrdinateError as AllError, all } from './all.js';
import { Chart as BuiltinChart } from './builtin-chart.js';
import { a11y, animate, annotations, axis, legend, stream, title, tooltip } from './components.js';
import { Chart as CoreChart, OrdinateError as CoreError } from './core.js';
import { canvas, svg } from './renderers.js';
import { bar, heatmap, histogram, line, pie, radar, scatter } from './series.js';

function createTestHostEnv(width = 320, height = 200) {
  let lastScene: Scene | null = null;
  let pointer: PointerHandlers | null = null;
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
    async toBlob() {
      return new Blob(['png'], { type: 'image/png' });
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
    dispose() {},
  };
  return {
    adapter,
    host,
    rendered: () => lastScene !== null,
    get lastScene() {
      return lastScene;
    },
    get pointer() {
      return pointer;
    },
  };
}

describe('A10 modular subpath entries and Chart.use', () => {
  it('shares Chart base and OrdinateError identity across root, core, and all entries', () => {
    expect(CoreChart).toBe(InternalCoreChart);
    expect(AllChart).toBe(BuiltinChart);
    expect(RootChart).toBe(BuiltinChart);
    expect(CoreError).toBe(OrdinateError);
    expect(AllError).toBe(OrdinateError);
    expect(RootError).toBe(OrdinateError);
    expect(Object.getPrototypeOf(AllChart)).toBe(CoreChart);
    expect(Object.getPrototypeOf(RootChart)).toBe(CoreChart);
  });

  it('rejects unregistered series, renderers, and explicit components in core entry until registered', async () => {
    const env = createTestHostEnv();
    const emptyRegistry = createRegistry();

    expect(
      () =>
        new InternalCoreChart('#chart', { type: 'bar', data: [1, 2] }, undefined, {
          registry: emptyRegistry,
          host: env.host,
        }),
    ).toThrowError(OrdinateError);

    try {
      new InternalCoreChart('#chart', { type: 'bar', data: [1, 2] }, undefined, {
        registry: emptyRegistry,
        adapter: env.adapter,
        host: env.host,
      });
      expect.unreachable();
    } catch (err) {
      expect((err as OrdinateError).code).toBe('unknown-type');
    }

    const barOnly = createRegistry();
    barOnly.use([bar as never, canvas as never]);
    expect(
      () =>
        new InternalCoreChart(
          '#chart',
          { type: 'bar', data: [10, 20] },
          { renderer: 'svg' },
          { registry: barOnly, host: env.host },
        ),
    ).toThrow(expect.objectContaining({ code: 'unknown-type', path: 'init.renderer' }));
    const chart = new InternalCoreChart(
      '#chart',
      { type: 'bar', labels: ['A', 'B'], data: [10, 20] },
      undefined,
      { registry: barOnly, adapter: env.adapter, host: env.host },
    );
    await chart.flush();
    expect(env.rendered()).toBe(true);

    await expect(chart.export('svg')).rejects.toMatchObject({ code: 'unknown-type' });
    barOnly.use(svg as never);
    const outSvg = await chart.export('svg');
    expect(outSvg.startsWith('<svg ')).toBe(true);
    chart.dispose();

    expect(
      () =>
        new InternalCoreChart(
          '#chart',
          { type: 'pie', data: [{ name: 'A', value: 1 }] },
          undefined,
          {
            registry: barOnly,
            adapter: env.adapter,
            host: env.host,
          },
        ),
    ).toThrowError(/Unknown series 'pie'/);

    expect(
      () =>
        new InternalCoreChart(
          '#chart',
          { type: 'bar', data: [1, 2], tooltip: { trigger: 'item' } },
          undefined,
          { registry: barOnly, adapter: env.adapter, host: env.host },
        ),
    ).toThrowError(/Unknown component 'tooltip'/);
  });

  it('opts into transitions at registration, including after the first render', async () => {
    const env = createTestHostEnv();
    const registry = createRegistry();
    registry.use(bar as never);
    let pending = 0;
    const host: HostEnvironment = {
      ...env.host,
      requestFrame() {
        pending++;
        return () => {
          pending--;
        };
      },
    };
    const chart = new InternalCoreChart('#chart', { type: 'bar', data: [1] }, undefined, {
      registry,
      host,
      adapter: env.adapter,
    });
    await chart.flush();
    expect(pending).toBe(0);
    expect(() => chart.update({ animation: true })).toThrowError(
      expect.objectContaining({ code: 'unknown-type', path: 'animation' }),
    );
    chart.update({ animation: false });
    await chart.flush();
    expect(pending).toBe(0);
    registry.use(animate as never);
    chart.update({ animation: { duration: 200 }, data: [2] });
    await chart.flush();
    expect(pending).toBe(1);
    chart.dispose();
    expect(pending).toBe(0);
  });

  it('keeps core decorations without compatibility registrations (#60)', async () => {
    const scenes: Scene[] = [];
    for (const descriptors of [[], [axis, legend, title, annotations]]) {
      const env = createTestHostEnv(480, 300);
      const registry = createRegistry();
      registry.use([bar, canvas, ...descriptors] as never);
      const chart = new InternalCoreChart(
        '#chart',
        {
          type: 'bar',
          id: 'sales',
          title: 'Sales',
          subtitle: 'Monthly',
          labels: ['Jan', 'Feb'],
          data: [10, 20],
          axes: { x: { title: 'Month', grid: true } },
          legend: { enabled: true },
          annotations: [{ id: 'target', type: 'line', axis: 'y', value: 15 }],
          animation: false,
        },
        undefined,
        { registry, adapter: env.adapter, host: env.host },
      );
      await chart.flush();
      const scene = env.lastScene!;
      expect(scene.root.children.some((node) => node.id === 'axes')).toBe(true);
      expect(scene.root.children.some((node) => node.id === 'grid')).toBe(true);
      expect(scene.root.children.some((node) => node.id === 'legend')).toBe(true);
      expect(scene.root.children.some((node) => node.id === 'annotation-target')).toBe(true);
      const texts = scene.root.children.filter((node) => node.kind === 'text');
      expect(texts.some((node) => node.text === 'Sales')).toBe(true);
      scenes.push(scene);
      chart.dispose();
    }
    expect(scenes[1]).toEqual(scenes[0]);
  });

  it('registers plugins and exports batteries-included AllChart + all plugin', async () => {
    const env = createTestHostEnv();
    const chart = new BuiltinChart(
      '#chart',
      {
        labels: ['A', 'B'],
        series: [
          { type: 'bar', data: [10, 20] },
          { type: 'line', data: [15, 25] },
        ],
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();
    expect(chart).toBeInstanceOf(CoreChart);
    const s = await chart.export('svg');
    expect(s.startsWith('<svg ')).toBe(true);
    chart.dispose();

    const fullReg = createRegistry();
    fullReg.use([
      bar as never,
      line as never,
      heatmap as never,
      histogram as never,
      radar as never,
      scatter as never,
      pie as never,
      tooltip as never,
      a11y as never,
      legend as never,
      axis as never,
      title as never,
      annotations as never,
      canvas as never,
      svg as never,
    ]);
    expect(fullReg.list('series')).toEqual([
      'bar',
      'heatmap',
      'histogram',
      'line',
      'pie',
      'radar',
      'scatter',
    ]);
    expect(fullReg.list('renderer')).toEqual(['canvas', 'svg']);
    expect(all.id).toBe('ordinate-all');
  });

  it('supports dense markerless line interaction without tooltip registered and via root entry (#42)', async () => {
    const denseData = Array.from({ length: 1000 }, (_, i) => [i, 50] as const);

    // 1. Modular CoreChart with ONLY line + canvas (no tooltip component registered)
    const modEnv = createTestHostEnv(400, 240);
    const lineOnlyReg = createRegistry();
    lineOnlyReg.use([line as never, canvas as never]);

    // Sparse 3-point line works
    const sparseChart = new (CoreChart as typeof InternalCoreChart)(
      '#chart',
      { type: 'line', id: 'sparse', data: [10, 50, 30] },
      undefined,
      { registry: lineOnlyReg, adapter: modEnv.adapter, host: modEnv.host },
    );
    const sparseEnters: number[] = [];
    const sparseClicks: number[] = [];
    sparseChart.on('pointerenter', (e) => sparseEnters.push(e.dataIndex));
    sparseChart.on('click', (e) => sparseClicks.push(e.dataIndex));
    await sparseChart.flush();
    const sparseGroup = modEnv.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-sparse',
    )!;
    const marker1 = sparseGroup.children.find(
      (n) => n.kind === 'circle' && n.ref?.dataIndex === 1,
    )!;
    if (marker1.kind === 'circle') {
      modEnv.pointer!.onMove(marker1.cx, marker1.cy);
      modEnv.pointer!.onClick(marker1.cx, marker1.cy);
    }
    expect(sparseEnters).toEqual([1]);
    expect(sparseClicks).toEqual([1]);
    sparseChart.dispose();

    // Dense 1,000-point markerless line works WITHOUT tooltip registered
    const denseEnv = createTestHostEnv(400, 240);
    const denseChart = new (CoreChart as typeof InternalCoreChart)(
      '#chart',
      {
        type: 'line',
        id: 'dense',
        data: denseData,
        interaction: { selection: 'single' },
      },
      undefined,
      { registry: lineOnlyReg, adapter: denseEnv.adapter, host: denseEnv.host },
    );
    const enters: Array<{ seriesId: string; dataIndex: number }> = [];
    const leaves: Array<{ seriesId: string; dataIndex: number }> = [];
    const clicks: Array<{ seriesId: string; dataIndex: number }> = [];
    denseChart.on('pointerenter', (e) =>
      enters.push({ seriesId: e.seriesId, dataIndex: e.dataIndex }),
    );
    denseChart.on('pointerleave', (e) =>
      leaves.push({ seriesId: e.seriesId, dataIndex: e.dataIndex }),
    );
    denseChart.on('click', (e) => clicks.push({ seriesId: e.seriesId, dataIndex: e.dataIndex }));
    await denseChart.flush();

    const denseGroup = denseEnv.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-dense',
    )!;
    expect(denseGroup.children.filter((c) => c.kind === 'circle')).toHaveLength(0);

    // Query a point on the flat y=50 horizontal line near the horizontal center of the chart
    const linePath = denseGroup.children.find((c) => c.kind === 'path')!;
    expect(linePath.kind).toBe('path');
    const coords = linePath.kind === 'path' ? linePath.d.match(/[-\d.]+/g)!.map(Number) : [];
    const midX = (coords[0]! + coords[coords.length - 2]!) / 2;
    const midY = coords[1]!;

    denseEnv.pointer!.onMove(midX, midY);
    denseEnv.pointer!.onClick(midX, midY);
    await denseChart.flush();
    denseEnv.pointer!.onLeave();

    expect(enters).toHaveLength(1);
    expect(enters[0]!.seriesId).toBe('dense');
    expect(clicks).toEqual(enters);
    expect(leaves).toEqual(enters);
    denseChart.dispose();

    // 2. Default root Chart with tooltip registered & enabled, and with tooltip disabled
    for (const tipOption of [true, false] as const) {
      const rootEnv = createTestHostEnv(400, 240);
      const rootChart = new (RootChart as typeof BuiltinChart)(
        '#chart',
        { type: 'line', id: 'dense', data: denseData, tooltip: tipOption },
        undefined,
        { adapter: rootEnv.adapter, host: rootEnv.host },
      );
      const rootEnters: number[] = [];
      const rootClicks: number[] = [];
      rootChart.on('pointerenter', (e) => rootEnters.push(e.dataIndex));
      rootChart.on('click', (e) => rootClicks.push(e.dataIndex));
      await rootChart.flush();

      rootEnv.pointer!.onMove(midX, midY);
      rootEnv.pointer!.onClick(midX, midY);
      expect(rootEnters).toHaveLength(1);
      expect(rootClicks).toEqual(rootEnters);
      rootChart.dispose();
    }
  });

  it('registers histogram modularly in /core and rejects it until registered', async () => {
    const env = createTestHostEnv(360, 220);
    const registry = createRegistry();
    registry.use([canvas as never]);

    expect(
      () =>
        new InternalCoreChart('#chart', { type: 'histogram', data: [1, 2, 3, 4] }, undefined, {
          registry,
          adapter: env.adapter,
          host: env.host,
        }),
    ).toThrowError(/Unknown series 'histogram'/);

    registry.use([histogram as never]);
    const chart = new InternalCoreChart(
      '#chart',
      { type: 'histogram', id: 'hist', data: [1, 2, 2, 3, 4, 8, 9] },
      undefined,
      { registry, adapter: env.adapter, host: env.host },
    );
    await chart.flush();
    expect(env.rendered()).toBe(true);
    const group = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-hist',
    );
    expect(group?.children.length).toBeGreaterThan(0);
    chart.dispose();
  });

  it('registers stream modularly in /core and rejects it until registered', async () => {
    const env = createTestHostEnv(360, 220);
    const registry = createRegistry();
    registry.use([line as never, canvas as never]);

    expect(
      () =>
        new InternalCoreChart(
          '#chart',
          { type: 'line', data: [1, 2], stream: { maxPoints: 5 } },
          undefined,
          { registry, adapter: env.adapter, host: env.host },
        ),
    ).toThrowError(/Unknown component 'stream'/);

    registry.use([stream as never]);
    const chart = new InternalCoreChart(
      '#chart',
      { type: 'line', id: 's', data: [1, 2], stream: { maxPoints: 3 } },
      undefined,
      { registry, adapter: env.adapter, host: env.host },
    );
    chart.append([3, 4]);
    await chart.flush();
    const group = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-s',
    );
    const circles = group?.children.filter((n) => n.kind === 'circle') ?? [];
    expect(circles).toHaveLength(3);
    chart.dispose();
  });
});
