import { buildAriaModel, buildTooltipIndex } from '../chart/scene-indexes.js';
import { describe, expect, it, vi } from 'vitest';
import type { HostEnvironment, PointerHandlers } from '../adapter/dom-host.js';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import { Chart } from '../entries/builtin-chart.js';
import { resolveTooltip } from '../chart/tooltip.js';
import { prepareData } from '../data/engine.js';
import { pieLegendId } from '../layout/layout.js';
import { normalizeOptions } from '../normalize/normalize.js';
import type { AnyRow } from '../normalize/types.js';
import { hitTest } from '../scene/hit-test.js';
import { toSvg } from '../scene/to-svg.js';
import type { GroupNode, Scene } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { compileScene, markStateKey, type CompileInteractionState } from './compile-scene.js';

const measurer = createApproximateMeasurer();
const WIDTH = 480;
const HEIGHT = 300;

interface GoldenFixture {
  readonly name: string;
  readonly options: AnyRow;
  readonly hidden?: readonly string[];
  readonly interaction?: CompileInteractionState;
}

const GOLDEN_FIXTURES: readonly GoldenFixture[] = [
  {
    name: 'heatmap',
    options: {
      locale: 'en-US',
      labels: ['08', '09', '10', '11'],
      series: [
        { type: 'heatmap', name: 'Mon', data: [0, 3, null, 9] },
        { type: 'heatmap', name: 'Tue', data: [-1, 2, 7, 6] },
      ],
    },
  },
  {
    name: 'radar-comparison',
    options: {
      locale: 'en-US',
      labels: ['Quality', 'Design', 'Support', 'Value', 'Speed'],
      radar: { max: 100 },
      series: [
        { type: 'radar', name: 'Atlas', area: true, data: [75, 45, 68, 94, 70] },
        { type: 'radar', name: 'Nova', data: [85, 70, 54, 72, 44] },
      ],
    },
  },
  {
    name: 'bubble-area',
    options: {
      locale: 'en-US',
      type: 'scatter',
      encode: { x: 'x', y: 'y', size: 'n' },
      data: [
        { x: 1, y: 2, n: 1 },
        { x: 2, y: 4, n: 4 },
        { x: 3, y: 3, n: 9 },
      ],
      axes: { x: { min: 0, max: 4 }, y: { min: 0, max: 5 } },
    },
  },
  {
    name: 'scatter-shapes',
    options: {
      locale: 'en-US',
      series: [
        {
          type: 'scatter',
          id: 'dots',
          data: [
            [-3, 2],
            [3, 1],
          ],
        },
        {
          type: 'scatter',
          id: 'squares',
          style: { shape: 'square', opacity: 0.7 },
          data: [
            [-2, 1],
            [1, 3],
          ],
        },
        {
          type: 'scatter',
          id: 'diamonds',
          style: { shape: 'diamond', radius: 6 },
          data: [
            [1, 1],
            [2, -1],
          ],
        },
      ],
    },
  },
  // --- Bar family ---
  {
    name: 'bar-vertical-basic',
    options: { type: 'bar', locale: 'en-US', labels: ['Jan', 'Feb', 'Mar'], data: [120, 240, 180] },
  },
  {
    name: 'bar-horizontal-basic',
    options: {
      type: 'bar',
      locale: 'en-US',
      orientation: 'horizontal',
      labels: ['Alpha', 'Beta', 'Gamma'],
      data: [45, 90, 60],
    },
  },
  {
    name: 'bar-negative-mixed',
    options: {
      type: 'bar',
      locale: 'en-US',
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      data: [30, -45, 60, -15],
    },
  },
  {
    name: 'bar-dodged-multi',
    options: {
      locale: 'en-US',
      labels: ['Q1', 'Q2', 'Q3'],
      series: [
        { id: 'y24', name: '2024', type: 'bar', data: [40, 70, 55] },
        { id: 'y25', name: '2025', type: 'bar', data: [60, 50, 85] },
      ],
    },
  },
  {
    name: 'bar-stacked-normal',
    options: {
      locale: 'en-US',
      labels: ['Q1', 'Q2', 'Q3'],
      series: [
        { id: 'a', name: 'A', type: 'bar', stack: 'total', data: [30, 50, 40] },
        { id: 'b', name: 'B', type: 'bar', stack: 'total', data: [20, 35, 25] },
      ],
    },
  },
  {
    name: 'bar-stacked-normal-neg-pos',
    options: {
      locale: 'en-US',
      labels: ['Jan', 'Feb', 'Mar'],
      series: [
        { id: 'a', name: 'A', type: 'bar', stack: 'net', data: [40, -30, 20] },
        { id: 'b', name: 'B', type: 'bar', stack: 'net', data: [-20, -25, 35] },
      ],
    },
  },
  {
    name: 'bar-stacked-percent',
    options: {
      locale: 'en-US',
      labels: ['East', 'West'],
      series: [
        { id: 's1', name: 'S1', type: 'bar', stack: 'share', stackMode: 'percent', data: [30, 80] },
        { id: 's2', name: 'S2', type: 'bar', stack: 'share', stackMode: 'percent', data: [70, 20] },
      ],
    },
  },
  {
    name: 'bar-stacked-percent-zero-total',
    options: {
      locale: 'en-US',
      labels: ['Zero', 'Half'],
      series: [
        { id: 's1', name: 'S1', type: 'bar', stack: 'p', stackMode: 'percent', data: [0, 50] },
        { id: 's2', name: 'S2', type: 'bar', stack: 'p', stackMode: 'percent', data: [0, 50] },
      ],
    },
  },
  {
    name: 'bar-rounded-outer-cap-promotion',
    options: {
      locale: 'en-US',
      labels: ['C1', 'C2', 'C3'],
      series: [
        {
          id: 'b1',
          name: 'Bottom',
          type: 'bar',
          stack: 's',
          data: [20, 30, 0],
          style: { borderRadius: 6 },
        },
        {
          id: 'b2',
          name: 'Mid',
          type: 'bar',
          stack: 's',
          data: [25, 0, 40],
          style: { borderRadius: 6 },
        },
        {
          id: 'b3',
          name: 'Top',
          type: 'bar',
          stack: 's',
          data: [0, 15, 30],
          style: { borderRadius: 6 },
        },
      ],
    },
  },
  {
    name: 'bar-encode-color',
    options: {
      locale: 'en-US',
      type: 'bar',
      data: [
        { item: 'A', val: 30, group: 'North' },
        { item: 'B', val: 65, group: 'South' },
        { item: 'C', val: 50, group: 'North' },
      ],
      encode: { x: 'item', y: 'val', color: 'group' },
    },
  },
  {
    name: 'bar-explicit-min-max',
    options: {
      type: 'bar',
      locale: 'en-US',
      labels: ['Jan', 'Feb', 'Mar'],
      data: [25, 55, 80],
      axes: { y: { min: 10, max: 90 } },
    },
  },
  {
    name: 'bar-tiny-values-1e-9',
    options: { type: 'bar', locale: 'en-US', labels: ['A', 'B', 'C'], data: [1e-9, 2e-9, 3e-9] },
  },
  {
    name: 'bar-huge-values-1e21',
    options: { type: 'bar', locale: 'en-US', labels: ['Neg', 'Pos'], data: [-1e21, 2e21] },
  },
  {
    name: 'bar-keyed-records',
    options: {
      locale: 'en-US',
      dataKey: 'id',
      data: [
        { id: 'r1', label: 'First', val: 18 },
        { id: 'r2', label: 'Second', val: 72 },
        { id: 'r3', label: 'Third', val: 44 },
      ],
      series: [{ id: 'bars', type: 'bar', encode: { x: 'label', y: 'val' } }],
    },
  },

  // --- Line / Area family ---
  {
    name: 'line-linear-basic',
    options: {
      type: 'line',
      locale: 'en-US',
      labels: ['D1', 'D2', 'D3', 'D4'],
      data: [12, 48, 25, 64],
    },
  },
  {
    name: 'line-monotone-smooth',
    options: {
      type: 'line',
      locale: 'en-US',
      smooth: true,
      labels: ['D1', 'D2', 'D3', 'D4', 'D5'],
      data: [10, 50, 50, 20, 45],
    },
  },
  {
    name: 'line-bezier-04',
    options: {
      type: 'line',
      locale: 'en-US',
      smooth: 0.4,
      labels: ['D1', 'D2', 'D3', 'D4'],
      data: [15, 65, 25, 80],
    },
  },
  {
    name: 'line-step-middle',
    options: {
      type: 'line',
      locale: 'en-US',
      step: 'middle',
      labels: ['1', '2', '3', '4'],
      data: [10, 40, 20, 50],
    },
  },
  {
    name: 'line-step-before',
    options: {
      type: 'line',
      locale: 'en-US',
      step: 'before',
      labels: ['1', '2', '3', '4'],
      data: [10, 40, 20, 50],
    },
  },
  {
    name: 'line-step-after',
    options: {
      type: 'line',
      locale: 'en-US',
      step: 'after',
      labels: ['1', '2', '3', '4'],
      data: [10, 40, 20, 50],
    },
  },
  {
    name: 'line-null-gaps-and-single-point',
    options: {
      type: 'line',
      locale: 'en-US',
      labels: ['P1', 'P2', 'P3', 'P4', 'P5'],
      data: [15, 35, null, 28, null],
    },
  },
  {
    name: 'line-area-custom-style',
    options: {
      type: 'line',
      locale: 'en-US',
      smooth: true,
      labels: ['Jan', 'Feb', 'Mar', 'Apr'],
      data: [20, 55, 38, 70],
      color: '$accent-1',
      area: { style: { fill: '$accent-2', opacity: 0.25 } },
    },
  },
  {
    name: 'line-stacked-normal',
    options: {
      locale: 'en-US',
      labels: ['Jan', 'Feb', 'Mar'],
      series: [
        { id: 'l1', name: 'L1', type: 'line', stack: 'st', data: [20, 30, 25] },
        { id: 'l2', name: 'L2', type: 'line', stack: 'st', data: [15, 25, 35] },
      ],
    },
  },
  {
    name: 'line-stacked-area',
    options: {
      locale: 'en-US',
      labels: ['Jan', 'Feb', 'Mar', 'Apr'],
      series: [
        { id: 'a1', name: 'Base', type: 'line', stack: 'sum', area: true, data: [20, 35, 30, 45] },
        { id: 'a2', name: 'Top', type: 'line', stack: 'sum', area: true, data: [15, 20, 35, 25] },
      ],
    },
  },
  {
    name: 'line-stacked-percent-area',
    options: {
      locale: 'en-US',
      labels: ['Jan', 'Feb', 'Mar'],
      series: [
        {
          id: 'p1',
          name: 'P1',
          type: 'line',
          stack: 'pct',
          stackMode: 'percent',
          area: true,
          data: [25, 50, 75],
        },
        {
          id: 'p2',
          name: 'P2',
          type: 'line',
          stack: 'pct',
          stackMode: 'percent',
          area: true,
          data: [75, 50, 25],
        },
      ],
    },
  },
  {
    name: 'line-time-axis-dates',
    options: {
      type: 'line',
      locale: 'en-US',
      data: [
        [new Date(Date.UTC(2026, 0, 1)), 10],
        [new Date(Date.UTC(2026, 0, 15)), 42],
        [new Date(Date.UTC(2026, 1, 1)), 28],
      ],
    },
  },
  {
    name: 'line-numeric-x-points',
    options: {
      type: 'line',
      locale: 'en-US',
      data: [
        [0, 5],
        [2.5, 35],
        [5, 22],
        [10, 60],
      ],
    },
  },

  // --- Pie / Donut family ---
  {
    name: 'pie-basic',
    options: {
      type: 'pie',
      locale: 'en-US',
      data: [
        { name: 'Direct', value: 45 },
        { name: 'Organic', value: 35 },
        { name: 'Referral', value: 20 },
      ],
    },
  },
  {
    name: 'pie-donut-percent',
    options: {
      type: 'pie',
      locale: 'en-US',
      innerRadius: '55%',
      outerRadius: '90%',
      data: [
        { name: 'Desktop', value: 52 },
        { name: 'Mobile', value: 34 },
        { name: 'Tablet', value: 14 },
      ],
    },
  },
  {
    name: 'pie-donut-px',
    options: {
      type: 'pie',
      locale: 'en-US',
      innerRadius: 40,
      outerRadius: 90,
      data: [
        { name: 'A', value: 60 },
        { name: 'B', value: 40 },
      ],
    },
  },
  {
    name: 'pie-encode-color',
    options: {
      type: 'pie',
      locale: 'en-US',
      data: [
        { segment: 'Alpha', amount: 40, tier: 'T1' },
        { segment: 'Beta', amount: 60, tier: 'T2' },
      ],
      encode: { name: 'segment', value: 'amount', color: 'tier' },
    },
  },
  {
    name: 'pie-single-visible-slice',
    options: {
      type: 'pie',
      locale: 'en-US',
      id: 'p',
      data: [
        { name: 'Only', value: 50 },
        { name: 'Hidden', value: 50 },
      ],
    },
    hidden: [pieLegendId('p', 1)],
  },
  {
    name: 'pie-all-zero-empty',
    options: {
      type: 'pie',
      locale: 'en-US',
      data: [
        { name: 'A', value: 0 },
        { name: 'B', value: 0 },
      ],
    },
  },
  {
    name: 'pie-all-hidden-empty',
    options: {
      type: 'pie',
      locale: 'en-US',
      id: 'p',
      data: [
        { name: 'A', value: 30 },
        { name: 'B', value: 70 },
      ],
    },
    hidden: [pieLegendId('p', 0), pieLegendId('p', 1)],
  },

  // --- Multi-axis / Combo / Components / Interaction states ---
  {
    name: 'combo-dual-y-axes',
    options: {
      locale: 'en-US',
      data: [
        { month: 'Jan', rev: 120, margin: 0.28 },
        { month: 'Feb', rev: 180, margin: 0.34 },
        { month: 'Mar', rev: 150, margin: 0.31 },
      ],
      axes: {
        y: { title: 'Revenue', min: 0 },
        y2: { position: 'right', title: 'Margin', format: { style: 'percent' } },
      },
      series: [
        { id: 'rev', name: 'Revenue', type: 'bar', encode: { x: 'month', y: 'rev' } },
        {
          id: 'margin',
          name: 'Margin',
          type: 'line',
          smooth: true,
          encode: { x: 'month', y: 'margin' },
          axis: { y: 'y2' },
        },
      ],
    },
  },
  {
    name: 'legend-position-top',
    options: {
      locale: 'en-US',
      legend: { position: 'top' },
      labels: ['Jan', 'Feb'],
      series: [
        { id: 'a', name: 'Series A', type: 'bar', data: [10, 20] },
        { id: 'b', name: 'Series B', type: 'bar', data: [15, 25] },
      ],
    },
  },
  {
    name: 'legend-position-right',
    options: {
      locale: 'en-US',
      legend: { position: 'right' },
      labels: ['Jan', 'Feb'],
      series: [
        { id: 'a', name: 'Series A', type: 'bar', data: [10, 20] },
        { id: 'b', name: 'Series B', type: 'bar', data: [15, 25] },
      ],
    },
  },
  {
    name: 'hidden-legend-rescaling',
    options: {
      locale: 'en-US',
      labels: ['Jan', 'Feb', 'Mar'],
      series: [
        { id: 'small', name: 'Small', type: 'line', data: [10, 20, 15] },
        { id: 'big', name: 'Big', type: 'line', data: [200, 300, 250] },
      ],
    },
    hidden: ['big'],
  },
  {
    name: 'title-subtitle-rotated-axis-annotations',
    options: {
      locale: 'en-US',
      title: { text: 'Quarterly Performance', align: 'center' },
      subtitle: { text: 'Target threshold comparison', align: 'center' },
      type: 'line',
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      data: [40, 82, 65, 95],
      axes: {
        x: { title: 'Quarter' },
        y: { title: 'Score', min: 0, max: 100 },
      },
      annotations: [{ id: 'goal', type: 'line', axis: 'y', value: 75, label: 'Target 75' }],
    },
  },
  {
    name: 'dark-theme-tokens',
    options: {
      locale: 'en-US',
      theme: 'dark',
      title: 'Dark Mode Chart',
      type: 'bar',
      labels: ['Mon', 'Tue', 'Wed'],
      data: [30, 60, 45],
      color: '$accent-1',
      axes: { y: { grid: { style: { stroke: '$border', lineDash: [2, 2] } } } },
    },
  },
  {
    name: 'states-hover-selected-dimmed',
    options: {
      locale: 'en-US',
      labels: ['Q1', 'Q2', 'Q3'],
      interaction: { selection: 'multiple' },
      series: [
        {
          id: 'b',
          name: 'Bars',
          type: 'bar',
          data: [30, 80, 50],
          style: { borderRadius: 4 },
          states: {
            hover: { fill: '#f97316', borderRadius: 8 },
            selected: { stroke: '#0f172a', strokeWidth: 3 },
            dimmed: { opacity: 0.35 },
          },
        },
        {
          id: 'l',
          name: 'Trend',
          type: 'line',
          data: [25, 65, 55],
          states: {
            hover: { stroke: '#ef4444', strokeWidth: 4 },
            selected: { stroke: '#10b981', strokeWidth: 3 },
            dimmed: { opacity: 0.35 },
          },
        },
      ],
    },
    interaction: {
      hovered: { seriesId: 'b', dataIndex: 1 },
      selected: new Set([markStateKey('b', 1), markStateKey('l', 2)]),
    },
  },
];

describe('golden-master SVG fixtures & scene semantics (#31)', () => {
  it.each(GOLDEN_FIXTURES)('matches frozen deterministic SVG: $name', (fixture) => {
    const opts = normalizeOptions(fixture.options);
    const hidden = fixture.hidden ? new Set(fixture.hidden) : undefined;
    const data = prepareData(opts, hidden);
    const compiled = compileScene(opts, data, {
      width: WIDTH,
      height: HEIGHT,
      measurer,
      ...(hidden !== undefined && { hidden }),
      ...(fixture.interaction !== undefined && { interaction: fixture.interaction }),
    });
    expect(toSvg(compiled.scene)).toMatchSnapshot();
  });

  it('preserves semantic origins, keyed refs, hit testing, tooltip, and ARIA models across core charts', () => {
    const keyedOpts = normalizeOptions({
      locale: 'en-US',
      dataKey: 'id',
      data: [
        { id: 'k1', name: 'Alpha', val: 25 },
        { id: 'k2', name: 'Beta', val: 75 },
      ],
      series: [{ id: 's', type: 'bar', encode: { x: 'name', y: 'val' } }],
      aria: { keyboard: true, dataTable: true },
    });
    const keyedData = prepareData(keyedOpts);
    const keyedCompiled = compileScene(keyedOpts, keyedData, {
      width: WIDTH,
      height: HEIGHT,
      measurer,
    });
    expect(keyedCompiled.origins.get('s')?.horiz).toBe(false);
    const seriesGroup = keyedCompiled.scene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-s',
    );
    expect(seriesGroup?.children.map((c) => c.ref)).toEqual([
      { seriesId: 's', dataIndex: 0, key: 'k1' },
      { seriesId: 's', dataIndex: 1, key: 'k2' },
    ]);

    const bar0 = seriesGroup!.children[0]!;
    if (bar0.kind === 'rect') {
      const cx = bar0.x + bar0.width / 2;
      const cy = bar0.y + bar0.height / 2;
      const hit = hitTest(keyedCompiled.scene, cx, cy);
      expect(hit?.ref).toEqual({ seriesId: 's', dataIndex: 0, key: 'k1' });

      const tipIndex = buildTooltipIndex(
        keyedCompiled.scene,
        keyedOpts,
        keyedData,
        keyedCompiled.layout,
        keyedCompiled.theme,
      );
      const tip = resolveTooltip(tipIndex, cx, cy, hit);
      expect(tip?.rows?.[0]?.value).toBe('25');
    }

    const aria = buildAriaModel(keyedCompiled.scene, keyedOpts, keyedData);
    expect(aria.items).toHaveLength(2);
    expect(aria.dataTable?.rows).toEqual([
      ['Alpha', '25'],
      ['Beta', '75'],
    ]);
  });

  it('bypasses layout measurement on hover commits without mutating geometry (#31, #32)', async () => {
    let pointer: PointerHandlers | null = null;
    let lastScene: Scene | null = null;
    let renders = 0;
    const measureSpy = vi.fn(measurer.measure.bind(measurer));
    const countingMeasurer = { measure: measureSpy };

    const adapter: GraphicsAdapter = {
      measurer: countingMeasurer,
      mount() {},
      render(s) {
        lastScene = s;
        renders++;
      },
      resize() {},
      hitTest: (x, y) => (lastScene ? hitTest(lastScene, x, y) : null),
      toBlob: async () => new Blob(['x'], { type: 'image/png' }),
      dispose() {},
    };
    const host: HostEnvironment = {
      element: {} as HTMLElement,
      devicePixelRatio: 1,
      measure: () => ({ width: 480, height: 300 }),
      observeResize: () => () => {},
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
        type: 'bar',
        id: 'b',
        labels: ['A', 'B', 'C'],
        data: [20, 60, 40],
        interaction: { hover: true, selection: 'single' },
        states: { hover: { fill: '#f97316' } },
      },
      undefined,
      { adapter, host },
    );
    await chart.flush();
    expect(renders).toBe(1);
    measureSpy.mockClear();

    const firstRect = lastScene!.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-b',
    )!.children[0]!;
    if (firstRect.kind === 'rect') {
      pointer!.onMove(firstRect.x + firstRect.width / 2, firstRect.y + firstRect.height / 2);
      await chart.flush();
      expect(renders).toBe(2);
      expect(measureSpy).not.toHaveBeenCalled();
    }
    chart.dispose();
  });
});
