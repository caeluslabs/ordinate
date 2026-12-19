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
  CircleNode,
  GroupNode,
  PathNode,
  RectNode,
  Scene,
  SceneNode,
} from '../../scene/types.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import { compileScene } from '../compile-scene.js';
import { computeBoxplotSummary } from './boxplot.js';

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

describe('computeBoxplotSummary', () => {
  it('interpolates finite quartiles across extreme signed samples', () => {
    expect(computeBoxplotSummary([-1e308, 1e308])).toMatchObject({
      q1: -5e307,
      median: 0,
      q3: 5e307,
    });
  });

  it('computes R-7 quartiles, Tukey 1.5xIQR clamped whiskers, and outliers', () => {
    expect(computeBoxplotSummary([10, 20, 30, 40, 50])).toEqual({
      min: 10,
      q1: 20,
      median: 30,
      q3: 40,
      max: 50,
    });

    // Even length interpolation + high outlier (50 > 27.5 + 1.5*7.5 = 38.75) and low outlier (1 < 20 - 11.25 = 8.75)
    const summary = computeBoxplotSummary([1, 20, 22, 24, 26, 28, 30, 50]);
    expect(summary.q1).toBeCloseTo(21.5);
    expect(summary.median).toBeCloseTo(25);
    expect(summary.q3).toBeCloseTo(28.5);
    expect(summary.min).toBe(20);
    expect(summary.max).toBe(30);
    expect(summary.outliers).toEqual([1, 50]);
  });

  it('keeps min <= q1 and max >= q3 on extreme skewed 4-point distributions', () => {
    const s = computeBoxplotSummary([1, 100, 100, 100]);
    expect(s.min).toBeLessThanOrEqual(s.q1);
    expect(s.q1).toBeLessThanOrEqual(s.median);
    expect(s.median).toBeLessThanOrEqual(s.q3);
    expect(s.q3).toBeLessThanOrEqual(s.max);
    expect(s.outliers).toEqual([1]);
  });
});

describe('boxplot validation and normalization', () => {
  it('rejects empty arrays, non-finite numbers, invalid ordering, mismatched labels, and disallowed options', () => {
    expect(() => normalizeOptions({ type: 'boxplot', data: [[]] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[0]' }),
    );

    expect(() => normalizeOptions({ type: 'boxplot', data: [[1, Number.NaN, 3]] })).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'data[0][1]' }),
    );

    expect(() =>
      normalizeOptions({
        type: 'boxplot',
        data: [{ min: 20, q1: 15, median: 25, q3: 30, max: 40 }],
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'data[0]' }));

    expect(() =>
      normalizeOptions({
        type: 'boxplot',
        labels: ['A', 'B'],
        data: [[1, 2, 3]],
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'labels' }));

    expect(() =>
      normalizeOptions({
        type: 'boxplot',
        labels: ['A'],
        data: [{ group: 'A', min: 1, q1: 2, med: 3, q3: 4, max: 5 }],
        encode: { x: 'group', min: 'min', q1: 'q1', median: 'med', q3: 'q3', max: 'max' },
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'labels' }));

    expect(() =>
      normalizeOptions({
        type: 'boxplot',
        data: [[1, 2, 3]],
        stack: 's',
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'stack' }));

    expect(() =>
      normalizeOptions({
        type: 'boxplot',
        data: [[1, 2, 3]],
        axes: { y: { type: 'category' } },
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-option', path: 'axes.y.type' }));
  });
});

describe('boxplot compilation, dodging, orientation, and interaction', () => {
  it('compiles vertical whisker/box/median/outlier geometry and expands domain for outliers', () => {
    const out = render({
      type: 'boxplot',
      id: 'lat',
      labels: ['API', 'DB'],
      data: [
        [1, 20, 22, 24, 26, 28, 30, 80],
        [15, 20, 25, 35, 45],
      ],
      style: { boxWidth: 28, medianColor: '#111111', whiskerWidth: 2, outlierRadius: 4 },
    });

    const axis = out.data.axes.get('y')!;
    expect(axis.type).toBe('linear');
    expect(axis.domain![0]).toBeLessThanOrEqual(1);
    expect(axis.domain![1]).toBeGreaterThanOrEqual(80);

    const nodes = flatten(out.scene.root);
    const rects = nodes.filter((n): n is RectNode => n.kind === 'rect' && n.ref !== undefined);
    const whiskers = nodes.filter(
      (n): n is PathNode => n.kind === 'path' && Boolean(n.id?.startsWith('whisker-')),
    );
    const medians = nodes.filter(
      (n): n is PathNode => n.kind === 'path' && Boolean(n.id?.startsWith('median-')),
    );
    const outliers = nodes.filter(
      (n): n is CircleNode => n.kind === 'circle' && Boolean(n.id?.startsWith('outlier-')),
    );

    expect(rects).toHaveLength(2);
    expect(rects[0]!.width).toBe(28);
    expect(whiskers).toHaveLength(2);
    expect(medians).toHaveLength(2);
    for (const path of [...whiskers, ...medians]) {
      expect(path.segments).toBeUndefined();
      expect(toSvg(out.scene)).toContain(`d="${path.d}"`);
      expect(structuredClone(path)).toEqual(path);
    }
    expect(medians[0]!.style?.stroke).toBe('#111111');
    expect(outliers).toHaveLength(2);
    expect(outliers[0]!.r).toBe(4);
    expect(toSvg(out.scene)).toContain('<svg');

    const summaryOut = render({
      type: 'boxplot',
      labels: ['A', 'B'],
      data: [
        { min: 10, q1: 20, median: 30, q3: 40, max: 50, outliers: [5, 70] },
        { min: 15, q1: 22, median: 28, q3: 36, max: 48 },
      ],
    });
    expect(summaryOut.data.axes.get('y')!.domain![0]).toBeLessThanOrEqual(5);
    expect(summaryOut.data.axes.get('y')!.domain![1]).toBeGreaterThanOrEqual(70);
  });

  it.each(['vertical', 'horizontal'])(
    'preserves full SVG data for dense %s boxes',
    (orientation) => {
      const raw = [1, 2, 3, 4, 5];
      const out = render({
        type: 'boxplot',
        orientation,
        data: Array.from({ length: 600 }, () => raw),
      });
      const paths = flatten(out.scene.root).filter(
        (n): n is PathNode =>
          n.kind === 'path' &&
          !!n.segments &&
          !!(n.id?.startsWith('whisker-') || n.id?.startsWith('median-')),
      );
      expect(paths).toHaveLength(1200);
      const svg = toSvg(out.scene);
      for (const path of paths.slice(0, 2)) {
        expect(path.d).not.toContain('undefined');
        expect(path.d.match(/-?[\d.]+/g)?.map(Number)).toEqual(path.segments);
        expect(svg).toContain(`d="${path.d}"`);
        expect(structuredClone(path)).toEqual(path);
      }
    },
  );

  it('supports horizontal orientation, dodging across multiple series, and record encode', () => {
    const out = render({
      series: [
        {
          type: 'boxplot',
          id: 'a',
          orientation: 'horizontal',
          data: [
            { group: 'Q1', min: 10, q1: 20, med: 30, q3: 40, max: 50 },
            { group: 'Q2', min: 15, q1: 25, med: 35, q3: 45, max: 55 },
          ],
          encode: { x: 'group', min: 'min', q1: 'q1', median: 'med', q3: 'q3', max: 'max' },
        },
        {
          type: 'boxplot',
          id: 'b',
          orientation: 'horizontal',
          data: [
            { group: 'Q1', min: 12, q1: 22, med: 32, q3: 42, max: 52 },
            { group: 'Q2', min: 18, q1: 28, med: 38, q3: 48, max: 58 },
          ],
          encode: { x: 'group', min: 'min', q1: 'q1', median: 'med', q3: 'q3', max: 'max' },
        },
      ],
    });

    const ga = out.scene.root.children.find((n): n is GroupNode => n.id === 'series-a')!;
    const gb = out.scene.root.children.find((n): n is GroupNode => n.id === 'series-b')!;
    const aRect = flatten(ga).find((n): n is RectNode => n.kind === 'rect')!;
    const bRect = flatten(gb).find((n): n is RectNode => n.kind === 'rect')!;
    expect(aRect.y).not.toBe(bRect.y);
    expect(aRect.width).toBeGreaterThan(0);
  });

  it('formats 5-number summary in tooltips and ARIA announcements', async () => {
    const env = createHeadlessChartEnv();
    const chart = new BuiltinChart(
      '#c',
      {
        type: 'boxplot',
        id: 'bp',
        animation: false,
        labels: ['API'],
        data: [{ min: 10, q1: 20, median: 30, q3: 40, max: 50 }],
        aria: { keyboard: true, dataTable: true },
      },
      undefined,
      { adapter: env.adapter, host: env.host },
    );
    await chart.flush();

    expect(env.aria?.dataTable?.headers).toEqual(['Category', 'Summary']);
    expect(env.aria?.dataTable?.rows[0]).toEqual([
      'API',
      'Min 10 / Q1 20 / Med 30 / Q3 40 / Max 50',
    ]);

    const rect = flatten(env.lastScene!.root).find(
      (n): n is RectNode => n.kind === 'rect' && n.ref !== undefined,
    )!;
    env.pointer?.onMove(rect.x + rect.width / 2, rect.y + rect.height / 2);
    const tip = env.tooltips.at(-1);
    expect(tip?.title).toBe('API');
    expect(tip?.rows?.[0]?.value).toBe('Min 10 / Q1 20 / Med 30 / Q3 40 / Max 50');

    chart.dispose();
  });
});
