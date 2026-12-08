import { describe, expect, it, vi } from 'vitest';
import type { HostEnvironment, PointerHandlers } from '../adapter/dom-host.js';
import type { AdapterInit, GraphicsAdapter, RasterRequest } from '../adapter/graphics-adapter.js';
import { OrdinateError } from '../diagnostics/errors.js';
import { hitTest } from '../scene/hit-test.js';
import type { Scene } from '../scene/types.js';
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
    tooltips,
    blobRequests,
    setSize(w: number, h: number) {
      width = w;
      height = h;
      resizeCb?.();
    },
    get pointer() {
      return pointer;
    },
  };
}

describe('Chart', () => {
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

  it('rejects live svg renderer without falling back', () => {
    const env = createFakeEnv();
    expect(
      () =>
        new Chart(
          '#chart',
          { type: 'bar', data: [1, 2] },
          { renderer: 'svg' },
          { adapter: env.adapter, host: env.host },
        ),
    ).toThrow(OrdinateError);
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

    // Dispose rejects further calls
    chart.dispose();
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
});
