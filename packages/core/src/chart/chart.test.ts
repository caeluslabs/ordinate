import { describe, expect, it, vi } from 'vitest';
import type { HostEnvironment, PointerHandlers } from '../adapter/dom-host.js';
import type { AdapterInit, GraphicsAdapter, RasterRequest } from '../adapter/graphics-adapter.js';
import { OrdinateError } from '../diagnostics/errors.js';
import { hitTest } from '../scene/hit-test.js';
import type { GroupNode, RectNode, Scene, SceneNode } from '../scene/types.js';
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
    expect(() => chart.update({ axes: { y: { type: 'log' } } })).toThrow(OrdinateError);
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
});
