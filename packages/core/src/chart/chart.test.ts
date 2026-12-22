import * as decimation from '../compile/decimate.js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { HostEnvironment, KeyboardHandlers, PointerHandlers } from '../adapter/dom-host.js';
import type { AdapterInit, GraphicsAdapter, RasterRequest } from '../adapter/graphics-adapter.js';
import type { AriaHostState } from './a11y.js';
import { OrdinateError } from '../diagnostics/errors.js';
import { Chart as BuiltinChart } from '../entries/builtin-chart.js';
import { animate } from '../entries/components.js';
import { BUILTIN_USABLES } from '../entries/default-plugin.js';
import { canvas } from '../entries/renderers.js';
import { bar, line } from '../entries/series.js';
import { createRegistry, type Plugin } from '../registry/registry.js';
import { hitTest } from '../scene/hit-test.js';
import * as spatialIndex from '../scene/spatial-index.js';
import type { ArcNode, CircleNode, GroupNode, RectNode, Scene, SceneNode } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { token } from '../theme/theme.js';
import { Chart, defineOptions } from './chart.js';
import type { TooltipState } from './tooltip.js';

function createFakeEnv(initialWidth = 400, initialHeight = 260) {
  let width = initialWidth;
  let height = initialHeight;
  let lastScene: Scene | null = null;
  let mountedInit: AdapterInit | null = null;
  let renderCount = 0;
  let disposed = false;
  let resizeCb: (() => void) | null = null;
  let pointer: PointerHandlers | null = null;
  let hostDisposed = false;
  const cursors: string[] = [];
  const tooltips: Array<TooltipState | null> = [];
  const blobRequests: RasterRequest[] = [];

  const adapter: GraphicsAdapter = {
    measurer: createApproximateMeasurer(),
    mount(_el, init) {
      mountedInit = init;
    },
    render(scene) {
      lastScene = scene;
      renderCount++;
    },
    resize(w, h) {
      width = w;
      height = h;
    },
    hitTest(x, y) {
      return lastScene ? hitTest(lastScene, x, y) : null;
    },
    async toBlob(req) {
      blobRequests.push(req);
      return new Blob(['fake'], { type: `image/${req.format}` });
    },
    dispose() {
      disposed = true;
    },
  };

  const host: HostEnvironment = {
    element: {} as HTMLElement,
    devicePixelRatio: 2,
    measure: () => ({ width, height }),
    observeResize(cb) {
      resizeCb = cb;
      return () => {
        resizeCb = null;
      };
    },
    bindPointer(handlers) {
      pointer = handlers;
      return () => {
        pointer = null;
      };
    },
    setTooltip(state) {
      tooltips.push(state);
    },
    setCursor(cursor) {
      cursors.push(cursor);
    },
    dispose() {
      hostDisposed = true;
    },
  };

  return {
    adapter,
    host,
    get lastScene() {
      return lastScene;
    },
    get mountedInit() {
      return mountedInit;
    },
    get renderCount() {
      return renderCount;
    },
    get disposed() {
      return disposed;
    },
    get hostDisposed() {
      return hostDisposed;
    },
    cursors,
    tooltips,
    blobRequests,
    setSize(w: number, h: number) {
      width = w;
      height = h;
      resizeCb?.();
    },
    setMeasuredSize(w: number, h: number) {
      width = w;
      height = h;
    },
    get pointer() {
      return pointer;
    },
  };
}

describe('Chart', () => {
  beforeAll(() => {
    Chart.use(BUILTIN_USABLES as never);
  });

  it('reuses prepared rows and tooltip formatting on appearance-only updates', async () => {
    const env = createFakeEnv();
    const readValue = vi.fn(() => 17);
    const format = vi.fn((value: unknown) => String(value));
    const data = [
      {
        category: 'Jan',
        get amount() {
          return readValue();
        },
      },
    ];
    const chart = new BuiltinChart<(typeof data)[number]>(
      '#c',
      {
        type: 'bar',
        id: 'sales',
        data,
        encode: { x: 'category', y: 'amount' },
        axes: { y: { min: 0, max: 100, format } },
        aria: { dataTable: true },
        tooltip: { trigger: 'item' },
        theme: { tokens: { 'accent-1': '#123456' }, palette: ['$accent-1'] },
      },
      undefined,
      env,
    );
    try {
      await chart.flush();
      expect(format).toHaveBeenCalledWith(17);
      readValue.mockClear();
      format.mockClear();
      chart.update({ theme: { tokens: { 'accent-1': '#abcdef' } }, palette: ['#654321'] });
      await chart.flush();
      expect(readValue).not.toHaveBeenCalled();
      expect(format).not.toHaveBeenCalledWith(17);
      const firstBar = () => {
        const group = env.lastScene!.root.children.find(
          (n): n is GroupNode => n.id === 'series-sales' && n.kind === 'group',
        );
        return group!.children[0] as RectNode;
      };
      const bar = firstBar();
      expect(bar.style?.fill).toBe('#654321');
      env.pointer!.onMove(bar.x + bar.width / 2, bar.y + bar.height / 2);
      expect(env.tooltips.at(-1)?.rows?.[0]).toMatchObject({ color: '#654321', value: '17' });
      expect(() => chart.update({ palette: ['$unknown'] })).toThrow(OrdinateError);
      expect(chart.getOption().palette).toEqual(['#654321']);
      chart.update({ palette: null });
      await chart.flush();
      expect(firstBar().style?.fill).toBe('#abcdef');
      readValue.mockReturnValue(30);
      chart.update({ data });
      chart.update({ theme: 'dark' });
      await chart.flush();
      expect(readValue).toHaveBeenCalled();
      const updated = firstBar();
      env.pointer!.onMove(updated.x + updated.width / 2, updated.y + updated.height / 2);
      expect(env.tooltips.at(-1)?.rows?.[0]?.value).toBe('30');
    } finally {
      chart.dispose();
    }
  });

  it('allows disposal from a pointer subscriber during a hover update', async () => {
    const env = createFakeEnv();
    const chart = new BuiltinChart(
      '#c',
      {
        type: 'bar',
        id: 'sales',
        labels: ['Jan'],
        data: [10],
        tooltip: true,
        animation: false,
      },
      undefined,
      env,
    );
    await chart.flush();
    const group = env.lastScene!.root.children.find((n) => n.id === 'series-sales') as GroupNode;
    const rect = group.children[0] as RectNode;
    chart.on('pointerenter', () => chart.dispose());
    env.pointer!.onMove(rect.x + rect.width / 2, rect.y + rect.height / 2);
    expect(env.disposed).toBe(true);
    expect(env.tooltips.at(-1)).toBeNull();
  });

  it('invalidates hit and tooltip geometry when an appearance update discovers a host resize', async () => {
    const env = createFakeEnv();
    const chart = new BuiltinChart(
      '#c',
      {
        type: 'line',
        id: 'series',
        labels: ['A', 'B'],
        data: [1, 2],
        tooltip: { trigger: 'item' },
      },
      { width: 'auto', height: 'auto' },
      env,
    );
    const findLastMarker = (node: SceneNode): CircleNode | undefined => {
      if (node.kind === 'group') {
        for (const child of node.children) {
          const found = findLastMarker(child);
          if (found) return found;
        }
      } else if (node.kind === 'circle' && node.ref?.dataIndex === 1) {
        return node;
      }
      return undefined;
    };

    try {
      await chart.flush();
      const oldMarker = findLastMarker(env.lastScene!.root)!;
      env.setMeasuredSize(800, 260);
      chart.update({ palette: ['#123456'] });
      env.pointer!.onMove(oldMarker.cx, oldMarker.cy);
      expect(env.tooltips.at(-1)).toBeNull();
      await chart.flush();
      expect(env.lastScene?.width).toBe(800);
    } finally {
      chart.dispose();
    }
  });

  it('refreshes axis and pie tooltip swatch colors on appearance updates without reformatting values', async () => {
    const axisEnv = createFakeEnv();
    const valueFormat = vi.fn((value: unknown) => `value:${String(value)}`);
    const axisChart = new BuiltinChart(
      '#c',
      {
        type: 'line',
        id: 'axis-line',
        labels: ['A', 'B'],
        data: [17, 23],
        axes: { y: { min: 0, max: 100, format: valueFormat } },
        tooltip: { trigger: 'axis' },
        palette: ['#123456'],
      },
      undefined,
      axisEnv,
    );
    const firstCircle = (node: SceneNode): CircleNode | undefined => {
      if (node.kind === 'group') {
        for (const child of node.children) {
          const found = firstCircle(child);
          if (found) return found;
        }
      } else if (node.kind === 'circle' && node.ref?.seriesId === 'axis-line') {
        return node;
      }
      return undefined;
    };

    try {
      await axisChart.flush();
      const marker = firstCircle(axisEnv.lastScene!.root)!;
      axisEnv.pointer!.onMove(marker.cx, marker.cy);
      expect(axisEnv.tooltips.at(-1)?.rows?.[0]?.color).toBe('#123456');
      expect(valueFormat).toHaveBeenCalledWith(17);
      valueFormat.mockClear();
      axisChart.update({ palette: ['#abcdef'] });
      await axisChart.flush();
      expect(valueFormat).not.toHaveBeenCalledWith(17);
      expect(valueFormat).not.toHaveBeenCalledWith(23);
      axisEnv.pointer!.onMove(marker.cx, marker.cy);
      expect(axisEnv.tooltips.at(-1)?.rows?.[0]?.color).toBe('#abcdef');
    } finally {
      axisChart.dispose();
    }

    const pieEnv = createFakeEnv();
    const pieChart = new BuiltinChart(
      '#c',
      {
        type: 'pie',
        id: 'pie',
        data: [
          { name: 'A', value: 1 },
          { name: 'B', value: 2 },
        ],
        tooltip: true,
      },
      undefined,
      pieEnv,
    );
    const firstArc = (node: SceneNode): ArcNode | undefined => {
      if (node.kind === 'group') {
        for (const child of node.children) {
          const found = firstArc(child);
          if (found) return found;
        }
      } else if (node.kind === 'arc' && node.ref?.dataIndex === 0) {
        return node;
      }
      return undefined;
    };

    try {
      await pieChart.flush();
      const arc = firstArc(pieEnv.lastScene!.root)!;
      const pointerOnArc = () => {
        const angle = (arc.startAngle + arc.endAngle) / 2;
        const radius = (arc.innerRadius + arc.outerRadius) / 2;
        pieEnv.pointer!.onMove(
          arc.cx + Math.sin(angle) * radius,
          arc.cy - Math.cos(angle) * radius,
        );
      };
      pointerOnArc();
      const oldColor = pieEnv.tooltips.at(-1)?.rows?.[0]?.color;
      pieChart.update({ theme: 'dark' });
      await pieChart.flush();
      const updatedArc = firstArc(pieEnv.lastScene!.root)!;
      pointerOnArc();
      expect(updatedArc.style?.fill).not.toBe(oldColor);
      expect(pieEnv.tooltips.at(-1)?.rows?.[0]?.color).toBe(updatedArc.style?.fill);
    } finally {
      pieChart.dispose();
    }
  });

  it('keeps selection and pending legend visibility when a theme update also remeasures the host', async () => {
    const env = createFakeEnv();
    const chart = new BuiltinChart(
      '#c',
      {
        responsive: false,
        legend: true,
        animation: false,
        interaction: { selection: 'single' },
        series: [
          { type: 'bar', id: 'first', data: [1, 2], states: { selected: { fill: '#abcd00' } } },
          { type: 'bar', id: 'second', data: [3, 4] },
        ],
      },
      undefined,
      env,
    );
    const group = (id: string) =>
      env.lastScene!.root.children.find((n): n is GroupNode => n.kind === 'group' && n.id === id);
    const click = (rect: RectNode) =>
      env.pointer!.onClick(rect.x + rect.width / 2, rect.y + rect.height / 2);
    try {
      await chart.flush();
      click(group('series-first')!.children[1] as RectNode);
      const swatch = (group('legend')!.children[1] as GroupNode).children[0] as RectNode;
      click(swatch);
      chart.update({ theme: 'dark' });
      await chart.flush();
      expect(group('series-second')).toBeUndefined();
      const selected = group('series-first')!.children[1] as RectNode;
      expect(selected.style?.fill).toBe('#abcd00');
      env.setSize(800, 300);
      chart.update({ palette: ['#fed321'] });
      await chart.flush();
      const resized = group('series-first')!.children[1] as RectNode;
      expect(resized.x).toBeGreaterThan(selected.x + 100);
      expect(resized.style?.fill).toBe('#abcd00');
      const onClick = vi.fn();
      chart.on('click', onClick);
      click(resized);
      expect(onClick).toHaveBeenCalledWith(
        expect.objectContaining({ seriesId: 'first', dataIndex: 1 }),
      );
    } finally {
      chart.dispose();
    }
  });

  it('uses registered themes across creation, updates, interactions, and export (#50)', async () => {
    const env = createFakeEnv();
    const chart = new BuiltinChart(
      '#c',
      {
        type: 'bar',
        id: 'values',
        data: [10, 20],
        animation: false,
        states: { hover: { fill: '$accent-2' } },
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();
    Chart.use({
      kind: 'theme',
      id: 'chart-brand',
      definition: {
        tokens: { 'accent-1': '#123456', 'accent-2': '#abcdef', background: '#112233' },
        palette: ['$accent-1'],
      },
    });
    chart.update({ theme: 'chart-brand' });
    await chart.flush();
    expect(env.lastScene!.background).toBe('#112233');
    expect(await chart.export('svg')).toContain('fill="#123456"');
    const series = env.lastScene!.root.children.find(
      (node): node is GroupNode => node.kind === 'group' && node.id === 'series-values',
    );
    const barNode = series!.children.find((node): node is RectNode => node.kind === 'rect')!;
    env.pointer!.onMove(barNode.x + barNode.width / 2, barNode.y + barNode.height / 2);
    await chart.flush();
    expect(await chart.export('svg')).toContain('fill="#abcdef"');
    expect(await chart.export('svg', { fullResolution: true, background: '$accent-1' })).toContain(
      'fill="#123456"',
    );
    expect(() => chart.update({ theme: 'chart-brnd' })).toThrow(/Did you mean 'chart-brand'/);
    expect(chart.getOption().theme).toBe('chart-brand');
    env.pointer!.onLeave();
    chart.update({ theme: 'dark' });
    await chart.flush();
    expect(env.lastScene!.background).toBe('#1e293b');
    chart.dispose();

    const second = createFakeEnv();
    const isolated = createRegistry();
    isolated.use(BUILTIN_USABLES);
    expect(
      () =>
        new Chart('#c', { type: 'bar', data: [1], theme: 'chart-brand' }, undefined, {
          adapter: second.adapter,
          host: second.host,
          registry: isolated,
        }),
    ).toThrow(/Unknown theme/);
    isolated.use({
      kind: 'theme',
      id: 'chart-brand',
      definition: { background: '#998877' },
    });
    const local = new Chart('#c', { type: 'bar', data: [1], theme: 'chart-brand' }, undefined, {
      adapter: second.adapter,
      host: second.host,
      registry: isolated,
    });
    await local.flush();
    expect(second.lastScene!.background).toBe('#998877');
    local.replace({ type: 'bar', data: [2], theme: { background: '#ffffff' } });
    await local.flush();
    expect(second.lastScene!.background).toBe('#ffffff');
    local.dispose();
  });

  it('reserves every built-in ID before any explicit registration', async () => {
    // The suite's beforeAll installs the defaults on Chart. Use a fresh module so a
    // missing reservation cannot be masked by an already registered definition.
    vi.resetModules();
    const { Chart: FreshChart } = await import('./chart.js');
    expect(FreshChart).not.toBe(Chart);
    for (const item of BUILTIN_USABLES) {
      if (!('kind' in item)) throw new Error('Expected a built-in registration');
      const conflict = { ...item, definition: {} };
      expect(() => FreshChart.use(conflict), item.id).toThrow(
        expect.objectContaining({ code: 'duplicate-id' }),
      );
    }
  });

  it('does not poison existing or new charts after a conflicting plugin', async () => {
    const env = createFakeEnv();
    const opts = { type: 'bar', data: [1, 2] } as const;
    const services = { adapter: env.adapter, host: env.host };
    const chart = new BuiltinChart('#chart', opts, undefined, services);
    await chart.flush();
    let installs = 0;
    const extra = { kind: 'theme', id: 'registry-test-theme', definition: {} } as const;
    const plugin: Plugin = {
      id: 'registry-test-plugin',
      install(r) {
        installs++;
        r.register(extra);
      },
    };
    const conflict = { ...bar, definition: {} };
    expect(() => Chart.use([plugin, conflict] as never)).toThrow(OrdinateError);
    // The same plugin identity can be retried, and is not replayed on each instance.
    BuiltinChart.use(plugin as never);
    Chart.use(plugin as never);
    expect(installs).toBe(2);
    chart.update({ data: [2, 3] });
    await chart.flush();
    expect(env.lastScene).not.toBeNull();
    const second = createFakeEnv();
    const lineOpts = { type: 'line', data: [3, 4] } as const;
    const lineServices = { adapter: second.adapter, host: second.host };
    const lineChart = new BuiltinChart('#chart', lineOpts, undefined, lineServices);
    await lineChart.flush();
    expect(second.lastScene).not.toBeNull();
    expect(installs).toBe(2);
    chart.dispose();
    lineChart.dispose();
  });

  it('mounts, renders via scheduler, and emits rendered on flush()', async () => {
    const env = createFakeEnv(480, 300);
    const onRendered = vi.fn();
    const chart = new Chart(
      '#chart',
      { type: 'line', labels: ['Jan', 'Feb', 'Mar'], data: [10, 40, 25], smooth: true },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    chart.on('rendered', onRendered);

    expect(env.mountedInit).toEqual({
      renderer: 'canvas',
      width: 480,
      height: 300,
      devicePixelRatio: 2,
    });
    expect(env.renderCount).toBe(0);

    await chart.flush();
    expect(env.renderCount).toBe(1);
    expect(env.lastScene?.width).toBe(480);
    expect(onRendered).toHaveBeenCalledWith({ revision: 1 });
    chart.dispose();
  });

  it('mounts SVG in CSS pixels without observing backing-store changes', async () => {
    const env = createFakeEnv();
    const observeDpr = vi.fn(() => () => {});
    const chart = new Chart(
      '#chart',
      { type: 'bar', data: [1, 2] },
      { renderer: 'svg' },
      { adapter: env.adapter, host: { ...env.host, observeDpr } },
    );
    await chart.flush();
    expect(env.mountedInit).toMatchObject({ renderer: 'svg', devicePixelRatio: 1 });
    expect(observeDpr).not.toHaveBeenCalled();
    expect(await chart.export('svg')).toContain('viewBox="0 0 400 260"');
    chart.dispose();
  });

  it('applies update() patches atomically, supports null resets, and preserves model on error', async () => {
    const env = createFakeEnv();
    const data = [
      { month: 'Jan', revenue: 100, margin: 0.4 },
      { month: 'Feb', revenue: 200, margin: 0.32 },
    ];
    const opts = defineOptions({
      title: 'Sales',
      data,
      dataKey: 'month',
      axes: { y2: { position: 'right' } },
      series: [
        { id: 'rev', type: 'bar', encode: { x: 'month', y: 'revenue' }, color: token('accent-1') },
        { id: 'margin', type: 'line', encode: { x: 'month', y: 'margin' }, axis: { y: 'y2' } },
      ],
    });
    const chart = new Chart('#c', opts, undefined, { adapter: env.adapter, host: env.host });
    await chart.flush();

    // Update series, reset title with null, append a new series, remove margin
    chart.update({
      title: null,
      series: [
        { id: 'rev', color: token('accent-2') },
        { id: 'margin', remove: true },
        { id: 'extra', type: 'line', data: [5, 10] },
      ],
    });
    await chart.flush();

    const snap = chart.getOption();
    expect('title' in snap).toBe(false);
    expect('series' in snap && snap.series.map((s) => s.id)).toEqual(['rev', 'extra']);

    // Mutating returned snapshot does not affect internal state
    (snap as unknown as Record<string, unknown>)['title'] = 'Mutated';
    expect('title' in chart.getOption()).toBe(false);

    // Invalid patch leaves previous model completely intact (atomic!)
    expect(() =>
      chart.update({
        series: [
          { id: 'rev', remove: true },
          { id: 'extra', remove: true },
        ],
      }),
    ).toThrow(OrdinateError);
    expect(() => chart.update({ series: [{ id: 'unknown', color: 'red' }] })).toThrow(
      OrdinateError,
    );
    expect(() => chart.update({ series: [{ id: 'rev', type: 'line' }] as never })).toThrow(
      OrdinateError,
    );
    const afterBad = chart.getOption();
    expect('series' in afterBad && afterBad.series.map((s) => s.id)).toEqual(['rev', 'extra']);

    chart.dispose();
  });

  it('supports scoped data events, hover enter/leave, handler error isolation, and idempotent unsubscribe', async () => {
    const env = createFakeEnv(400, 260);
    const chart = new Chart(
      '#c',
      {
        data: [
          { month: 'Jan', rev: 100 },
          { month: 'Feb', rev: 200 },
        ],
        dataKey: 'month',
        series: [{ id: 'rev', type: 'bar', encode: { x: 'month', y: 'rev' } }],
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();

    // Unknown scope rejected at registration time with didYouMean
    expect(() => chart.on('click', { series: 'revs' as never }, () => {})).toThrow(
      /Did you mean 'rev'/,
    );
    expect('off' in chart).toBe(false); // Amendment A9: no chart.off()

    // Locate first bar rect center from committed Scene IR
    const findRect = (node: Scene['root']['children'][number]): { x: number; y: number } | null => {
      if (node.kind === 'rect' && node.ref?.seriesId === 'rev' && node.ref.dataIndex === 0) {
        return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
      }
      if (node.kind === 'group') {
        for (const c of node.children) {
          const hit = findRect(c);
          if (hit) return hit;
        }
      }
      return null;
    };
    const pt = findRect(env.lastScene!.root)!;
    expect(pt).not.toBeNull();

    const received: string[] = [];
    chart.on('click', { series: 'rev' }, () => {
      throw new Error('listener bug');
    });
    const off = chart.on('click', { series: 'rev', key: 'Jan' }, (e) => {
      received.push(`${e.seriesId}:${e.key}:${e.value}`);
    });
    const hoverEvents: string[] = [];
    chart.on('pointerenter', (e) => hoverEvents.push(`enter:${e.key}`));
    chart.on('pointerleave', (e) => hoverEvents.push(`leave:${e.key}`));

    env.pointer!.onClick(pt.x, pt.y);
    expect(received).toEqual(['rev:Jan:100']); // survived throwing sibling handler

    off();
    off(); // idempotent
    env.pointer!.onClick(pt.x, pt.y);
    expect(received).toHaveLength(1);

    env.pointer!.onMove(pt.x, pt.y);
    env.pointer!.onMove(pt.x, pt.y); // same mark -> no duplicate enter
    env.pointer!.onLeave();
    expect(hoverEvents).toEqual(['enter:Jan', 'leave:Jan']);

    chart.dispose();
  });

  it('exports vector SVG, delegates raster export, rejects unsupported formats, and handles dispose()', async () => {
    const env = createFakeEnv(400, 260);
    const onResize = vi.fn();
    const chart = new Chart('#c', { type: 'bar', labels: ['A', 'B'], data: [10, 20] }, undefined, {
      adapter: env.adapter,
      host: env.host,
    });
    chart.on('resize', onResize);

    // Export automatically flushes pending initial render
    const svg = await chart.export('svg', { background: '$background' });
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg).toContain('#ffffff');

    const png = await chart.export('png', { scale: 2 });
    expect(png.type).toBe('image/png');
    expect(env.blobRequests[0]).toEqual({ format: 'png', scale: 2 });

    await expect(chart.export('pdf' as never)).rejects.toBeInstanceOf(OrdinateError);

    // Replace & resize
    chart.replace({ type: 'pie', data: [{ name: 'X', value: 10 }] });
    env.setSize(600, 360);
    await chart.flush();
    expect(onResize).toHaveBeenCalledWith({ width: 600, height: 360 });
    expect(env.lastScene?.width).toBe(600);

    // Even a reentrant dispose handler runs exactly once.
    const dispose = vi.fn(() => chart.dispose());
    chart.on('dispose', dispose);
    chart.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
    chart.dispose(); // idempotent
    expect(env.disposed).toBe(true);
    expect(env.hostDisposed).toBe(true);
    expect(() => chart.update({ theme: 'dark' })).toThrow(OrdinateError);
    await expect(chart.flush()).rejects.toBeInstanceOf(OrdinateError);
    await expect(chart.export('svg')).rejects.toBeInstanceOf(OrdinateError);
  });

  it('updates and clears tooltip across hover, leave, update, resize, export, and formatter errors', async () => {
    const env = createFakeEnv(400, 260);
    const errors: Error[] = [];
    const chart = new Chart(
      '#c',
      { type: 'line', id: 's', name: 'Users', labels: ['Jan', 'Feb'], data: [120, 240] },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    chart.on('error', ({ error }) => errors.push(error));
    await chart.flush();

    // Hover in open plot space (axis trigger) -> shows tooltip even without direct mark hit
    env.pointer!.onMove(200, 120);
    expect(env.tooltips.at(-1)?.rows?.[0]?.label).toBe('Users');

    // Leaving chart clears tooltip even when hovered mark was null
    env.pointer!.onLeave();
    expect(env.tooltips.at(-1)).toBeNull();

    // Exported SVG never contains tooltip chrome
    env.pointer!.onMove(200, 120);
    const svg = await chart.export('svg');
    expect(svg).not.toContain('Users');

    // Disabling tooltip via update() hides immediately and suppresses future moves
    chart.update({ tooltip: false });
    expect(env.tooltips.at(-1)).toBeNull();
    await chart.flush();
    env.pointer!.onMove(200, 120);
    expect(env.tooltips.at(-1)).toBeNull();

    // Throwing formatter emits error event and hides tooltip
    chart.update({
      tooltip: {
        enabled: true,
        formatter: () => {
          throw new Error('bad format');
        },
      },
    });
    await chart.flush();
    env.pointer!.onMove(200, 120);
    expect(env.tooltips.at(-1)).toBeNull();
    expect(errors.map((e) => e.message)).toEqual(['bad format']);

    chart.dispose();
  });

  it('toggles cartesian and pie legend items interactively, updates pie tooltip shares, and resets on replace()', async () => {
    const legendSwatchCenter = (scene: Scene, idx: number): { x: number; y: number } => {
      const group = scene.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'legend',
      )!;
      const item = group.children[idx] as GroupNode;
      const swatch = item.children.find((c): c is RectNode => c.kind === 'rect')!;
      return { x: swatch.x + swatch.width / 2, y: swatch.y + swatch.height / 2 };
    };
    const countRef = (node: SceneNode, seriesId?: string): number => {
      if (node.kind === 'group')
        return node.children.reduce((s, c) => s + countRef(c, seriesId), 0);
      if (!node.ref) return 0;
      return seriesId === undefined || node.ref.seriesId === seriesId ? 1 : 0;
    };

    const env = createFakeEnv(440, 280);
    const onClick = vi.fn();
    const chart = new Chart<never, never, string>(
      '#c',
      {
        labels: ['Q1', 'Q2'],
        series: [
          { id: 'y25', name: '2025', type: 'bar', data: [40, 60] },
          { id: 'y26', name: '2026', type: 'bar', data: [120, 200] },
        ],
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    chart.on('click', onClick);
    await chart.flush();

    const item1 = legendSwatchCenter(env.lastScene!, 1);
    env.pointer!.onMove(item1.x, item1.y);
    expect(env.cursors.at(-1)).toBe('pointer');

    // Click '2026' -> hides y26, does not emit data click, does not pollute getOption()
    env.pointer!.onClick(item1.x, item1.y);
    await chart.flush();
    expect(onClick).not.toHaveBeenCalled();
    expect(countRef(env.lastScene!.root, 'y26')).toBe(0);
    expect(countRef(env.lastScene!.root, 'y25')).toBe(2);
    expect('hidden' in chart.getOption()).toBe(false);

    // Clicking again restores y26
    env.pointer!.onClick(item1.x, item1.y);
    await chart.flush();
    expect(countRef(env.lastScene!.root, 'y26')).toBe(2);

    // Invalid patch on a hidden series is still rejected atomically without altering hidden state
    env.pointer!.onClick(item1.x, item1.y);
    await chart.flush();
    expect(countRef(env.lastScene!.root, 'y26')).toBe(0);
    expect(() =>
      chart.update({ series: [{ id: 'y26', data: ['bad' as unknown as number, 20] }] }),
    ).toThrow(OrdinateError);
    expect(countRef(env.lastScene!.root, 'y26')).toBe(0);

    // Remove & re-add y26 -> pruned so new y26 starts visible
    chart.update({ series: [{ id: 'y26', remove: true }] });
    await chart.flush();
    chart.update({ series: [{ id: 'y26', name: '2026', type: 'bar', data: [10, 20] }] });
    await chart.flush();
    expect(countRef(env.lastScene!.root, 'y26')).toBe(2);

    // legend.interactive: false ignores clicks
    chart.update({ legend: { interactive: false } });
    await chart.flush();
    const disabledItem = legendSwatchCenter(env.lastScene!, 0);
    env.pointer!.onClick(disabledItem.x, disabledItem.y);
    await chart.flush();
    expect(countRef(env.lastScene!.root, 'y25')).toBe(2);

    // Pie slice toggling resets on replace() and updates tooltip share % to visible total
    chart.replace({
      type: 'pie',
      id: 'dev',
      data: [
        { name: 'Desktop', value: 48 },
        { name: 'Mobile', value: 36 },
        { name: 'Tablet', value: 16 },
      ],
    });
    await chart.flush();
    const deskLegend = legendSwatchCenter(env.lastScene!, 0);
    env.pointer!.onClick(deskLegend.x, deskLegend.y);
    await chart.flush();
    expect(countRef(env.lastScene!.root)).toBe(2);
    // Hover on the right side of the ring (now Mobile = 36 / 52 = 69.2%)
    const mobilePt = { x: 260, y: 155 };
    env.pointer!.onMove(mobilePt.x, mobilePt.y);
    expect(env.tooltips.at(-1)?.rows?.[0]?.value).toBe('36 (69.2%)');

    // replace() clears transient hidden state
    chart.replace({
      type: 'pie',
      id: 'dev',
      data: [
        { name: 'Desktop', value: 48 },
        { name: 'Mobile', value: 36 },
        { name: 'Tablet', value: 16 },
      ],
    });
    await chart.flush();
    expect(countRef(env.lastScene!.root)).toBe(3);

    chart.dispose();
  });

  it('materializes each candidate row once with a surviving hidden legend ID (#55)', async () => {
    const env = createFakeEnv(440, 280);
    const ariaStates: Array<AriaHostState | null> = [];
    const host: HostEnvironment = {
      ...env.host,
      setAria(state) {
        ariaStates.push(state);
      },
    };
    let reads = 0;
    const records = (y: number) => [
      {
        id: 'a',
        x: 'A',
        y,
        get probe() {
          reads++;
          return true;
        },
      },
      {
        id: 'b',
        x: 'B',
        y: y * 2,
        get probe() {
          reads++;
          return true;
        },
      },
    ];
    const low = records(10);
    const high = records(100);
    const chart = new Chart<(typeof low)[number]>(
      '#c',
      {
        animation: false,
        aria: { dataTable: true },
        tooltip: { trigger: 'item' },
        legend: { enabled: true },
        series: [
          {
            id: 'low',
            type: 'bar',
            data: low,
            dataKey: 'id',
            encode: { x: 'x', y: 'y' },
            stack: 'total',
          },
          {
            id: 'high',
            type: 'bar',
            data: high,
            dataKey: 'id',
            encode: { x: 'x', y: 'y' },
            stack: 'total',
          },
        ],
      },
      undefined,
      { adapter: env.adapter, host },
    );
    const group = (id: string) =>
      env.lastScene!.root.children.find((n): n is GroupNode => n.kind === 'group' && n.id === id);
    const toggle = () => {
      const item = group('legend')!.children[1] as GroupNode;
      const swatch = item.children.find((n): n is RectNode => n.kind === 'rect')!;
      env.pointer!.onClick(swatch.x + swatch.width / 2, swatch.y + swatch.height / 2);
    };
    await chart.flush();
    reads = 0;
    chart.update({ title: { text: 'Visible' } });
    expect(reads).toBe(4);
    await chart.flush();
    toggle();
    await chart.flush();
    expect(group('series-high')).toBeUndefined();
    reads = 0;
    low[0]!.y = 25;
    chart.update({ title: { text: 'Hidden' } });
    expect(reads).toBe(4);
    await chart.flush();
    expect(group('series-high')).toBeUndefined();
    const bar = group('series-low')!.children.find(
      (node): node is RectNode => node.kind === 'rect' && node.ref?.key === 'a',
    )!;
    env.pointer!.onMove(bar.x + bar.width / 2, bar.y + bar.height / 2);
    expect(env.tooltips.at(-1)?.rows?.[0]?.value).toBe('25');
    expect(ariaStates.at(-1)?.dataTable?.rows).toEqual([
      ['low', 'A', '25'],
      ['low', 'B', '20'],
    ]);
    const previous = chart.getOption();
    const scene = env.lastScene;
    expect(() =>
      chart.update({
        series: [{ id: 'high', data: [{ ...high[0]!, y: 'bad' as unknown as number }] }],
      }),
    ).toThrow(OrdinateError);
    expect(chart.getOption()).toEqual(previous);
    expect(env.lastScene).toBe(scene);
    chart.update({ series: [{ id: 'low', data: [...low].reverse() }] });
    await chart.flush();
    expect(group('series-high')).toBeUndefined();
    expect(group('series-low')!.children.map((node) => node.ref?.key)).toEqual(['b', 'a']);
    toggle();
    await chart.flush();
    expect(group('series-high')).toBeDefined();
    chart.dispose();
  });

  it('toggles numeric and string pie keys independently across a reorder', async () => {
    const env = createFakeEnv();
    const data = [
      { id: 1, name: 'Numeric', value: 2 },
      { id: '1', name: 'String', value: 3 },
    ];
    const chart = new Chart<(typeof data)[number]>(
      '#c',
      { type: 'pie', id: 'p', data, dataKey: 'id', encode: { name: 'name', value: 'value' } },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    const children = (id: string) =>
      env.lastScene!.root.children.find((n): n is GroupNode => n.kind === 'group' && n.id === id)
        ?.children ?? [];
    try {
      await chart.flush();
      const item = children('legend')[0] as GroupNode;
      const swatch = item.children[0] as RectNode;
      env.pointer!.onClick(swatch.x + 5, swatch.y + 5);
      await chart.flush();
      expect(children('series-p').map((node) => node.ref?.key)).toEqual(['1']);
      chart.update({ data: [...data].reverse() });
      await chart.flush();
      expect(children('legend').map((node) => node.style?.opacity)).toEqual([undefined, 0.4]);
      expect(children('series-p').map((node) => node.ref?.key)).toEqual(['1']);
    } finally {
      chart.dispose();
    }
  });

  it('keeps a pie legend item independent of a Cartesian series with the same ID', async () => {
    const env = createFakeEnv();
    const ariaStates: Array<AriaHostState | null> = [];
    const barId = 'slice:["p",0]';
    const pie = {
      type: 'pie' as const,
      id: 'p',
      color: '#123456',
      data: [
        { name: 'A', value: 1 },
        { name: 'B', value: 1 },
      ],
    };
    const chart = new Chart(
      '#c',
      {
        animation: false,
        aria: { dataTable: true },
        legend: { enabled: true },
        series: [pie, { type: 'bar', id: barId, color: '#abcdef', data: [7, 8] }],
      },
      undefined,
      { adapter: env.adapter, host: { ...env.host, setAria: (state) => ariaStates.push(state) } },
    );
    const children = (id: string) =>
      env.lastScene!.root.children.find((n): n is GroupNode => n.kind === 'group' && n.id === id)
        ?.children ?? [];
    const swatch = () => (children('legend')[0] as GroupNode).children[0] as RectNode;
    const toggle = async () => {
      const rect = swatch();
      env.pointer!.onClick(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await chart.flush();
    };
    try {
      await chart.flush();
      await toggle();
      expect(children(`series-${barId}`)).toHaveLength(2);
      expect(children('series-p').map((node) => node.ref?.dataIndex)).toEqual([1]);
      expect(swatch().style?.fill).toBe(pie.color);
      const rows = ariaStates.at(-1)!.dataTable!.rows;
      expect(rows[0]).toEqual(['p', 'B', '1 (100%)']);
      expect(rows.slice(1).map((row) => row[0])).toEqual([barId, barId]);

      chart.update({ series: [{ id: 'p', remove: true }] });
      await chart.flush();
      expect(children(`series-${barId}`)).toHaveLength(2);
      chart.update({ series: [pie] });
      // The Cartesian swatch is still on screen until the queued update renders.
      await toggle();
      expect(children(`series-${barId}`)).toHaveLength(0);
      expect(children('series-p')).toHaveLength(2);
      expect(children('legend')[0]?.style?.opacity).toBeUndefined();
    } finally {
      chart.dispose();
    }
  });

  it('toggles qualified legend slices across multiple pie series (#51)', async () => {
    const env = createFakeEnv(440, 280);
    const chart = new Chart<{ id: string; name: string; value: number }>(
      '#c',
      {
        legend: { enabled: true },
        series: [
          {
            id: 'a',
            type: 'pie',
            color: '#123456',
            data: [
              { id: 'same', name: 'Shared', value: 10 },
              { id: 'other', name: 'A', value: 20 },
            ],
            dataKey: 'id',
            encode: { name: 'name', value: 'value' },
          },
          {
            id: 'b',
            type: 'pie',
            color: '#abcdef',
            data: [
              { id: 'same', name: 'Shared', value: 30 },
              { id: 'other', name: 'B', value: 40 },
            ],
            dataKey: 'id',
            encode: { name: 'name', value: 'value' },
          },
        ],
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    const group = (id: string) =>
      env.lastScene!.root.children.find((n): n is GroupNode => n.kind === 'group' && n.id === id);
    const legendItems = () => group('legend')!.children as readonly GroupNode[];
    const keys = (id: string) => group(`series-${id}`)?.children.map((n) => n.ref?.key) ?? [];
    await chart.flush();
    const labels = legendItems().map((item) => item.children.find((n) => n.kind === 'text')?.text);
    expect(labels).toEqual(['Shared', 'A', 'Shared', 'B']);
    expect(legendItems().map((item) => item.children[0]?.style?.fill)).toEqual([
      '#123456',
      '#123456',
      '#abcdef',
      '#abcdef',
    ]);
    const swatch = legendItems()[2]!.children[0] as RectNode;
    env.pointer!.onClick(swatch.x + swatch.width / 2, swatch.y + swatch.height / 2);
    await chart.flush();
    expect(keys('a')).toEqual(['same', 'other']);
    expect(keys('b')).toEqual(['other']);
    expect(legendItems()[2]?.style?.opacity).toBe(0.4);
    expect(legendItems()[0]?.style?.opacity).toBeUndefined();

    chart.update({
      title: { text: 'Reordered' },
      series: [
        {
          id: 'b',
          data: [
            { id: 'other', name: 'B', value: 40 },
            { id: 'same', name: 'Shared', value: 30 },
          ],
        },
      ],
    });
    await chart.flush();
    expect(keys('b')).toEqual(['other']);
    expect(legendItems()[3]?.style?.opacity).toBe(0.4);

    chart.update({ series: [{ id: 'b', data: [{ id: 'other', name: 'B', value: 40 }] }] });
    await chart.flush();
    chart.update({
      series: [
        {
          id: 'b',
          data: [
            { id: 'same', name: 'Shared', value: 30 },
            { id: 'other', name: 'B', value: 40 },
          ],
        },
      ],
    });
    await chart.flush();
    expect(keys('b')).toEqual(['same', 'other']);
    chart.dispose();
  });

  it('animates frames with rAF, exports target scene mid-flight, respects reducedMotion, skips animation on resize, and cancels on dispose()', async () => {
    const env = createFakeEnv(400, 260);
    let clock = 0;
    let reduced = false;
    let pendingFrame: ((ts: number) => void) | null = null;
    const cancelSpy = vi.fn();
    const animatedHost: HostEnvironment = {
      ...env.host,
      now: () => clock,
      prefersReducedMotion: () => reduced,
      requestFrame: (cb) => {
        pendingFrame = cb;
        return () => {
          cancelSpy();
          if (pendingFrame === cb) pendingFrame = null;
        };
      },
    };

    const barHeight = (s: Scene): number => {
      const grp = s.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'series-b',
      )!;
      return (grp.children[0] as RectNode).height;
    };

    const chart = new Chart(
      '#c',
      {
        type: 'bar',
        id: 'b',
        labels: ['Jan'],
        data: [100],
        animation: { duration: 200, easing: 'linear' },
      },
      undefined,
      { adapter: env.adapter, host: animatedHost },
    );

    const tick = (t: number): void => {
      clock = t;
      const fn = pendingFrame;
      pendingFrame = null;
      fn?.(t);
    };

    // flush() resolves immediately on commit without waiting for animation completion (api-spec.md §3)
    await chart.flush();
    expect(pendingFrame).not.toBeNull();
    expect(barHeight(env.lastScene!)).toBe(0);

    // Mid-flight export('png') and export('svg') must export the FINAL target scene, not height 0!
    tick(100);
    const midH = barHeight(env.lastScene!);
    expect(midH).toBeGreaterThan(0);

    await chart.export('png', { scale: 2 });
    const exportedTarget = env.blobRequests[0]!.scene!;
    expect(exportedTarget).toBeDefined();
    expect(barHeight(exportedTarget)).toBeCloseTo(midH * 2, 1);

    const svg = await chart.export('svg');
    expect(svg).toContain(
      `height="${String(Math.round(barHeight(exportedTarget) * 1000) / 1000)}"`,
    );

    // Finish enter animation
    tick(200);
    expect(pendingFrame).toBeNull();
    expect(barHeight(env.lastScene!)).toBeCloseTo(barHeight(exportedTarget), 1);

    // Resize snaps immediately without starting a frame loop
    env.setSize(500, 300);
    await chart.flush();
    expect(pendingFrame).toBeNull();

    // System reduced motion skips animation unless reducedMotion: 'never'
    reduced = true;
    chart.update({ data: [200] });
    await chart.flush();
    expect(pendingFrame).toBeNull();

    chart.update({ data: [50], animation: { duration: 200, reducedMotion: 'never' } });
    await chart.flush();
    expect(pendingFrame).not.toBeNull();

    // dispose() cancels pending animation frame
    chart.dispose();
    expect(cancelSpy).toHaveBeenCalled();
    expect(pendingFrame).toBeNull();
  });

  it('rejects an incompatible bar value axis before committing an update', async () => {
    const env = createFakeEnv();
    const chart = new Chart('#c', { type: 'bar', data: [1, 2] }, undefined, env);
    try {
      await chart.flush();
      const scene = env.lastScene;
      expect(() => chart.update({ axes: { y: { type: 'category' } } })).toThrowError(
        expect.objectContaining({ code: 'invalid-option', path: 'axes.y.type' }),
      );
      await chart.flush();
      expect(env.lastScene).toBe(scene);
      expect(chart.getOption().axes).toBeUndefined();
    } finally {
      chart.dispose();
    }
  });

  it('rejects unknown color tokens, log axes, and invalid locales synchronously without mutating state', async () => {
    const env = createFakeEnv(400, 260);
    expect(
      () =>
        new Chart(
          '#c',
          { series: [{ id: 'a', type: 'line', data: [1, 2], color: '$missing' }] },
          undefined,
          { adapter: env.adapter, host: env.host },
        ),
    ).toThrow(OrdinateError);

    const chart = new Chart(
      '#c',
      { series: [{ id: 'a', type: 'line', data: [1, 2], color: '$accent-1' }] },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();

    expect(() => chart.update({ series: [{ id: 'a', color: '$typo' }] })).toThrow(OrdinateError);
    expect(() =>
      chart.update({ axes: { y: { grid: { style: { stroke: '$bad-grid' } } } } }),
    ).toThrow(OrdinateError);
    expect(() => chart.update({ axes: { y: { type: 'log', min: 0 } } })).toThrow(OrdinateError);
    expect(() => chart.update({ locale: 'invalid_locale!!!' })).toThrow(OrdinateError);

    // Previous model stays intact and flush() remains healthy.
    const snap = chart.getOption();
    expect('series' in snap && snap.series[0]?.color).toBe('$accent-1');
    expect(snap.axes).toBeUndefined();
    expect(snap.locale).toBeUndefined();
    await expect(chart.flush()).resolves.toBeUndefined();

    // Shorthand curve toggle via null reset succeeds end-to-end
    const shorthand = new Chart(
      '#c',
      { type: 'line', id: 'mau', labels: ['Jan', 'Feb'], data: [10, 20], smooth: true },
      undefined,
      { adapter: createFakeEnv().adapter, host: createFakeEnv().host },
    );
    await shorthand.flush();
    shorthand.update({ series: [{ id: 'mau', smooth: null, step: 'after' }] });
    await shorthand.flush();
    expect(shorthand.getOption()).toMatchObject({ type: 'line', step: 'after' });
    expect('smooth' in shorthand.getOption()).toBe(false);

    chart.dispose();
    shorthand.dispose();
  });

  it('syncs ResizeObserver lifecycle and auto-size across update() and replace()', async () => {
    let observed = 0;
    let disconnected = 0;
    let hostW = 400;
    let hostH = 0;
    const resized: Array<[number, number]> = [];
    const base = createFakeEnv(400, 200);
    const host: HostEnvironment = {
      ...base.host,
      measure: (aspectRatio = 2, minHeight = 0) => ({
        width: hostW,
        height: hostH > 0 ? hostH : Math.max(minHeight, Math.round(hostW / aspectRatio)),
      }),
      observeResize: () => {
        observed++;
        return () => {
          disconnected++;
        };
      },
    };
    const adapter: GraphicsAdapter = {
      ...base.adapter,
      resize(w, h) {
        resized.push([w, h]);
      },
    };

    const chart = new Chart(
      '#c',
      { type: 'bar', data: [1, 2], responsive: { aspectRatio: 2 } },
      undefined,
      { adapter, host },
    );
    expect(observed).toBe(1);
    expect(disconnected).toBe(0);

    // Disable responsive disconnects observer
    chart.update({ responsive: false });
    expect(disconnected).toBe(1);

    // Re-enable with new aspectRatio re-attaches observer and updates auto height
    chart.update({ responsive: { aspectRatio: 4, minHeight: 0 } });
    expect(observed).toBe(2);
    expect(resized.at(-1)).toEqual([400, 100]);

    // replace() with responsive: false disconnects observer again
    hostW = 400;
    hostH = 100;
    chart.replace({ type: 'bar', data: [3, 4], responsive: false });
    expect(disconnected).toBe(2);
    chart.dispose();
  });

  it('supports series states, single/multiple selection with dataKey stability, and atomic states token errors', async () => {
    const findBars = (scene: Scene | null): RectNode[] => {
      const out: RectNode[] = [];
      const walk = (node: SceneNode) => {
        if (node.kind === 'group') node.children.forEach(walk);
        else if (node.kind === 'rect' && node.ref) out.push(node);
      };
      if (scene) walk(scene.root);
      return out;
    };

    const env = createFakeEnv(400, 260);
    let pointer: PointerHandlers | null = null;
    const host: HostEnvironment = {
      ...env.host,
      bindPointer(h) {
        pointer = h;
        return () => {
          pointer = null;
        };
      },
    };
    const chart = new Chart(
      '#c',
      {
        data: [
          { id: 'jan', rev: 100 },
          { id: 'feb', rev: 200 },
          { id: 'mar', rev: 150 },
        ],
        dataKey: 'id',
        interaction: { hover: true, selection: 'single' },
        series: [
          {
            id: 'rev',
            type: 'bar',
            encode: { x: 'id', y: 'rev' },
            color: '#6366f1',
            states: {
              hover: { fill: '#14b8a6' },
              selected: { fill: '#f59e0b' },
              dimmed: { opacity: 0.3 },
            },
          },
        ],
      },
      undefined,
      { adapter: env.adapter, host },
    );
    await chart.flush();

    // Bad token in states fails synchronously without mutating raw options
    expect(() =>
      chart.update({ series: [{ id: 'rev', states: { hover: { fill: '$unknown' } } }] }),
    ).toThrow(OrdinateError);

    const bars0 = findBars(env.lastScene);
    const center = (r: RectNode): [number, number] => [r.x + r.width / 2, r.y + r.height / 2];

    // Hover first bar -> applies hover fill and dims siblings
    pointer!.onMove(...center(bars0[0]!));
    await chart.flush();
    const afterHover = findBars(env.lastScene);
    expect(afterHover[0]?.style?.fill).toBe('#14b8a6');
    expect(afterHover[1]?.style?.opacity).toBe(0.3);

    // Leave clears hover
    pointer!.onLeave();
    await chart.flush();
    expect(findBars(env.lastScene)[0]?.style?.fill).toBe('#6366f1');

    // Single selection: click bar 0 -> select; click bar 1 -> switches; click bar 1 -> toggles off
    pointer!.onClick(...center(bars0[0]!));
    await chart.flush();
    expect(findBars(env.lastScene)[0]?.style?.fill).toBe('#f59e0b');
    expect(findBars(env.lastScene)[1]?.style?.opacity).toBe(0.3);
    // Transient selection never leaks into getOption()
    expect('selected' in chart.getOption()).toBe(false);

    pointer!.onClick(...center(bars0[1]!));
    await chart.flush();
    expect(findBars(env.lastScene)[0]?.style?.opacity).toBe(0.3);
    expect(findBars(env.lastScene)[1]?.style?.fill).toBe('#f59e0b');

    // Reordering rows preserves selection by dataKey ('feb' moves to index 0)
    chart.update({
      data: [
        { id: 'feb', rev: 220 },
        { id: 'jan', rev: 110 },
        { id: 'mar', rev: 160 },
      ],
    });
    await chart.flush();
    const reordered = findBars(env.lastScene);
    expect(reordered[0]?.style?.fill).toBe('#f59e0b');
    expect(reordered[1]?.style?.opacity).toBe(0.3);

    // Switch to multiple selection, add index 2 ('mar'), then clear by clicking empty corner
    chart.update({ interaction: { selection: 'multiple' } });
    await chart.flush();
    pointer!.onClick(...center(findBars(env.lastScene)[2]!));
    await chart.flush();
    const multi = findBars(env.lastScene);
    expect(multi[0]?.style?.fill).toBe('#f59e0b');
    expect(multi[2]?.style?.fill).toBe('#f59e0b');
    expect(multi[1]?.style?.opacity).toBe(0.3);

    // Downgrading multiple -> single retains the most recently selected item ('mar')
    chart.update({ interaction: { selection: 'single' } });
    await chart.flush();
    const downgraded = findBars(env.lastScene);
    expect(downgraded[0]?.style?.opacity).toBe(0.3);
    expect(downgraded[2]?.style?.fill).toBe('#f59e0b');

    // Background click clears selection
    pointer!.onClick(1, 1);
    await chart.flush();
    expect(findBars(env.lastScene).every((b) => b.style?.fill === '#6366f1')).toBe(true);

    chart.dispose();
  });

  it('wires ARIA updates, keyboard traversal/activation, and document.fonts.ready cache invalidation', async () => {
    const base = createFakeEnv(400, 240);
    const ariaStates: Array<AriaHostState | null> = [];
    let kb: KeyboardHandlers | null = null;
    let kbBinds = 0;
    let kbUnbinds = 0;
    let triggerFonts: (() => void) | null = null;
    const clearSpy = vi.fn();

    const adapter: GraphicsAdapter = {
      ...base.adapter,
      measurer: Object.assign(createApproximateMeasurer(), { clear: clearSpy }),
    };
    const host: HostEnvironment = {
      ...base.host,
      setAria(state) {
        ariaStates.push(state);
      },
      bindKeyboard(handlers) {
        kb = handlers;
        kbBinds++;
        return () => {
          kb = null;
          kbUnbinds++;
        };
      },
      onFontsReady(cb) {
        triggerFonts = cb;
        return () => {
          triggerFonts = null;
        };
      },
    };

    const clicks: Array<string | number> = [];
    const chart = new Chart(
      '#c',
      {
        title: 'Revenue',
        type: 'bar',
        id: 'rev',
        labels: ['Jan', 'Feb', 'Mar'],
        data: [10, 20, 30],
        interaction: { selection: 'single' },
        aria: { keyboard: true, dataTable: true },
      },
      undefined,
      { adapter, host },
    );
    chart.on('click', (e) => clicks.push(e.key));
    await chart.flush();

    expect(kbBinds).toBe(1);
    expect(ariaStates.at(-1)).toMatchObject({ role: 'region', label: 'Revenue', focusable: true });
    expect(ariaStates.at(-1)?.dataTable?.rows).toHaveLength(3);

    // ArrowRight -> item 0, End -> item 2, Enter -> selects item 2 & emits click, Escape -> clears
    const preventDefault = vi.fn();
    kb!.onKey('ArrowRight', { preventDefault } as unknown as Event);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(ariaStates.at(-1)?.announcement).toBe('Jan: 10 (1 of 3)');

    kb!.onKey('End', { preventDefault } as unknown as Event);
    expect(ariaStates.at(-1)?.announcement).toBe('Mar: 30 (3 of 3)');

    kb!.onKey('Enter', { preventDefault } as unknown as Event);
    expect(clicks).toEqual([2]);
    expect(ariaStates.at(-1)?.announcement).toBe('Mar: 30, selected (3 of 3)');

    kb!.onKey('Escape');
    expect(ariaStates.at(-1)?.announcement).toBe('');

    // Font reload clears measurer cache and re-renders without mutating user options
    const rendersBefore = base.renderCount;
    const snapBefore = chart.getOption();
    triggerFonts!();
    await chart.flush();
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(base.renderCount).toBe(rendersBefore + 1);
    expect(chart.getOption()).toEqual(snapBefore);

    // Disabling aria dynamically unbinds keyboard listener and clears host ARIA
    chart.update({ aria: false });
    await chart.flush();
    expect(kbUnbinds).toBe(1);
    expect(ariaStates.at(-1)).toBeNull();

    chart.dispose();
    expect(triggerFonts).toBeNull();
  });

  it('refreshes Canvas backing DPR on observeDpr and resize(), respects explicit overrides, and cleans up (#27)', async () => {
    const makeDprEnv = (initialDpr = 1) => {
      const base = createFakeEnv(400, 240);
      let dpr = initialDpr;
      let dprCb: (() => void) | null = null;
      const resizes: Array<{ w: number; h: number; dpr: number | undefined }> = [];
      const adapter: GraphicsAdapter = {
        ...base.adapter,
        resize(w, h, nextDpr) {
          resizes.push({ w, h, dpr: nextDpr });
          base.adapter.resize(w, h, nextDpr);
        },
      };
      const host: HostEnvironment = {
        ...base.host,
        get devicePixelRatio() {
          return dpr;
        },
        observeDpr(cb) {
          dprCb = cb;
          return () => {
            dprCb = null;
          };
        },
      };
      return {
        base,
        adapter,
        host,
        resizes,
        setDpr(next: number, notify = true) {
          dpr = next;
          if (notify) dprCb?.();
        },
        hasDprListener: () => dprCb !== null,
      };
    };

    const env = makeDprEnv(1);
    const chart = new Chart(
      '#c',
      { type: 'bar', id: 's', labels: ['A', 'B'], data: [10, 20] },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();
    expect(env.base.mountedInit?.devicePixelRatio).toBe(1);
    expect(env.hasDprListener()).toBe(true);

    // Automatic DPR increase 1 -> 2 and decrease 2 -> 1.25 without container resizing
    env.setDpr(2, true);
    expect(env.resizes.at(-1)).toEqual({ w: 400, h: 240, dpr: 2 });
    env.setDpr(1.25, true);
    expect(env.resizes.at(-1)).toEqual({ w: 400, h: 240, dpr: 1.25 });

    // Silent DPR change picked up by explicit chart.resize() (Issue #27 reproduction)
    env.setDpr(3, false);
    chart.resize();
    await chart.flush();
    expect(env.resizes.at(-1)).toEqual({ w: 400, h: 240, dpr: 3 });

    // CSS-coordinate hit testing stays aligned with logical 400x240 scene
    const rect = env.base.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-s',
    )!.children[0] as RectNode;
    const clicks: number[] = [];
    chart.on('click', (e) => clicks.push(e.dataIndex));
    env.adapter.hitTest(rect.x + rect.width / 2, rect.y + rect.height / 2);
    expect(
      env.adapter.hitTest(rect.x + rect.width / 2, rect.y + rect.height / 2)?.ref.dataIndex,
    ).toBe(0);

    chart.dispose();
    expect(env.hasDprListener()).toBe(false);

    // Explicit devicePixelRatio override ignores host DPR changes
    const fixedEnv = makeDprEnv(1);
    const fixed = new Chart(
      '#c',
      { type: 'bar', data: [10, 20] },
      { devicePixelRatio: 2 },
      { adapter: fixedEnv.adapter, host: fixedEnv.host },
    );
    await fixed.flush();
    expect(fixedEnv.base.mountedInit?.devicePixelRatio).toBe(2);
    expect(fixedEnv.hasDprListener()).toBe(false);
    fixedEnv.setDpr(3, false);
    fixed.resize();
    await fixed.flush();
    expect(fixedEnv.resizes.at(-1)).toEqual({ w: 400, h: 240, dpr: 2 });
    fixed.dispose();
  });

  it('animates keyed record reordering by dataKey without morphing bar heights and preserves event indices (#28)', async () => {
    const base = createFakeEnv(400, 260);
    let now = 0;
    let frameCb: ((ts: number) => void) | null = null;
    const frames: Scene[] = [];
    const adapter: GraphicsAdapter = {
      ...base.adapter,
      render(s) {
        frames.push(s);
        base.adapter.render(s);
      },
    };
    const host: HostEnvironment = {
      ...base.host,
      now: () => now,
      requestFrame(cb) {
        frameCb = cb;
        return () => {
          if (frameCb === cb) frameCb = null;
        };
      },
    };

    const chart = new Chart(
      '#c',
      {
        dataKey: 'id',
        data: [
          { id: 'A', label: 'Alpha', value: 10 },
          { id: 'B', label: 'Beta', value: 90 },
        ],
        animation: { duration: 200, easing: 'linear' },
        series: [{ id: 'bars', type: 'bar', encode: { x: 'label', y: 'value' } }],
      },
      undefined,
      { adapter, host },
    );
    await chart.flush();
    now = 200;
    frameCb!(200);

    const settledRects = (s: Scene) =>
      s.root.children.find((n): n is GroupNode => n.kind === 'group' && n.id === 'series-bars')!
        .children as RectNode[];
    const initial = settledRects(frames.at(-1)!);
    const hA = initial[0]!.height;
    const hB = initial[1]!.height;
    expect(hB).toBeGreaterThan(hA * 4);

    // Reverse records without changing values -> mid-transition heights stay constant
    chart.update({
      data: [
        { id: 'B', label: 'Beta', value: 90 },
        { id: 'A', label: 'Alpha', value: 10 },
      ],
    });
    await chart.flush();
    now = 300; // 100ms into 200ms update
    frameCb!(300);
    const mid = settledRects(frames.at(-1)!);
    expect(mid[0]!.height).toBeCloseTo(hB, 3);
    expect(mid[1]!.height).toBeCloseTo(hA, 3);

    now = 400; // finish update
    frameCb!(400);
    const final = settledRects(frames.at(-1)!);
    expect(final[0]!.ref).toEqual({ seriesId: 'bars', dataIndex: 0, key: 'B' });
    expect(final[1]!.ref).toEqual({ seriesId: 'bars', dataIndex: 1, key: 'A' });

    // Hit testing and click payload report updated positional dataIndex (0 for 'B', 1 for 'A')
    const events: Array<{ dataIndex: number; key: string | number }> = [];
    chart.on('click', (e) => events.push({ dataIndex: e.dataIndex, key: e.key }));
    const hitB = adapter.hitTest(
      final[0]!.x + final[0]!.width / 2,
      final[0]!.y + final[0]!.height / 2,
    );
    expect(hitB?.ref).toEqual({ seriesId: 'bars', dataIndex: 0, key: 'B' });

    // Duplicate or missing dataKey in update() throws atomically without corrupting chart state
    expect(() =>
      chart.update({
        data: [
          { id: 'A', label: 'Alpha', value: 10 },
          { id: 'A', label: 'Dup', value: 20 },
        ],
      }),
    ).toThrow(OrdinateError);
    expect(() =>
      chart.update({
        data: [
          { label: 'MissingId', value: 10 } as unknown as {
            id: string;
            label: string;
            value: number;
          },
        ],
      }),
    ).toThrow(OrdinateError);

    chart.dispose();
  });

  it('bypasses geometry/tooltip/ARIA rebuilds on hover/selection and preserves active animation (#32)', async () => {
    const base = createFakeEnv(400, 260);
    let now = 0;
    let frameCb: ((ts: number) => void) | null = null;
    const measureSpy = vi.fn(base.adapter.measurer.measure.bind(base.adapter.measurer));
    const adapter: GraphicsAdapter = {
      ...base.adapter,
      measurer: { measure: measureSpy },
    };
    const host: HostEnvironment = {
      ...base.host,
      now: () => now,
      requestFrame(cb) {
        frameCb = cb;
        return () => {
          if (frameCb === cb) frameCb = null;
        };
      },
    };

    const chart = new Chart(
      '#c',
      {
        title: 'Cached',
        labels: ['Jan', 'Feb'],
        interaction: { hover: true, selection: 'single' },
        animation: { duration: 200, easing: 'linear' },
        series: [
          {
            id: 'a',
            type: 'bar',
            data: [40, 80],
            states: { hover: { fill: '#f97316' }, selected: { fill: '#0ea5e9' } },
          },
          { id: 'b', type: 'bar', data: [60, 30] },
        ],
      },
      undefined,
      { adapter, host },
    );
    const stepFrame = (ts: number) => {
      now = ts;
      const cb = frameCb!;
      frameCb = null;
      cb(ts);
    };
    await chart.flush();
    stepFrame(100); // mid-animation (half height)

    const seriesA = base.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-a',
    )!;
    const bar0 = seriesA.children[0] as RectNode;
    const midH = bar0.height;
    measureSpy.mockClear();

    // Clicking mid-animation applies selection state to active frame without restarting/cancelling animation
    base.pointer!.onClick(bar0.x + bar0.width / 2, bar0.y + bar0.height / 2);
    await chart.flush();
    expect(measureSpy).not.toHaveBeenCalled();
    expect(frameCb).not.toBeNull();
    const afterSelectMid = base.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-a',
    )!.children[0] as RectNode;
    expect(afterSelectMid.height).toBeCloseTo(midH);
    expect(afterSelectMid.style?.fill).toBe('#0ea5e9');

    // Finish animation cleanly
    stepFrame(200);
    expect(frameCb).toBeNull();
    const settledAxes = base.lastScene!.root.children.find(
      (n) => n.kind === 'group' && n.id === 'axes',
    );

    // Hovering after animation preserves unaffected axes/bar identity and invokes zero measurements
    const bar1 = base.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-a',
    )!.children[1] as RectNode;
    base.pointer!.onMove(bar1.x + bar1.width / 2, bar1.y + bar1.height / 2);
    await chart.flush();
    expect(measureSpy).not.toHaveBeenCalled();
    expect(base.lastScene!.root.children.find((n) => n.kind === 'group' && n.id === 'axes')).toBe(
      settledAxes,
    );

    // Theme update invalidates cached base scene and styles
    chart.update({ theme: 'dark' });
    await chart.flush();
    expect(
      base.lastScene!.root.children.find((n) => n.kind === 'group' && n.id === 'axes'),
    ).not.toBe(settledAxes);
    chart.dispose();
  });

  it('supports tooltip, ARIA navigation, hover, and click selection near line points via anchors', async () => {
    const base = createFakeEnv(400, 260);
    const ariaStates: Array<AriaHostState | null> = [];
    let kb: KeyboardHandlers | null = null;
    const host: HostEnvironment = {
      ...base.host,
      setAria(state) {
        ariaStates.push(state);
      },
      bindKeyboard(handlers) {
        kb = handlers;
        return () => {
          kb = null;
        };
      },
    };
    const clicks: number[] = [];
    const enters: number[] = [];
    const chart = new Chart(
      '#chart',
      {
        labels: ['Jan', 'Feb', 'Mar'],
        interaction: { hover: true, selection: 'single' },
        tooltip: { trigger: 'item' },
        aria: { keyboard: true, dataTable: true },
        series: [{ id: 's0', type: 'line', data: [10, 30, 20] }],
      },
      undefined,
      { adapter: base.adapter, host },
    );
    chart.on('click', (e) => clicks.push(e.dataIndex));
    chart.on('pointerenter', (e) => enters.push(e.dataIndex));
    await chart.flush();

    expect(ariaStates.at(-1)).toMatchObject({ role: 'region' });
    kb!.onKey('ArrowRight', { preventDefault() {} } as unknown as Event);
    expect(ariaStates.at(-1)?.announcement).toBe('Jan: 10 (1 of 3)');

    // Offset pointer 10px away from circle center (radius 3.5 -> adapter.hitTest returns null, so anchor fallback handles it)
    const seriesGroup = base.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-s0',
    )!;
    const marker0 = seriesGroup.children.find(
      (n) => n.kind === 'circle' && n.ref?.dataIndex === 0,
    )!;
    if (marker0.kind === 'circle') {
      const x = marker0.cx + 10;
      const y = marker0.cy;
      expect(base.adapter.hitTest(x, y)).toBeNull();
      base.pointer!.onMove(x, y);
      await chart.flush();
      base.pointer!.onClick(x, y);
      await chart.flush();
    }

    expect(base.tooltips.at(-1)?.title).toBe('Jan');
    expect(enters).toContain(0);
    expect(clicks).toContain(0);
    kb!.onKey('Home', { preventDefault() {} } as unknown as Event);
    expect(ariaStates.at(-1)?.announcement).toBe('Jan: 10, selected (1 of 3)');
    chart.dispose();
  });

  it('dispatches core datum events with a registered but disabled tooltip (#56)', async () => {
    const env = createFakeEnv();
    const chart = new Chart(
      '#c',
      {
        type: 'line',
        id: 's',
        labels: ['Jan', 'Feb'],
        data: [10, 20],
        tooltip: false,
        animation: false,
        interaction: { hover: true, selection: 'single' },
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    const enters: number[] = [];
    const leaves: number[] = [];
    const clicks: number[] = [];
    chart.on('pointerenter', (e) => enters.push(e.dataIndex));
    chart.on('pointerleave', (e) => leaves.push(e.dataIndex));
    chart.on('click', (e) => clicks.push(e.dataIndex));
    await chart.flush();
    const group = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-s',
    )!;
    const marker = group.children.find((n) => n.kind === 'circle' && n.ref?.dataIndex === 0);
    if (!marker || marker.kind !== 'circle') throw new Error('Expected a line marker');
    // Strictly inside the anchor radius, but outside the rendered circle.
    const x = marker.cx + 6;
    const y = marker.cy;
    expect(env.adapter.hitTest(x, y)).toBeNull();
    env.pointer!.onMove(x, y);
    env.pointer!.onClick(x, y);
    env.pointer!.onLeave();
    await chart.flush();
    expect(enters).toEqual([0]);
    expect(clicks).toEqual([0]);
    expect(leaves).toEqual([0]);
    expect(env.tooltips.every((state) => state === null)).toBe(true);
    chart.dispose();
  });

  it('refreshes deferred tooltip and ARIA formatting on locale updates (#56)', async () => {
    const env = createFakeEnv();
    const ariaStates: Array<AriaHostState | null> = [];
    let keyboard: KeyboardHandlers | null = null;
    const host: HostEnvironment = {
      ...env.host,
      setAria(state) {
        ariaStates.push(state);
      },
      bindKeyboard(handlers) {
        keyboard = handlers;
        return () => {
          keyboard = null;
        };
      },
    };
    const chart = new Chart(
      '#c',
      {
        type: 'line',
        id: 's',
        labels: ['Jan', 'Feb'],
        data: [1234.5, 2500],
        locale: 'en-US',
        animation: false,
        tooltip: { trigger: 'item' },
        aria: { keyboard: true },
      },
      undefined,
      { adapter: env.adapter, host },
    );
    await chart.flush();
    keyboard!.onKey('Home');
    expect(env.tooltips.at(-1)?.rows?.[0]?.value).toBe('1,234.5');
    expect(ariaStates.at(-1)?.announcement).toBe('Jan: 1,234.5 (1 of 2)');
    chart.update({ locale: 'de-DE' });
    await chart.flush();
    expect(ariaStates.at(-1)?.description).toContain('Jan: 1.234,5');
    keyboard!.onKey('Home');
    expect(env.tooltips.at(-1)?.rows?.[0]?.value).toBe('1.234,5');
    expect(ariaStates.at(-1)?.announcement).toBe('Jan: 1.234,5 (1 of 2)');
    chart.dispose();
    expect(keyboard).toBeNull();
  });

  it('refreshes thinned category labels after resize and formatter/locale updates (#59)', async () => {
    const env = createFakeEnv(400, 240);
    const states: Array<AriaHostState | null> = [];
    let keyboard: KeyboardHandlers | null = null;
    const host: HostEnvironment = {
      ...env.host,
      setAria(state) {
        states.push(state);
      },
      bindKeyboard(handlers) {
        keyboard = handlers;
        return () => {
          keyboard = null;
        };
      },
    };
    const labels = Array.from({ length: 40 }, (_, i) => String(1000 + i));
    const en = new Intl.NumberFormat('en-US');
    const de = new Intl.NumberFormat('de-DE');
    const chart = new Chart(
      '#c',
      {
        type: 'bar',
        id: 's',
        labels,
        data: labels.map((_, i) => i + 1),
        axes: { x: { format: (v) => en.format(Number(v)) } },
        locale: 'en-US',
        tooltip: { trigger: 'item' },
        aria: { keyboard: true, dataTable: true },
        animation: false,
      },
      undefined,
      { adapter: env.adapter, host },
    );
    const axisLabels = () => {
      const axes = env.lastScene!.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'axes',
      )!;
      return axes.children.flatMap((n) =>
        n.kind === 'text' && n.anchor === 'middle' ? [n.text] : [],
      );
    };
    const bars = () =>
      env.lastScene!.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'series-s',
      )!.children;
    await chart.flush();
    const initial = axisLabels();
    expect(initial[0]).toBe('1,000');
    expect(initial.length).toBeLessThan(labels.length);
    expect(initial).not.toContain('1,001');
    expect(bars()).toHaveLength(labels.length);
    const omitted = bars()[1] as RectNode;
    env.pointer!.onMove(omitted.x + omitted.width / 2, omitted.y + omitted.height / 2);
    expect(env.tooltips.at(-1)?.title).toBe('1,001');
    keyboard!.onKey('End');
    expect(states.at(-1)?.announcement).toContain('1,039');
    expect(states.at(-1)?.dataTable?.rows).toHaveLength(labels.length);
    env.setSize(1800, 240);
    await chart.flush();
    expect(axisLabels().length).toBeGreaterThan(initial.length);
    chart.update({ locale: 'de-DE', axes: { x: { format: (v) => de.format(Number(v)) } } });
    await chart.flush();
    expect(axisLabels()[0]).toBe('1.000');
    expect(axisLabels()).not.toContain('1,000');
    keyboard!.onKey('End');
    expect(states.at(-1)?.announcement).toContain('1.039');
    expect(states.at(-1)?.dataTable?.rows).toHaveLength(labels.length);
    expect(chart.getOption().labels).toEqual(labels);
    expect(bars()).toHaveLength(labels.length);
    chart.dispose();
  });

  it('reuses dense line projection for palette updates and invalidates it on data and layout changes', async () => {
    const env = createFakeEnv();
    const data = Array.from({ length: 2000 }, (_, i) => [i, i % 7] as const);
    const chart = new BuiltinChart(
      '#c',
      { type: 'line', data, animation: false, palette: ['#112233'] },
      undefined,
      env,
    );
    const sample = vi.spyOn(decimation, 'decimateIndices');
    try {
      await chart.flush();
      expect(sample).toHaveBeenCalledTimes(1);
      chart.update({ palette: ['#445566'] });
      await chart.flush();
      expect(sample).toHaveBeenCalledTimes(1);
      expect(await chart.export('svg')).toContain('#445566');
      expect((await chart.export('svg', { fullResolution: true })).match(/<circle /g)).toHaveLength(
        data.length,
      );
      env.setSize(600, 350);
      await chart.flush();
      expect(sample).toHaveBeenCalledTimes(2);
      chart.update({ data: data.slice(1) });
      await chart.flush();
      expect(sample).toHaveBeenCalledTimes(3);
    } finally {
      sample.mockRestore();
      chart.dispose();
    }
  });

  it('selects a positional record without reading unrelated rows and prunes removed indices', async () => {
    const env = createFakeEnv();
    const data = Array.from({ length: 400 }, (_, t) => ({ t, amount: t }));
    const chart = new Chart(
      '#chart',
      {
        type: 'line',
        id: 'dense',
        data,
        encode: { x: 't', y: 'amount' },
        animation: false,
        interaction: { selection: 'multiple' },
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    const group = () =>
      env.lastScene!.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'series-dense',
      )!;
    const markers = () => group().children.filter((n) => n.kind === 'circle');
    try {
      const click = vi.fn();
      chart.on('click', click);
      await chart.flush();
      const path = group().children.find((n) => n.kind === 'path')!;
      const [x, y] = path.d.split(' ').slice(-2).map(Number);
      const first = data[0]!;
      const read = vi.fn(() => first);
      Object.defineProperty(data, 0, { get: read });
      const last = data[399]!;
      last.amount = 100;
      env.pointer!.onClick(x!, y!);
      await chart.flush();
      expect(read).not.toHaveBeenCalled();
      expect(click).toHaveBeenCalledWith(
        expect.objectContaining({ key: 399, value: 399, datum: last }),
      );
      expect(markers().map((n) => n.ref?.dataIndex)).toEqual([399]);
      // Selection recency and marker paint order are independent.
      const [firstX, firstY] = path.d.split(' ').slice(1, 3).map(Number);
      env.pointer!.onClick(firstX!, firstY!);
      await chart.flush();
      expect(markers().map((n) => n.ref?.dataIndex)).toEqual([0, 399]);
      env.pointer!.onClick(firstX!, firstY!);
      await chart.flush();
      chart.update({ data: data.slice() });
      await chart.flush();
      expect(markers().map((n) => n.ref?.dataIndex)).toEqual([399]);
      chart.update({ data: data.slice(0, 300) });
      await chart.flush();
      chart.update({ data });
      await chart.flush();
      expect(markers()).toHaveLength(0);
    } finally {
      chart.dispose();
    }
  });

  it('renders a 200,000-point line and dispatches a click on the final datum', async () => {
    const env = createFakeEnv();
    const last = 199_999;
    const data = Array.from({ length: last + 1 }, (_, i) => [i, i === last ? 1 : 0] as const);
    const chart = new Chart(
      '#chart',
      { type: 'line', id: 'dense', data, animation: false, tooltip: false, aria: false },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    try {
      const click = vi.fn();
      chart.on('click', click);
      await chart.flush();
      const series = env.lastScene!.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'series-dense',
      )!;
      const line = series.children.find((n) => n.kind === 'path')!;
      const [x, y] = line.d.split(' ').slice(-2).map(Number);
      env.pointer!.onClick(x!, y!);
      expect(click).toHaveBeenCalledWith(expect.objectContaining({ dataIndex: last, value: 1 }));
    } finally {
      chart.dispose();
    }
  });

  it('exports full-resolution un-decimated SVG and raster scenes when fullResolution: true (#37)', async () => {
    const env = createFakeEnv(320, 200);
    const pts = Array.from({ length: 1200 }, (_, i) => [i, Math.sin(i * 0.1) * 20 + 40] as const);
    const chart = new Chart('#chart', { type: 'line', id: 'dense', data: pts }, undefined, {
      adapter: env.adapter,
      host: env.host,
    });
    await chart.flush();

    const liveGroup = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-dense',
    )!;
    expect(liveGroup.children.filter((c) => c.kind === 'circle')).toHaveLength(0);

    const screenSvg = await chart.export('svg');
    const fullSvg = await chart.export('svg', { fullResolution: true });
    expect(fullSvg.length).toBeGreaterThan(screenSvg.length);
    expect((fullSvg.match(/<circle /g) ?? []).length).toBe(1200);

    await chart.export('png', { fullResolution: true, scale: 2 });
    const req = env.blobRequests.at(-1)!;
    expect(req.scale).toBe(2);
    expect(req.scene).toBeDefined();
    const fullGroup = req.scene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-dense',
    )!;
    expect(fullGroup.children.filter((c) => c.kind === 'circle')).toHaveLength(1200);
    chart.dispose();
  });

  it('decouples dense markerless hit testing from tooltip and invalidates across lifecycle transitions (#42)', async () => {
    const modReg = createRegistry();
    modReg.use([bar as never, line as never, canvas as never]);

    // 1. Null gap, selection, and zero per-hover render rebuilds without tooltip registered
    const env = createFakeEnv(420, 240);
    const dataWithGap: Array<readonly [number, number | null]> = Array.from(
      { length: 400 },
      (_, i) => [i, i >= 150 && i <= 250 ? null : 40] as const,
    );
    const chart = new Chart<never, never, 'dense' | 'replaced'>(
      '#chart',
      {
        type: 'line',
        id: 'dense',
        data: dataWithGap,
        interaction: { selection: 'multiple' },
      },
      undefined,
      { registry: modReg, adapter: env.adapter, host: env.host },
    );
    const enters: Array<{
      seriesId: string;
      dataIndex: number;
      key: unknown;
      value: number | null;
    }> = [];
    const leaves: number[] = [];
    const clicks: number[] = [];
    chart.on('pointerenter', (e) =>
      enters.push({ seriesId: e.seriesId, dataIndex: e.dataIndex, key: e.key, value: e.value }),
    );
    chart.on('pointerleave', (e) => leaves.push(e.dataIndex));
    chart.on('click', (e) => clicks.push(e.dataIndex));
    await chart.flush();

    const getLinePaths = (expectedCircles: number) => {
      const grp = env.lastScene!.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'series-dense',
      )!;
      expect(grp.children.filter((c) => c.kind === 'circle')).toHaveLength(expectedCircles);
      return grp.children.filter((c) => c.kind === 'path');
    };

    const paths = getLinePaths(0);
    expect(paths).toHaveLength(2); // split around the null gap
    const leftCoords = paths[0]!.kind === 'path' ? paths[0]!.d.match(/[-\d.]+/g)!.map(Number) : [];
    const rightCoords = paths[1]!.kind === 'path' ? paths[1]!.d.match(/[-\d.]+/g)!.map(Number) : [];
    const leftX = leftCoords[0]!;
    const lineY = leftCoords[1]!;
    const gapMidX = (leftCoords[leftCoords.length - 2]! + rightCoords[0]!) / 2;

    const rendersBeforeHover = env.renderCount;
    // Hover inside null gap -> no hit
    env.pointer!.onMove(gapMidX, lineY);
    expect(enters).toHaveLength(0);

    // Hover valid point -> pointerenter; no visual hover state so zero extra renders
    env.pointer!.onMove(leftX, lineY);
    expect(enters).toHaveLength(1);
    expect(enters[0]).toMatchObject({ seriesId: 'dense', dataIndex: 0, value: 40 });
    expect(env.renderCount).toBe(rendersBeforeHover);

    // Click selects datum and triggers interaction render
    env.pointer!.onClick(leftX, lineY);
    await chart.flush();
    expect(clicks).toEqual([0]);
    getLinePaths(1);
    const selectedGroup = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-dense',
    )!;
    expect(selectedGroup.children.find((n) => n.kind === 'circle')?.ref).toEqual({
      seriesId: 'dense',
      dataIndex: 0,
    });

    // Move back into null gap -> pointerleave
    env.pointer!.onMove(gapMidX, lineY);
    expect(leaves).toEqual([0]);

    // 2. Resize invalidates stale interaction index and re-indexes at new coordinates
    const rightX = rightCoords[0]!;
    env.setSize(700, 360);
    // Before flush, stale markerless coordinates must not hit via pointHitIndex
    enters.length = 0;
    env.pointer!.onMove(rightX, lineY);
    expect(enters).toHaveLength(0);

    await chart.flush();
    const resizedPaths = getLinePaths(1);
    const resizedCoords =
      resizedPaths[0]!.kind === 'path' ? resizedPaths[0]!.d.match(/[-\d.]+/g)!.map(Number) : [];
    env.pointer!.onMove(resizedCoords[0]!, resizedCoords[1]!);
    expect(enters).toHaveLength(1);
    expect(enters[0]!.dataIndex).toBe(0);

    // 3. Data replacement (replace) invalidates old series and indexes new series
    const replacementData = Array.from({ length: 300 }, (_, i) => [i, 90] as const);
    chart.replace({ type: 'line', id: 'replaced', data: replacementData });
    enters.length = 0;
    env.pointer!.onMove(resizedCoords[0]!, resizedCoords[1]!);
    expect(enters).toHaveLength(0);

    await chart.flush();
    const replacedGroup = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-replaced',
    )!;
    const replacedPath = replacedGroup.children.find((c) => c.kind === 'path')!;
    const replacedCoords =
      replacedPath.kind === 'path' ? replacedPath.d.match(/[-\d.]+/g)!.map(Number) : [];
    env.pointer!.onMove(replacedCoords[0]!, replacedCoords[1]!);
    expect(enters).toHaveLength(1);
    expect(enters[0]).toMatchObject({ seriesId: 'replaced', dataIndex: 0, value: 90 });

    // 4. Dispose cleans up cleanly
    chart.dispose();
    expect(env.pointer).toBeNull();
  });

  it('preserves keyed markerless selection and invalidates shared lookup across update (#42)', async () => {
    const env = createFakeEnv(420, 260);
    const data = Array.from({ length: 400 }, (_, i) => ({
      id: `point-${i}`,
      x: i,
      value: 25,
    }));
    const chart = new Chart(
      '#chart',
      {
        data,
        dataKey: 'id',
        axes: { x: { min: 0, max: 399 }, y: { min: 0, max: 100 } },
        interaction: { selection: 'single' },
        tooltip: { trigger: 'item' },
        series: [
          {
            id: 'dense',
            type: 'line',
            encode: { x: 'x', y: 'value' },
            states: { selected: { stroke: '#f59e0b' } },
          },
        ],
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    const enters: Array<{ dataIndex: number; key: unknown; value: number | null }> = [];
    const clicks: typeof enters = [];
    chart.on('pointerenter', (e) =>
      enters.push({ dataIndex: e.dataIndex, key: e.key, value: e.value }),
    );
    chart.on('click', (e) => clicks.push({ dataIndex: e.dataIndex, key: e.key, value: e.value }));

    const group = () =>
      env.lastScene!.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'series-dense',
      )!;
    const pathCoords = () => {
      const path = group().children.find((n) => n.kind === 'path')!;
      return path.kind === 'path' ? path.d.match(/[-\d.]+/g)!.map(Number) : [];
    };

    await chart.flush();
    expect(group().children.filter((n) => n.kind === 'circle')).toHaveLength(0);
    const before = pathCoords();
    const oldEndX = before[before.length - 2]!;
    const oldEndY = before[before.length - 1]!;
    env.pointer!.onMove(before[0]!, before[1]!);
    env.pointer!.onClick(before[0]!, before[1]!);
    env.pointer!.onLeave();
    await chart.flush();
    expect(clicks).toEqual([{ dataIndex: 0, key: 'point-0', value: 25 }]);
    expect(group().children.find((n) => n.kind === 'circle')).toMatchObject({
      ref: { seriesId: 'dense', dataIndex: 0 },
      style: { fill: '#f59e0b' },
    });

    // Populate the shared tooltip lookup at an unselected markerless point.
    env.pointer!.onMove(oldEndX, oldEndY);
    expect(env.tooltips.at(-1)).not.toBeNull();
    env.pointer!.onLeave();
    await chart.flush();

    // Swap the first two stable identities and move every point vertically.
    chart.update({
      data: data.map((row, i) => ({
        ...row,
        id: i === 0 ? 'point-1' : i === 1 ? 'point-0' : row.id,
        value: 75,
      })),
    });
    enters.length = 0;
    env.pointer!.onMove(oldEndX, oldEndY);
    expect(enters).toEqual([]);
    expect(env.tooltips.at(-1)).toBeNull();

    await chart.flush();
    const selected = group().children.filter((n) => n.kind === 'circle');
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject({
      ref: { seriesId: 'dense', dataIndex: 1 },
      style: { fill: '#f59e0b' },
    });
    env.pointer!.onMove(oldEndX, oldEndY);
    expect(enters).toEqual([]);
    expect(env.tooltips.at(-1)).toBeNull();

    const after = pathCoords();
    env.pointer!.onMove(after[after.length - 2]!, after[after.length - 1]!);
    env.pointer!.onClick(after[after.length - 2]!, after[after.length - 1]!);
    expect(enters).toEqual([{ dataIndex: 399, key: 'point-399', value: 75 }]);
    expect(clicks.at(-1)).toEqual({ dataIndex: 399, key: 'point-399', value: 75 });
    expect(env.tooltips.at(-1)).not.toBeNull();
    env.pointer!.onLeave();
    await chart.flush();
    expect(group().children.find((n) => n.kind === 'circle')).toMatchObject({
      ref: { seriesId: 'dense', dataIndex: 399 },
      style: { fill: '#f59e0b' },
    });
    chart.dispose();
  });

  it('preserves exact shape hit precedence over point fallback and excludes hidden series (#42)', async () => {
    const modReg = createRegistry();
    modReg.use([bar as never, line as never, canvas as never]);

    // 1. Exact shape (bar rect) takes precedence over markerless line fallback at overlapping coords
    const env = createFakeEnv(400, 240);
    const count = 120;
    const labels = Array.from({ length: count }, (_, i) => `P${i}`);
    const vals = Array.from({ length: count }, () => 50);
    const combo = new Chart(
      '#chart',
      {
        labels,
        series: [
          { id: 'bars', type: 'bar', data: vals },
          { id: 'trend', type: 'line', data: vals },
        ],
      },
      undefined,
      { registry: modReg, adapter: env.adapter, host: env.host },
    );
    const hits: string[] = [];
    combo.on('click', (e) => hits.push(e.seriesId));
    await combo.flush();

    const barGroup = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-bars',
    )!;
    const rect0 = barGroup.children.find((n): n is RectNode => n.kind === 'rect')!;
    // Inside bar rect (right at top edge where line also passes): exact bar shape wins
    env.pointer!.onClick(rect0.x + rect0.width / 2, rect0.y + 1);
    expect(hits).toEqual(['bars']);

    // Above bar top edge (outside bar rect, within 10px of line point): markerless line fallback wins
    env.pointer!.onClick(rect0.x + rect0.width / 2, rect0.y - 4);
    expect(hits).toEqual(['bars', 'trend']);
    combo.dispose();

    // 2. Hidden series via legend click is excluded from point hit index
    const legEnv = createFakeEnv(420, 260);
    const dense1 = Array.from({ length: 200 }, (_, i) => [i, 80] as const);
    const dense2 = Array.from({ length: 200 }, (_, i) => [i, 20] as const);
    const multi = new Chart(
      '#chart',
      {
        legend: { interactive: true },
        axes: { y: { min: 0, max: 100 } },
        series: [
          { id: 'high', name: 'High', type: 'line', data: dense1 },
          { id: 'low', name: 'Low', type: 'line', data: dense2 },
        ],
      },
      undefined,
      { registry: modReg, adapter: legEnv.adapter, host: legEnv.host },
    );
    const multiClicks: string[] = [];
    multi.on('click', (e) => multiClicks.push(e.seriesId));
    await multi.flush();

    const highGroup = legEnv.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-high',
    )!;
    const highPath = highGroup.children.find((c) => c.kind === 'path')!;
    const highCoords = highPath.kind === 'path' ? highPath.d.match(/[-\d.]+/g)!.map(Number) : [];
    const hx = highCoords[0]!;
    const hy = highCoords[1]!;

    legEnv.pointer!.onClick(hx, hy);
    expect(multiClicks).toEqual(['high']);

    // Find 'High' legend item swatch/label in scene and click it to hide 'high'
    const legendGroup = legEnv.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'legend',
    )!;
    const firstLegendItem = legendGroup.children[0] as GroupNode;
    const firstLegendRect = firstLegendItem.children.find((c): c is RectNode => c.kind === 'rect')!;
    legEnv.pointer!.onClick(
      firstLegendRect.x + firstLegendRect.width / 2,
      firstLegendRect.y + firstLegendRect.height / 2,
    );
    await multi.flush();

    // Clicking where 'high' used to be must no longer hit 'high'
    multiClicks.length = 0;
    legEnv.pointer!.onClick(hx, hy);
    expect(multiClicks).toEqual([]);
    multi.dispose();
  });

  it('preserves hit-test accuracy for expanded/selected markers without rebuilding base spatial grid (#43)', async () => {
    const modReg = createRegistry();
    modReg.use([line as never, canvas as never]);

    // 80 points across 800px width -> avgSpacing > 6px -> 80 visible circles (above SPATIAL_INDEX_THRESHOLD=64)
    const env = createFakeEnv(800, 240);
    const pts = Array.from({ length: 80 }, (_, i) => [i, 50] as const);
    const chart = new Chart(
      '#chart',
      {
        type: 'line',
        id: 'pts',
        data: pts,
        states: { hover: { stroke: '#ef4444' } },
        interaction: { selection: 'single' },
      },
      undefined,
      { registry: modReg, adapter: env.adapter, host: env.host },
    );
    const enters: number[] = [];
    const leaves: number[] = [];
    chart.on('pointerenter', (e) => enters.push(e.dataIndex));
    chart.on('pointerleave', (e) => leaves.push(e.dataIndex));
    await chart.flush();

    const getCircle0 = () => {
      const grp = env.lastScene!.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'series-pts',
      )!;
      return grp.children.find((c) => c.kind === 'circle' && c.ref?.dataIndex === 0)!;
    };

    const baseCircle = getCircle0();
    expect(baseCircle.kind).toBe('circle');
    if (baseCircle.kind !== 'circle') return;
    expect(baseCircle.r).toBe(3.5);

    const spy = vi.spyOn(spatialIndex, 'createGridIndex');
    try {
      // Base scene: 4px away from center misses shape hit (r=3.5)
      expect(env.adapter.hitTest(baseCircle.cx + 4, baseCircle.cy)).toBeNull();
      expect(spy).toHaveBeenCalledTimes(1);

      // Hover marker 0 -> r expands to 4.5px
      env.pointer!.onMove(baseCircle.cx, baseCircle.cy);
      await chart.flush();
      const hoveredCircle = getCircle0();
      expect(hoveredCircle.kind === 'circle' && hoveredCircle.r).toBe(4.5);

      // Shape hit at 4px now succeeds (no flicker/drop on enlarged marker)
      expect(env.adapter.hitTest(baseCircle.cx + 4, baseCircle.cy)?.ref).toEqual({
        seriesId: 'pts',
        dataIndex: 0,
      });

      // Click selects marker 0 -> r expands to 5px
      env.pointer!.onClick(baseCircle.cx, baseCircle.cy);
      await chart.flush();
      expect(env.adapter.hitTest(baseCircle.cx + 4.8, baseCircle.cy)?.ref).toEqual({
        seriesId: 'pts',
        dataIndex: 0,
      });

      // Zero full spatial-index rebuilds across hover + selection interaction commits
      expect(spy).toHaveBeenCalledTimes(1);

      // Click background to deselect and leave -> marker shrinks back to 3.5px; 4px misses (no sticking)
      // (Background click misses shape hit and lazily builds the 1-time point-anchor grid -> 2 calls total)
      env.pointer!.onClick(5, 5);
      env.pointer!.onLeave();
      await chart.flush();
      expect(env.adapter.hitTest(baseCircle.cx + 4, baseCircle.cy)).toBeNull();
      env.pointer!.onClick(5, 5);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(enters).toEqual([0]);
      expect(leaves).toEqual([0]);
    } finally {
      spy.mockRestore();
      chart.dispose();
    }
  });

  it('evaluates live animated geometry during active animation and links cleanly on completion (#43)', async () => {
    const modReg = createRegistry();
    modReg.use([bar as never, canvas as never, animate as never]);

    let now = 0;
    let pendingFrame: ((ts: number) => void) | null = null;
    const base = createFakeEnv(600, 260);
    const host: HostEnvironment = {
      ...base.host,
      now: () => now,
      requestFrame(cb) {
        pendingFrame = cb;
        return () => {
          pendingFrame = null;
        };
      },
    };

    const count = 70;
    const labels = Array.from({ length: count }, (_, i) => `B${i}`);
    const values = Array.from({ length: count }, () => 100);
    const chart = new Chart(
      '#chart',
      {
        type: 'bar',
        id: 'bars',
        labels,
        data: values,
        animation: { duration: 200, easing: 'linear' },
        states: { hover: { fill: '#ef4444' } },
      },
      undefined,
      { registry: modReg, adapter: base.adapter, host },
    );
    await chart.flush();

    const getBar0 = () => {
      const grp = base.lastScene!.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'series-bars',
      )!;
      return grp.children.find((n): n is RectNode => n.kind === 'rect' && n.ref?.dataIndex === 0)!;
    };

    // Frame 0 (t=0): bar starts collapsed at baseline (height ~ 0)
    const startBar = getBar0();
    expect(startBar.height).toBeLessThan(2);

    // Advance halfway (t=100ms): bar is ~half height
    now = 100;
    pendingFrame!(now);
    const midBar = getBar0();
    expect(midBar.height).toBeGreaterThan(20);
    // Mid-bar hits inside its current animated bounds, and misses near the top of final target
    expect(base.adapter.hitTest(midBar.x + midBar.width / 2, midBar.y + 4)?.ref).toEqual({
      seriesId: 'bars',
      dataIndex: 0,
    });
    expect(base.adapter.hitTest(midBar.x + midBar.width / 2, midBar.y - 20)).toBeNull();

    // Complete animation (t=200ms): bar reaches full height
    now = 200;
    pendingFrame!(now);
    const finalBar = getBar0();
    expect(finalBar.height).toBeGreaterThan(midBar.height);
    expect(base.adapter.hitTest(finalBar.x + finalBar.width / 2, finalBar.y + 4)?.ref).toEqual({
      seriesId: 'bars',
      dataIndex: 0,
    });

    // Hovering after animation completion stays accurate
    const clicks: number[] = [];
    chart.on('click', (e) => clicks.push(e.dataIndex));
    base.pointer!.onMove(finalBar.x + finalBar.width / 2, finalBar.y + 4);
    await chart.flush();
    base.pointer!.onClick(finalBar.x + finalBar.width / 2, finalBar.y + 4);
    expect(clicks).toEqual([0]);
    chart.dispose();
  });

  it('retains rounded-bar hover without treating the invisible corner as a click (#43)', async () => {
    const modReg = createRegistry();
    modReg.use([bar as never, canvas as never]);
    const env = createFakeEnv(600, 260);
    const chart = new Chart(
      '#chart',
      {
        type: 'bar',
        id: 'bars',
        data: [100, 100, 100],
        animation: false,
        states: { hover: { borderRadius: 12, fill: '#ef4444' } },
      },
      undefined,
      { registry: modReg, adapter: env.adapter, host: env.host },
    );
    const enters: number[] = [];
    const leaves: number[] = [];
    const clicks: number[] = [];
    chart.on('pointerenter', (e) => enters.push(e.dataIndex));
    chart.on('pointerleave', (e) => leaves.push(e.dataIndex));
    chart.on('click', (e) => clicks.push(e.dataIndex));
    await chart.flush();

    const group = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-bars',
    )!;
    const mark = group.children.find(
      (n): n is RectNode => n.kind === 'rect' && n.ref?.dataIndex === 0,
    )!;
    const x = mark.x + 0.5;
    const y = mark.y + 0.5;
    for (let i = 0; i < 4; i++) {
      env.pointer!.onMove(x, y);
      await chart.flush();
    }
    expect(enters).toEqual([0]);
    expect(leaves).toEqual([]);
    expect(env.adapter.hitTest(x, y)).toBeNull();
    env.pointer!.onClick(x, y);
    expect(clicks).toEqual([]);
    env.pointer!.onMove(mark.x + mark.width / 2, mark.y + mark.height / 2);
    env.pointer!.onClick(mark.x + mark.width / 2, mark.y + mark.height / 2);
    expect(clicks).toEqual([0]);
    // A pending resize invalidates neutral geometry, so the old rounded corner cannot retain hover.
    env.setSize(720, 360);
    env.pointer!.onMove(x, y);
    expect(leaves).toEqual([0]);
    await chart.flush();
    chart.dispose();
  });

  it('defers target-position transient markers until animation settles without losing selection (#43)', async () => {
    const modReg = createRegistry();
    modReg.use([line as never, canvas as never, animate as never]);
    let now = 0;
    let pendingFrame: ((ts: number) => void) | null = null;
    const env = createFakeEnv(600, 260);
    const host: HostEnvironment = {
      ...env.host,
      now: () => now,
      requestFrame(cb) {
        pendingFrame = cb;
        return () => {
          pendingFrame = null;
        };
      },
    };
    const data = Array.from({ length: 200 }, (_, i) => [i, 25] as const);
    const chart = new Chart(
      '#chart',
      {
        type: 'line',
        id: 'dense',
        data,
        axes: { y: { min: 0, max: 100 } },
        smooth: true,
        animation: false,
        interaction: { selection: 'single' },
      },
      undefined,
      { registry: modReg, adapter: env.adapter, host },
    );
    const group = () =>
      env.lastScene!.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'series-dense',
      )!;
    const marker = () => group().children.find((n) => n.kind === 'circle');
    await chart.flush();
    const path = group().children.find((n) => n.kind === 'path')!;
    if (path.kind !== 'path') throw new Error('missing line path');
    const coords = path.d.match(/[-\d.]+/g)!.map(Number);
    expect(marker()).toBeUndefined();
    env.pointer!.onClick(coords[0]!, coords[1]!);
    await chart.flush();
    const selected = marker();
    expect(selected).toMatchObject({ ref: { seriesId: 'dense', dataIndex: 0 } });

    chart.update({
      data: data.map(([x]) => [x, 75] as const),
      animation: { duration: 200, easing: 'linear' },
    });
    await chart.flush();
    expect(marker()).toBeUndefined();
    now = 100;
    pendingFrame!(now);
    expect(marker()).toBeUndefined();
    now = 200;
    pendingFrame!(now);
    expect(marker()).toMatchObject({ ref: { seriesId: 'dense', dataIndex: 0 } });
    if (selected?.kind !== 'circle') throw new Error('missing selected marker');
    const settled = marker();
    if (settled?.kind !== 'circle') throw new Error('missing settled marker');
    expect(Math.abs(settled.cy - selected.cy)).toBeGreaterThan(20);
    expect(env.adapter.hitTest(settled.cx, settled.cy)?.ref.dataIndex).toBe(0);
    chart.dispose();
  });

  it('rebuilds cached interaction overlays across legend, update and replace transitions', async () => {
    const modReg = createRegistry();
    modReg.use([line as never, canvas as never]);
    const env = createFakeEnv(1000, 320);
    const high = Array.from({ length: 80 }, (_, i) => [i, 80] as const);
    const low = Array.from({ length: 80 }, (_, i) => [i, 20] as const);
    const chart = new Chart<never, never, string>(
      '#chart',
      {
        animation: false,
        axes: { y: { min: 0, max: 100 } },
        legend: { interactive: true },
        interaction: { selection: 'single' },
        series: [
          { id: 'high', type: 'line', data: high, states: { hover: { stroke: '#ef4444' } } },
          { id: 'low', type: 'line', data: low, states: { hover: { stroke: '#ef4444' } } },
        ],
      },
      undefined,
      { registry: modReg, adapter: env.adapter, host: env.host },
    );
    const group = (id: string) =>
      env.lastScene!.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === `series-${id}`,
      );
    const firstPoint = (id: string) => {
      const point = group(id)?.children.find((n) => n.kind === 'circle' && n.ref?.dataIndex === 0);
      if (point?.kind !== 'circle') throw new Error(`Missing point in ${id}`);
      return point;
    };
    const compare = (x: number, y: number) => {
      const fresh = { ...env.lastScene! };
      expect(env.adapter.hitTest(x, y)).toEqual(hitTest(fresh, x, y));
    };
    await chart.flush();
    const top = firstPoint('high');
    env.pointer!.onMove(top.cx, top.cy);
    env.pointer!.onClick(top.cx, top.cy);
    await chart.flush();
    expect(firstPoint('high').r).toBe(5);
    compare(top.cx + 4.8, top.cy);

    const legend = env.lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'legend',
    )!;
    const item = legend.children[0] as GroupNode;
    const swatch = item.children.find((n): n is RectNode => n.kind === 'rect')!;
    env.pointer!.onClick(swatch.x + swatch.width / 2, swatch.y + swatch.height / 2);
    await chart.flush();
    expect(group('high')).toBeUndefined();
    compare(top.cx, top.cy);
    expect(env.adapter.hitTest(top.cx, top.cy)).toBeNull();

    const bottom = firstPoint('low');
    env.pointer!.onMove(bottom.cx, bottom.cy);
    await chart.flush();
    expect(firstPoint('low').r).toBe(4.5);
    compare(bottom.cx + 4, bottom.cy);
    chart.update({ series: [{ id: 'low', data: low.map(([x]) => [x, 50] as const) }] });
    await chart.flush();
    expect(group('high')).toBeUndefined();
    expect(env.adapter.hitTest(bottom.cx, bottom.cy)).toBeNull();
    const moved = firstPoint('low');
    env.pointer!.onMove(moved.cx, moved.cy);
    await chart.flush();
    compare(moved.cx + 4, moved.cy);

    chart.replace({
      type: 'line',
      id: 'replacement',
      data: high,
      animation: false,
      axes: { y: { min: 0, max: 100 } },
    });
    await chart.flush();
    expect(group('low')).toBeUndefined();
    expect(group('high')).toBeUndefined();
    const replacement = firstPoint('replacement');
    compare(replacement.cx, replacement.cy);
    expect(env.adapter.hitTest(replacement.cx, replacement.cy)?.ref.seriesId).toBe('replacement');
    chart.dispose();
  });
});

it('tracks selected scatter records by key through updates and rejects invalid patches atomically', async () => {
  const data = [
    { id: 'alpha', a: 5, b: 3 },
    { id: 'beta', a: 4, b: 8 },
  ];
  const env = createFakeEnv();
  const chart = new BuiltinChart(
    '#c',
    {
      type: 'scatter',
      id: 'sample',
      data,
      dataKey: 'id',
      encode: { x: 'a', y: 'b' },
      interaction: { selection: 'single' },
      animation: false,
    },
    undefined,
    { adapter: env.adapter, host: env.host },
  );
  await chart.flush();
  const points = () =>
    (env.lastScene!.root.children.find((n) => n.id === 'series-sample') as GroupNode)
      .children as readonly CircleNode[];
  const first = points()[0]!;
  const click = vi.fn();
  chart.on('click', { series: 'sample', key: 'alpha' }, click);
  env.pointer!.onClick(first.cx, first.cy);
  await chart.flush();
  expect(click).toHaveBeenCalledWith(
    expect.objectContaining({ datum: data[0], key: 'alpha', value: 3, dataIndex: 0 }),
  );
  chart.update({ data: [...data].reverse() });
  await chart.flush();
  expect(points().map((p) => p.r)).toEqual([4, 5.5]);
  expect(() => chart.update({ series: [{ id: 'sample', style: { radius: -1 } }] })).toThrow(
    /style.radius/,
  );
  expect(await chart.export('svg')).toContain('r="5.5"');
  await chart.export('png');
  expect(env.blobRequests).toHaveLength(1);
  chart.dispose();
});

it('supports logarithmic axes across rendering, tooltips, ARIA, legend rescaling, live updates, and atomic rollback', async () => {
  const env = createFakeEnv();
  let lastAria: AriaHostState | null = null;
  const getAria = () => lastAria;
  const host: HostEnvironment = {
    ...env.host,
    setAria(state) {
      lastAria = state;
    },
  };
  const chart = new BuiltinChart(
    '#c',
    {
      locale: 'en-US',
      labels: ['A', 'B', 'C'],
      axes: { y: { type: 'log' } },
      series: [
        { id: 'small', name: 'Small', type: 'line', data: [1, 10, 100] },
        { id: 'large', name: 'Large', type: 'line', data: [100, 1000, 100000] },
      ],
      aria: { keyboard: true, dataTable: true },
      animation: false,
    },
    undefined,
    { adapter: env.adapter, host },
  );
  await chart.flush();

  const smallCircles = () =>
    (
      env.lastScene!.root.children.find((n) => n.id === 'series-small') as GroupNode
    ).children.filter((n): n is CircleNode => n.kind === 'circle');

  const initialYs = smallCircles().map((c) => c.cy);
  // 1 -> 10 -> 100 occupies 2 of 5 decades (40% of plot height)
  const initialPlotSpan = initialYs[0]! - initialYs[2]!;
  expect(initialYs[0]! - initialYs[1]!).toBeCloseTo(initialYs[1]! - initialYs[2]!, 0);

  // Hovering emits formatted tooltip on log scale
  env.pointer!.onMove(smallCircles()[1]!.cx, smallCircles()[1]!.cy);
  const lastTip = env.tooltips.at(-1);
  expect(lastTip?.rows?.map((r) => r.value)).toEqual(['10', '1,000']);
  expect(getAria()?.dataTable?.rows.length).toBe(6);

  // Hiding 'large' in legend rescales log axis from [1, 100000] to [1, 100]
  const legendGroup = env.lastScene!.root.children.find(
    (n): n is GroupNode => n.kind === 'group' && n.id === 'legend',
  )!;
  const secondLegendItem = legendGroup.children[1] as GroupNode;
  const secondSwatch = secondLegendItem.children.find((n): n is RectNode => n.kind === 'rect')!;
  env.pointer!.onClick(secondSwatch.x + 4, secondSwatch.y + 4);
  await chart.flush();
  const rescaledYs = smallCircles().map((c) => c.cy);
  expect(rescaledYs[0]! - rescaledYs[2]!).toBeGreaterThan(initialPlotSpan * 2);

  // Switching back to linear and then to log works via update()
  chart.update({ axes: { y: { type: 'linear' } } });
  await chart.flush();
  expect(await chart.export('svg')).toContain('<svg');

  // Switching to log fails atomically when data contains <= 0
  chart.update({
    series: [
      { id: 'small', data: [0, 10, 100] },
      { id: 'large', data: [100, 1000, 100000] },
    ],
  });
  await chart.flush();
  expect(() => chart.update({ axes: { y: { type: 'log' } } })).toThrow(OrdinateError);
  expect(chart.getOption().axes?.['y']?.type).toBe('linear');
  await expect(chart.flush()).resolves.toBeUndefined();

  chart.dispose();
});

it('supports setZoom, resetZoom, zoom event, and rAF gesture coalescing', async () => {
  const env = createFakeEnv();
  const frames: Array<(ts: number) => void> = [];
  let gestureMove:
    | ((g?: { factor: number; x?: number; y?: number; dx?: number; dy?: number }) => boolean)
    | undefined;
  const host: HostEnvironment = {
    ...env.host,
    requestFrame(cb) {
      frames.push(cb);
      return () => {
        const i = frames.indexOf(cb);
        if (i >= 0) frames.splice(i, 1);
      };
    },
    bindZoom(_zoom, _inside, move) {
      gestureMove = move;
      return () => {
        gestureMove = undefined;
      };
    },
  };

  const chart = new BuiltinChart(
    '#c',
    {
      type: 'line',
      data: Array.from({ length: 100 }, (_, i) => [i, i * 2] as const),
      axes: { x: { min: 0, max: 100 }, y: { min: 0, max: 200 } },
      zoom: true,
      animation: false,
    },
    undefined,
    { adapter: env.adapter, host },
  );
  const zoomEvents: Array<{
    ranges: Readonly<Record<string, readonly [number, number]>>;
    reset: boolean;
  }> = [];
  chart.on('zoom', (e) => zoomEvents.push(e));

  // Works before first layout commit
  chart.setZoom({ x: [20, 60] });
  await chart.flush();
  expect(zoomEvents).toEqual([{ ranges: { x: [20, 60] }, reset: false }]);

  // Multiple gesture moves coalesce to a single frame request
  const rendersBefore = env.renderCount;
  expect(gestureMove!({ factor: 1, dx: -20, dy: 0 })).toBe(true);
  expect(gestureMove!({ factor: 1, dx: -20, dy: 0 })).toBe(true);
  expect(frames).toHaveLength(1);
  expect(env.renderCount).toBe(rendersBefore);
  frames.shift()!(0);
  await chart.flush();
  expect(env.renderCount).toBe(rendersBefore + 1);

  chart.resetZoom();
  await chart.flush();
  expect(zoomEvents.at(-1)).toEqual({ ranges: { x: [0, 100] }, reset: true });
  chart.dispose();
});

it('culls large zoomed scatter and line datasets while keeping accurate hit testing', async () => {
  const env = createFakeEnv();
  const n = 20_000;
  const lineChart = new BuiltinChart(
    '#c',
    {
      type: 'line',
      id: 'sig',
      data: Array.from({ length: n }, (_, i) => [i, Math.sin(i * 0.1) * 10] as const),
      axes: { x: { min: 0, max: n - 1 }, y: { min: -12, max: 12 } },
      zoom: true,
    },
    undefined,
    { adapter: env.adapter, host: env.host },
  );
  lineChart.setZoom({ x: [10_000, 10_020] });
  await lineChart.flush();
  const lineGroup = env.lastScene!.root.children.find(
    (node) => node.id === 'series-sig',
  ) as GroupNode;
  const lineCircles = lineGroup.children.filter((c): c is CircleNode => c.kind === 'circle');
  // Tight zoom reveals individual visible markers (21 points + boundary clipped)
  expect(lineCircles.length).toBeLessThan(30);
  expect(lineCircles.length).toBeGreaterThanOrEqual(20);
  const target = lineCircles[10]!;
  const clicks: number[] = [];
  lineChart.on('click', (e) => clicks.push(e.dataIndex));
  env.pointer!.onClick(target.cx, target.cy);
  expect(clicks.length).toBe(1);
  expect(clicks[0]!).toBeGreaterThanOrEqual(10_000);
  expect(clicks[0]!).toBeLessThanOrEqual(10_020);
  lineChart.dispose();

  const scatterEnv = createFakeEnv();
  const scatterChart = new BuiltinChart(
    '#c',
    {
      type: 'scatter',
      id: 'pts',
      data: Array.from({ length: 10_000 }, (_, i) => [i, i % 100] as const),
      axes: { x: { min: 0, max: 10_000 }, y: { min: 0, max: 100 } },
      zoom: { axes: ['x', 'y'] },
    },
    undefined,
    { adapter: scatterEnv.adapter, host: scatterEnv.host },
  );
  scatterChart.setZoom({ x: [5000, 5010], y: [0, 100] });
  await scatterChart.flush();
  const scatterGroup = scatterEnv.lastScene!.root.children.find(
    (node) => node.id === 'series-pts',
  ) as GroupNode;
  expect(scatterGroup.children.length).toBeLessThan(20);
  scatterChart.dispose();
});

it('streams points via append(), preserves options immutability, keeps zoomed view paused, and survives sequence selection', async () => {
  const env = createFakeEnv();
  const initial = [10, 20, 30];
  const chart = new BuiltinChart(
    '#c',
    {
      type: 'line',
      id: 'live',
      data: initial,
      stream: { maxPoints: 5 },
      interaction: { selection: 'single' },
    },
    undefined,
    { adapter: env.adapter, host: env.host },
  );
  await chart.flush();
  expect(chart.getOption()).toMatchObject({ data: [10, 20, 30] });

  const getCircles = () =>
    (
      env.lastScene!.root.children.find((node) => node.id === 'series-live') as GroupNode
    ).children.filter((c): c is CircleNode => c.kind === 'circle');

  // Select point with sequence key 2 (value 30)
  const pt2 = getCircles()[2]!;
  const clicks: Array<{ key: string | number; dataIndex: number; value: number | null }> = [];
  chart.on('click', (e) => clicks.push({ key: e.key, dataIndex: e.dataIndex, value: e.value }));
  env.pointer!.onClick(pt2.cx, pt2.cy);
  await chart.flush();
  expect(clicks.at(-1)).toEqual({ key: 2, dataIndex: 2, value: 30 });

  // Append 3 points: [10, 20, 30, 40, 50, 60] -> window [20, 30, 40, 50, 60] (keys [1,2,3,4,5])
  chart.append([40, 50, 60]);
  await chart.flush();
  expect(chart.getOption()).toMatchObject({ data: [10, 20, 30] });
  expect(getCircles()).toHaveLength(5);

  // Key 2 is now at dataIndex 1
  const shifted = getCircles()[1]!;
  env.pointer!.onClick(shifted.cx, shifted.cy);
  expect(clicks.at(-1)).toEqual({ key: 2, dataIndex: 1, value: 30 });

  // Non-streaming chart rejects append()
  const staticChart = new BuiltinChart(
    '#c',
    { type: 'bar', data: [1, 2, 3], animation: false },
    undefined,
    { adapter: createFakeEnv().adapter, host: createFakeEnv().host },
  );
  expect(() => staticChart.append(4)).toThrow(/Streaming is not enabled/);
  staticChart.dispose();
  chart.dispose();

  // Streaming + zoom coexistence: zoom stays paused during append
  const zEnv = createFakeEnv();
  const zChart = new BuiltinChart(
    '#c',
    {
      type: 'line',
      id: 'zt',
      data: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
      ],
      axes: { x: { min: 0, max: 10 }, y: { min: 0, max: 10 } },
      zoom: true,
      stream: { maxPoints: 10 },
    },
    undefined,
    { adapter: zEnv.adapter, host: zEnv.host },
  );
  await zChart.flush();
  zChart.setZoom({ x: [0, 3] });
  await zChart.flush();
  const zoomBefore = zChart.getOption();
  zChart.append([
    [4, 5],
    [5, 6],
  ]);
  await zChart.flush();
  expect(zChart.getOption()).toEqual(zoomBefore);
  // Resetting zoom reveals appended points
  zChart.resetZoom();
  await zChart.flush();
  const zCircles = (
    zEnv.lastScene!.root.children.find((node) => node.id === 'series-zt') as GroupNode
  ).children.filter((c): c is CircleNode => c.kind === 'circle');
  expect(zCircles).toHaveLength(6);
  zChart.dispose();
});

it('handles streaming boundaries: empty append no-op, pre-flush append+setZoom, hover clear, selection pruning, update/replace reset, and disposed guards', async () => {
  const env = createFakeEnv();
  const tooltips: unknown[] = [];
  const revisions: number[] = [];
  const host: HostEnvironment = {
    ...env.host,
    setTooltip: (state) => tooltips.push(state),
  };
  const chart = new BuiltinChart(
    '#c',
    {
      type: 'line',
      id: 's',
      data: [
        [0, 10],
        [1, 20],
        [2, 30],
      ],
      zoom: true,
      stream: { maxPoints: 3 },
      tooltip: { trigger: 'item' },
      interaction: { selection: 'multiple', hover: true },
    },
    undefined,
    { adapter: env.adapter, host },
  );
  chart.on('rendered', (e) => revisions.push(e.revision));
  await chart.flush();
  const revAfterInit = revisions.at(-1)!;

  // Empty batch is a complete no-op
  chart.append([]);
  await chart.flush();
  expect(revisions.at(-1)).toBe(revAfterInit);

  // Hover + select first point (key 0) and third point (key 2)
  const group = () =>
    env.lastScene!.root.children.find((node) => node.id === 'series-s') as GroupNode;
  const circles = () => group().children.filter((c): c is CircleNode => c.kind === 'circle');
  const first = circles()[0]!;
  const third = circles()[2]!;
  env.pointer!.onMove(first.cx, first.cy);
  expect(tooltips.at(-1)).not.toBeNull();
  env.pointer!.onClick(first.cx, first.cy);
  env.pointer!.onClick(third.cx, third.cy);
  await chart.flush();

  // Pre-flush append([3, 40]) + setZoom([2, 3]) clamps against newly appended domain [1, 3]
  const zoomEvents: Array<{ ranges: Readonly<Record<string, readonly [number, number]>> }> = [];
  chart.on('zoom', (e) => zoomEvents.push(e));
  chart.append([3, 40]);
  chart.setZoom({ x: [2, 4] });
  await chart.flush();
  expect(zoomEvents.at(-1)!.ranges['x']).toEqual([2, 3]);
  // Stale tooltip cleared on streaming commit
  expect(tooltips.at(-1)).toBeNull();

  // Evicting key 0 leaves key 2 selected and visible
  const visibleCircles = circles();
  expect(visibleCircles).toHaveLength(3);

  // update({ data }) and replace() reset stream ring
  chart.update({
    data: [
      [10, 1],
      [11, 2],
    ],
  });
  await chart.flush();
  expect(circles()).toHaveLength(2);

  chart.replace({
    type: 'line',
    id: 's',
    data: [[20, 5]],
    zoom: true,
    stream: { maxPoints: 3 },
  });
  await chart.flush();
  expect(circles()).toHaveLength(1);

  // Disposing blocks subsequent append/setZoom/resetZoom
  chart.dispose();
  expect(() => chart.append([21, 6])).toThrow(/disposed/i);
  expect(() => chart.setZoom({ x: [0, 10] })).toThrow(/disposed/i);
  expect(() => chart.resetZoom()).toThrow(/disposed/i);
});

it('handles descending X, empty zoom gaps, out-of-range zoom, disabled zoom, depth cap dedup, and legend-to-plot grab cursor', async () => {
  // Disabled zoom throws unsupported
  const noZoomEnv = createFakeEnv();
  const noZoom = new BuiltinChart(
    '#c',
    { type: 'line', data: [1, 2, 3], animation: false },
    undefined,
    { adapter: noZoomEnv.adapter, host: noZoomEnv.host },
  );
  expect(() => noZoom.setZoom({ x: [0, 1] } as never)).toThrow(/Zoom is not enabled/);
  expect(() => noZoom.resetZoom()).toThrow(/Zoom is not enabled/);
  noZoom.dispose();

  // Descending monotonic X line zooms, decimates, and hit-tests accurately
  const descEnv = createFakeEnv();
  const n = 5000;
  const desc = new BuiltinChart(
    '#c',
    {
      type: 'line',
      id: 'd',
      data: Array.from({ length: n }, (_, i) => [n - 1 - i, Math.sin(i * 0.1) * 10] as const),
      axes: { x: { min: 0, max: n - 1 }, y: { min: -12, max: 12 } },
      zoom: true,
    },
    undefined,
    { adapter: descEnv.adapter, host: descEnv.host },
  );
  desc.setZoom({ x: [2500, 2520] });
  await desc.flush();
  const descGroup = descEnv.lastScene!.root.children.find(
    (node) => node.id === 'series-d',
  ) as GroupNode;
  const descCircles = descGroup.children.filter((c): c is CircleNode => c.kind === 'circle');
  expect(descCircles.length).toBeGreaterThanOrEqual(20);
  const hits: number[] = [];
  desc.on('click', (e) => hits.push(e.dataIndex));
  const mid = descCircles[10]!;
  descEnv.pointer!.onClick(mid.cx, mid.cy);
  expect(hits).toHaveLength(1);

  // Depth cap does not emit duplicate zoom events
  const zooms: number[] = [];
  desc.on('zoom', () => zooms.push(1));
  desc.setZoom({ x: [2500, 2500.0001] });
  desc.setZoom({ x: [2500, 2500.0001] });
  expect(zooms).toHaveLength(1);
  desc.dispose();

  // Cluster gap and out-of-range zoom return no crashes and null hit tests
  const gapEnv = createFakeEnv();
  const gap = new BuiltinChart(
    '#c',
    {
      type: 'line',
      id: 'g',
      data: [
        [0, 1],
        [100, 5],
        [1000, 2],
        [1100, 8],
      ],
      axes: { x: { min: 0, max: 2000 }, y: { min: 0, max: 10 } },
      zoom: true,
    },
    undefined,
    { adapter: gapEnv.adapter, host: gapEnv.host },
  );
  gap.setZoom({ x: [400, 600] });
  await gap.flush();
  const gapGroup = gapEnv.lastScene!.root.children.find(
    (node) => node.id === 'series-g',
  ) as GroupNode;
  // Segment spans viewport so line path is still rendered
  expect(gapGroup.children.some((c) => c.kind === 'path')).toBe(true);

  gap.setZoom({ x: [1500, 1900] });
  await gap.flush();
  const emptyClicks: number[] = [];
  gap.on('click', (e) => emptyClicks.push(e.dataIndex));
  gapEnv.pointer!.onClick(400, 200);
  expect(emptyClicks).toHaveLength(0);
  gap.dispose();

  // Moving from interactive legend into zoom+pan plot restores 'grab' cursor
  const curEnv = createFakeEnv();
  const cursors: string[] = [];
  const curChart = new BuiltinChart(
    '#c',
    {
      type: 'line',
      data: [
        [0, 1],
        [10, 10],
      ],
      axes: { x: { min: 0, max: 10 }, y: { min: 0, max: 10 } },
      legend: { enabled: true, position: 'top', interactive: true },
      zoom: { axes: ['x'], pan: true },
    },
    undefined,
    {
      adapter: curEnv.adapter,
      host: { ...curEnv.host, setCursor: (c) => cursors.push(c) },
    },
  );
  await curChart.flush();
  const legendGroup = curEnv.lastScene!.root.children.find((n) => n.id === 'legend') as GroupNode;
  const item = (legendGroup.children[0] as GroupNode).children[0] as { x: number; y: number };
  curEnv.pointer!.onMove(item.x + 2, item.y + 2);
  expect(cursors.at(-1)).toBe('pointer');
  curEnv.pointer!.onMove(300, 200);
  expect(cursors.at(-1)).toBe('grab');
  curChart.dispose();
});

it.each(['linear', 'time'] as const)(
  'keeps encoded streaming strokes on a %s axis through eviction, zoom and palette updates',
  async (type) => {
    const env = createFakeEnv();
    const x = (i: number) => (type === 'time' ? new Date(1700000000000 + i * 60000) : i);
    const row = (i: number) => ({ x: x(i), y: i % 5, group: i === 280 ? 'alert' : 'normal' });
    const chart = new BuiltinChart(
      '#c',
      {
        type: 'line',
        axes: { x: { type } },
        data: Array.from({ length: 300 }, (_, i) => row(i)),
        encode: { x: 'x', y: 'y', color: 'group' },
        palette: ['#114477', '#cc3322'],
        stream: { maxPoints: 300 },
        zoom: true,
        animation: false,
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    const check = async (base = '#114477', alert = '#cc3322') => {
      await chart.flush();
      const svg = await chart.export('svg');
      expect(svg.includes(`stroke="${base}"`)).toBe(true);
      expect(svg.includes(`stroke="${alert}"`)).toBe(true);
    };
    try {
      await check();
      chart.append(row(300));
      await check();
      chart.setZoom({ x: [x(270), x(290)] });
      await check();
      chart.update({ palette: ['#112233', '#445566'] });
      await check('#112233', '#445566');
      chart.resetZoom();
      await check('#112233', '#445566');
    } finally {
      chart.dispose();
    }
  },
);

describe('visible data export and labels', () => {
  it('exports only visible anchors and encoded fields, preserving source indices', async () => {
    const chart = new BuiltinChart(
      '#c',
      {
        type: 'scatter',
        id: 's',
        name: 'Points',
        zoom: true,
        data: [
          { x: 0, y: 1, secret: 'private' },
          { x: 1, y: 5, secret: 'hidden' },
          { x: 2, y: 3, secret: 'more' },
        ],
        encode: { x: 'x', y: 'y' },
      },
      undefined,
      createFakeEnv(),
    );
    chart.setZoom({ x: [0.5, 1.5] });
    expect(JSON.parse(await chart.export('json'))).toEqual([
      { seriesId: 's', seriesName: 'Points', dataIndex: 1, key: 1, value: 5, x: 1, y: 5 },
    ]);
    expect(await chart.export('csv')).toBe(
      'seriesId,seriesName,dataIndex,key,value,x,y\r\ns,Points,1,1,5,1,5',
    );
    chart.resetZoom();
    expect(JSON.parse(await chart.export('json'))).toHaveLength(3);
    await expect(chart.export('csv' as never, { scale: 2 })).rejects.toMatchObject({
      path: 'export.scale',
    });
    chart.dispose();
  });
  it('quotes CSV cells, guards formulas and keeps JSON strings intact', async () => {
    const chart = new BuiltinChart(
      '#c',
      { type: 'bar', labels: ['=2+2', 'a,"b"\nnew'], data: [-1, 5], dataLabels: true },
      undefined,
      createFakeEnv(),
    );
    const csv = await chart.export('csv');
    expect(csv).toContain("'=2+2");
    expect(csv).toContain('"a,""b""\nnew"');
    expect(JSON.parse(await chart.export('json'))[0].x).toBe('=2+2');
    expect(await chart.export('svg')).toContain('font-size="11"');
    chart.dispose();
  });
  it('uses the retained streaming window', async () => {
    const chart = new BuiltinChart(
      '#c',
      {
        type: 'line',
        data: [
          [0, 1],
          [1, 2],
        ],
        stream: { maxPoints: 2 },
      },
      undefined,
      createFakeEnv(),
    );
    chart.append([2, 3]);
    expect(JSON.parse(await chart.export('json'))).toMatchObject([{ value: 2 }, { value: 3 }]);
    chart.dispose();
  });
  it('validates dataLabels tokens eagerly and supports incremental update/reset patches', async () => {
    expect(
      () =>
        new BuiltinChart(
          '#c',
          { type: 'bar', data: [1, 2], dataLabels: { style: { color: '$nope' } } },
          undefined,
          createFakeEnv(),
        ),
    ).toThrow(/Unknown theme token 'nope'/);

    const chart = new BuiltinChart(
      '#c',
      { type: 'bar', locale: 'en-US', data: [1, 3], dataLabels: true },
      undefined,
      createFakeEnv(),
    );
    expect(await chart.export('svg')).toContain('>1</text>');
    chart.update({
      dataLabels: {
        position: 'outside',
        show: 'both',
        style: { fontSize: 13, background: 'transparent' },
      },
    });
    const svg = await chart.export('svg');
    expect(svg).toContain('font-size="13"');
    expect(svg).toContain('1 (25%)');
    expect(() => chart.update({ dataLabels: { style: { background: '$missing-bg' } } })).toThrow(
      /Unknown theme token 'missing-bg'/,
    );
    // Atomic rollback leaves the previous valid render intact.
    expect(await chart.export('svg')).toContain('1 (25%)');
    chart.update({ dataLabels: null });
    expect(await chart.export('svg')).not.toContain('1 (25%)');
    chart.dispose();
  });
});
