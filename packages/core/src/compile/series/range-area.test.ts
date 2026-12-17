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
import type { CircleNode, GroupNode, PathNode, Scene } from '../../scene/types.js';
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

describe('rangeArea validation and errors', () => {
  it('rejects partial null pairs, low > high, encode.color, smooth+step, and invalid log values', () => {
    expect(() => normalizeOptions({ type: 'rangeArea', data: [['Jan', 10, null]] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[0][2]' }),
    );

    expect(() => normalizeOptions({ type: 'rangeArea', data: [['Jan', 40, 20]] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[0][1]' }),
    );

    expect(() =>
      normalizeOptions({
        type: 'rangeArea',
        data: [{ x: 'Jan', lo: 1, hi: 2, c: 'red' }],
        encode: { x: 'x', low: 'lo', high: 'hi', color: 'c' },
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'encode.color' }));

    expect(() =>
      normalizeOptions({
        type: 'rangeArea',
        data: [['Jan', 1, 2]],
        smooth: true,
        step: 'after',
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'step' }));

    for (const extra of [
      'stack',
      'area',
      'orientation',
      'decimation',
      'innerRadius',
      'bins',
    ] as const) {
      const value =
        extra === 'stack'
          ? 's'
          : extra === 'orientation'
            ? 'horizontal'
            : extra === 'decimation'
              ? 'off'
              : extra === 'innerRadius'
                ? '50%'
                : extra === 'bins'
                  ? 4
                  : true;
      expect(() =>
        normalizeOptions({ type: 'rangeArea', data: [['A', 1, 2]], [extra]: value }),
      ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: extra }));
    }

    const logBad = normalizeOptions({
      type: 'rangeArea',
      data: [['A', 0, 10]],
      axes: { y: { type: 'log' } },
    });
    expect(() => prepareData(logBad)).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'axes.y' }),
    );
  });
});

describe('rangeArea rendering, curves, gaps, axes, and Chart lifecycle', () => {
  it('uses source indices for a keyed band bounded by gaps', () => {
    const { anchors, interactionMeta } = render({
      id: 'band',
      type: 'rangeArea',
      dataKey: 'k',
      data: [null, 1, 2, null].map((lo, i) => ({
        k: 'k' + i,
        x: i,
        lo,
        hi: lo === null ? null : lo + 1,
      })),
      encode: { x: 'x', low: 'lo', high: 'hi' },
    });
    const index = interactionMeta.series.get('band')!.markerlessAnchors!;
    expect(index.size).toBe(2);
    expect(index.has(0)).toBe(false);
    expect(index.has(3)).toBe(false);
    for (const [i, anchor] of anchors.entries()) {
      expect(anchor.key).toBe('k' + (i + 1));
      expect(index.get(i + 1)).toEqual({ x: anchor.x, y: anchor.y });
    }
  });

  it('renders closed band paths split on null gaps, isolated point markers, and curve variants', () => {
    const pos = render({
      type: 'rangeArea',
      id: 'ra',
      data: [
        ['D1', 10, 20],
        ['D2', 14, 28],
        ['D3', null, null],
        ['D4', 18, 26],
        ['D5', null, null],
        ['D6', 12, 24],
        ['D7', 16, 30],
      ],
      smooth: true,
      style: { opacity: 0.3, stroke: '#1d4ed8', strokeWidth: 1.5 },
      states: { hover: { opacity: 0.5 }, dimmed: { opacity: 0.1 } },
    });
    const rec = render({
      type: 'rangeArea',
      id: 'ra',
      data: [
        { d: 'D1', lo: 10, hi: 20 },
        { d: 'D2', lo: 14, hi: 28 },
        { d: 'D3', lo: null, hi: null },
        { d: 'D4', lo: 18, hi: 26 },
        { d: 'D5', lo: null, hi: null },
        { d: 'D6', lo: 12, hi: 24 },
        { d: 'D7', lo: 16, hi: 30 },
      ],
      encode: { x: 'd', low: 'lo', high: 'hi' },
      smooth: true,
      style: { opacity: 0.3, stroke: '#1d4ed8', strokeWidth: 1.5 },
      states: { hover: { opacity: 0.5 }, dimmed: { opacity: 0.1 } },
    });
    expect(toSvg(pos.scene)).toBe(toSvg(rec.scene));

    const group = pos.scene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-ra',
    )!;
    const paths = group.children.filter((c): c is PathNode => c.kind === 'path');
    const circles = group.children.filter((c): c is CircleNode => c.kind === 'circle');
    expect(paths).toHaveLength(2);
    expect(paths[0]!.d).toContain(' C ');
    expect(paths[0]!.d.endsWith(' Z')).toBe(true);
    expect(paths[0]!.style?.stroke).toBe('#1d4ed8');
    // Isolated valid pair D4 renders as a midpoint marker
    expect(circles).toHaveLength(1);
    expect(pos.anchors.map((a) => a.value)).toEqual([15, 21, 22, 18, 23]);

    const hovered = applyInteractionStates(pos.scene, pos.interactionMeta, {
      hovered: { seriesId: 'ra', dataIndex: 0 },
    });
    const hGroup = hovered.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-ra',
    )!;
    expect(hGroup.children.find((c): c is PathNode => c.kind === 'path')?.style?.opacity).toBe(0.5);
    expect(hGroup.children.some((c) => c.kind === 'circle' && c.id === 'active-marker-0')).toBe(
      true,
    );

    const selectedOther = applyInteractionStates(pos.scene, pos.interactionMeta, {
      selected: new Set([markStateKey('other', 0)]),
    });
    const dGroup = selectedOther.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-ra',
    )!;
    expect(dGroup.children.find((c): c is PathNode => c.kind === 'path')?.style?.opacity).toBe(0.1);
  });

  it('supports step curves, time/log axes, and bounded plot clipping', () => {
    const stepped = render({
      type: 'rangeArea',
      id: 'st',
      step: 'after',
      data: [
        [new Date('2026-01-01'), 10, 100],
        [new Date('2026-01-02'), 20, 200],
        [new Date('2026-01-03'), 40, 400],
      ],
      axes: { y: { type: 'log', min: 15, max: 300 } },
    });
    const group = stepped.scene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-st',
    )!;
    expect(group.clip).toEqual(stepped.layout.plot);
    const band = group.children.find((c): c is PathNode => c.kind === 'path')!;
    expect(band.d).toContain(' L ');
    expect(band.d.endsWith(' Z')).toBe(true);
  });

  it('supports axis tooltips, ARIA dataTable, and handles empty data cleanly', async () => {
    const env = createHeadlessChartEnv(500, 300);
    const chart = new BuiltinChart(
      '#c',
      {
        type: 'rangeArea',
        id: 'band',
        name: 'Confidence',
        data: [
          ['Jan', 10, 20],
          ['Feb', 15, 35],
          ['Mar', 18, 30],
        ],
        aria: { keyboard: true, dataTable: true },
        animation: false,
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();

    expect(env.aria?.dataTable?.headers).toEqual(['Category', 'Range']);
    expect(env.aria?.dataTable?.rows).toEqual([
      ['Jan', '10–20'],
      ['Feb', '15–35'],
      ['Mar', '18–30'],
    ]);

    env.pointer!.onMove(250, 150);
    expect(env.tooltips.at(-1)?.title).toBe('Feb');
    expect(env.tooltips.at(-1)?.rows).toEqual([
      expect.objectContaining({ label: 'Confidence', value: '15–35' }),
    ]);

    chart.replace({ type: 'rangeArea', id: 'band', data: [], animation: false });
    await chart.flush();
    const svg = await chart.export('svg');
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg).not.toContain('NaN');
    chart.dispose();
  });
});
