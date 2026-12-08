import { describe, expect, it } from 'vitest';
import type { HostEnvironment } from '../adapter/dom-host.js';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import { Chart as InternalCoreChart } from '../chart/chart.js';
import { OrdinateError } from '../diagnostics/errors.js';
import { Chart as RootChart, OrdinateError as RootError } from '../index.js';
import { createRegistry } from '../registry/registry.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { Chart as AllChart, OrdinateError as AllError, all } from './all.js';
import { Chart as BuiltinChart } from './builtin-chart.js';
import { a11y, annotations, axis, legend, title, tooltip } from './components.js';
import { Chart as CoreChart, OrdinateError as CoreError } from './core.js';
import { canvas, svg } from './renderers.js';
import { bar, line, pie } from './series.js';

function createTestHostEnv() {
  let lastRender = false;
  const adapter: GraphicsAdapter = {
    measurer: createApproximateMeasurer(),
    mount() {},
    render() {
      lastRender = true;
    },
    resize() {},
    hitTest() {
      return null;
    },
    async toBlob() {
      return new Blob(['png'], { type: 'image/png' });
    },
    dispose() {},
  };
  const host: HostEnvironment = {
    element: {} as HTMLElement,
    devicePixelRatio: 1,
    measure: () => ({ width: 320, height: 200 }),
    observeResize: () => () => {},
    bindPointer: () => () => {},
    dispose() {},
  };
  return { adapter, host, rendered: () => lastRender };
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
    expect(fullReg.list('series')).toEqual(['bar', 'line', 'pie']);
    expect(fullReg.list('renderer')).toEqual(['canvas', 'svg']);
    expect(all.id).toBe('ordinate-all');
  });
});
