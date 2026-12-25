import { describe, expect, it, vi } from 'vitest';
import type { GraphicsAdapter } from '../../adapter/graphics-adapter.js';
import type { HostEnvironment } from '../../adapter/dom-host.js';
import type { DataEvent } from '../../api/ordinate-api.js';
import type { TooltipState } from '../../chart/tooltip.js';
import { Chart as BuiltinChart } from '../../entries/builtin-chart.js';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import { hitTest } from '../../scene/hit-test.js';
import type { ArcNode, GroupNode, PathNode, Scene } from '../../scene/types.js';
import { createApproximateMeasurer } from '../../text/measurer.js';

function makeEnv(width = 480, height = 320) {
  let lastScene: Scene | null = null;
  let onClick: ((x: number, y: number) => void) | undefined;
  let onMove: ((x: number, y: number) => void) | undefined;
  const setTooltip = vi.fn<(state: TooltipState | null) => void>();
  const adapter: GraphicsAdapter = {
    measurer: createApproximateMeasurer(),
    mount: () => {},
    render: (scene) => {
      lastScene = scene;
    },
    resize: () => {},
    hitTest: (x, y) => (lastScene ? hitTest(lastScene, x, y) : null),
    toBlob: () => Promise.reject(new Error('not implemented')),
    dispose: () => {},
  };
  const host: HostEnvironment = {
    element: {} as HTMLElement,
    devicePixelRatio: 1,
    measure: () => ({ width, height }),
    observeResize: () => () => {},
    setTooltip,
    bindPointer: (handlers) => {
      onClick = (x, y) => handlers.onClick(x, y);
      onMove = (x, y) => handlers.onMove(x, y);
      return () => {};
    },
  };
  return {
    services: { adapter, host },
    getScene: () => lastScene!,
    click: (x: number, y: number) => onClick?.(x, y),
    move: (x: number, y: number) => onMove?.(x, y),
    setTooltip,
  };
}

function seriesGroup(scene: Scene): GroupNode {
  return scene.root.children.find(
    (node): node is GroupNode => node.kind === 'group' && node.id?.startsWith('series-') === true,
  )!;
}

describe('funnel and polarBar series', () => {
  it('validates invalid options and supports numeric, item, and encoded record data', () => {
    expect(() => normalizeOptions({ type: 'funnel', data: [10, 5], axes: {} })).toThrow(
      expect.objectContaining({ path: 'axes' }),
    );
    expect(() =>
      normalizeOptions({ type: 'funnel', data: [10, 5], tooltip: { trigger: 'axis' } }),
    ).toThrow(expect.objectContaining({ path: 'tooltip.trigger' }));
    expect(() => normalizeOptions({ type: 'funnel', data: [-1, 5] })).toThrow(
      expect.objectContaining({ path: 'data[0]' }),
    );
    expect(() => normalizeOptions({ type: 'polarBar', data: [10, 5], axes: {} })).toThrow(
      expect.objectContaining({ path: 'axes' }),
    );
    expect(() =>
      normalizeOptions({
        type: 'polarBar',
        data: [10, 5],
        innerRadius: '80%',
        outerRadius: '40%',
      }),
    ).toThrow(expect.objectContaining({ path: 'innerRadius' }));

    expect(
      normalizeOptions({ type: 'funnel', labels: ['Visit', 'Paid'], data: [100, 20] }).series[0]
        .type,
    ).toBe('funnel');
    expect(
      normalizeOptions({
        type: 'polarBar',
        data: [
          { stage: 'N', count: 10 },
          { stage: 'S', count: 20 },
        ],
        encode: { name: 'stage', value: 'count' },
      }).series[0].type,
    ).toBe('polarBar');
  });

  it('renders proportional funnel stages and supports click and tooltip', async () => {
    const svg = renderToSVG(
      {
        type: 'funnel',
        data: [
          { name: 'Visitors', value: 1000 },
          { name: 'Signups', value: 400 },
          { name: 'Customers', value: 100 },
        ],
      },
      { width: 480, height: 300 },
    );
    expect(svg).toContain('>Visitors<');
    expect(svg).toContain('>Signups<');
    expect(svg).toContain('>Customers<');
    expect(svg.match(/<path /g)).toHaveLength(3);
    expect(svg).not.toMatch(/NaN|Infinity/);

    // Zero-only funnel produces no stage paths.
    const emptySvg = renderToSVG(
      { type: 'funnel', data: [{ name: 'None', value: 0 }] },
      { width: 480, height: 300 },
    );
    expect(emptySvg).not.toContain('<path ');

    // Interactive click and tooltip via Chart.
    const env = makeEnv();
    const chart = new BuiltinChart(
      '#f',
      {
        type: 'funnel',
        id: 'pipe',
        data: [
          { name: 'Lead', value: 100 },
          { name: 'Won', value: 50 },
        ],
      },
      undefined,
      env.services,
    );
    await chart.flush();
    const clicks: DataEvent<never>[] = [];
    chart.on('click', (e) => clicks.push(e));
    const hitPath = seriesGroup(env.getScene()).children.find(
      (n): n is PathNode => n.kind === 'path' && n.ref?.dataIndex === 1,
    )!;
    const poly = hitPath.hitPolygons![0]!;
    let hx = 0;
    let hy = 0;
    for (let i = 0; i < poly.length; i += 2) {
      hx += poly[i]!;
      hy += poly[i + 1]!;
    }
    hx /= poly.length / 2;
    hy /= poly.length / 2;
    env.move(hx, hy);
    expect(env.setTooltip).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'Won',
        rows: [expect.objectContaining({ value: '50' })],
      }),
    );
    env.click(hx, hy);
    expect(clicks).toHaveLength(1);
    expect(clicks[0]).toMatchObject({ seriesId: 'pipe', dataIndex: 1, value: 50 });
    chart.dispose();
  });

  it('renders proportional radial polarBar arcs with reference rings and interaction', async () => {
    const svg = renderToSVG(
      {
        type: 'polarBar',
        labels: ['North', 'East', 'South', 'West'],
        data: [100, 50, 0, 25],
        innerRadius: '20%',
        outerRadius: '90%',
      },
      { width: 400, height: 320 },
    );
    // 3 non-zero arcs (slot with value 0 omitted) + 2 concentric reference rings.
    expect(svg.match(/<path /g)).toHaveLength(3);
    expect(svg.match(/<circle /g)).toHaveLength(2);
    expect(svg).toContain('>North<');
    expect(svg).toContain('>South<');
    expect(svg).not.toMatch(/NaN|Infinity/);

    const env = makeEnv(400, 320);
    const chart = new BuiltinChart(
      '#pb',
      {
        type: 'polarBar',
        id: 'wind',
        data: [
          { name: 'N', value: 80 },
          { name: 'E', value: 40 },
          { name: 'S', value: 60 },
        ],
      },
      undefined,
      env.services,
    );
    await chart.flush();
    const arcs = seriesGroup(env.getScene()).children.filter((n): n is ArcNode => n.kind === 'arc');
    expect(arcs).toHaveLength(3);
    // Outer radius scales linearly with value from the shared innerRadius.
    const r0 = arcs[0]!.outerRadius - arcs[0]!.innerRadius;
    const r1 = arcs[1]!.outerRadius - arcs[1]!.innerRadius;
    expect(r1 / r0).toBeCloseTo(0.5, 2);

    const clicks: DataEvent<never>[] = [];
    chart.on('click', (e) => clicks.push(e));
    const a = arcs[0]!;
    const mid = (a.startAngle + a.endAngle) / 2;
    const mr = (a.innerRadius + a.outerRadius) / 2;
    const ax = a.cx + mr * Math.sin(mid);
    const ay = a.cy - mr * Math.cos(mid);
    env.move(ax, ay);
    expect(env.setTooltip).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'N',
        rows: [expect.objectContaining({ value: '80' })],
      }),
    );
    env.click(ax, ay);
    expect(clicks).toHaveLength(1);
    expect(clicks[0]).toMatchObject({ seriesId: 'wind', dataIndex: 0, value: 80 });
    chart.dispose();
  });
});
