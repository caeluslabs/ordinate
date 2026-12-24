import { describe, expect, it } from 'vitest';
import { prepareData } from '../data/engine.js';
import { OrdinateError } from '../diagnostics/errors.js';
import { pieLegendId } from '../layout/layout.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { hitTest } from '../scene/hit-test.js';
import { toSvg } from '../scene/to-svg.js';
import type {
  ArcNode,
  GroupNode,
  PathNode,
  RectNode,
  SceneNode,
  TextNode,
} from '../scene/types.js';
import { createRegistry } from '../registry/registry.js';
import { createApproximateMeasurer, type TextMeasurer } from '../text/measurer.js';
import {
  applyInteractionStates,
  buildCurvePath,
  compileScene,
  createDefaultSeriesRegistry,
  markStateKey,
} from './compile-scene.js';

const measurer = createApproximateMeasurer();

function flatten(node: SceneNode): SceneNode[] {
  return node.kind === 'group' ? node.children.flatMap(flatten) : [node];
}

describe('buildCurvePath', () => {
  it('builds linear, step, monotone cubic, and bezier SVG paths', () => {
    const pts = [
      [0, 100],
      [50, 20],
      [100, 20],
      [150, 80],
    ] as const;
    expect(buildCurvePath(pts, 'linear')).toBe('M 0 100 L 50 20 L 100 20 L 150 80');
    expect(buildCurvePath(pts, 'stepBefore')).toContain('L 0 20 L 50 20');
    expect(buildCurvePath(pts, 'stepAfter')).toContain('L 50 100 L 50 20');
    expect(buildCurvePath(pts, 'step')).toContain('L 25 100 L 25 20');

    const mono = buildCurvePath(pts, 'monotone');
    expect(mono).toContain('C ');
    // Flat plateau between (50,20) and (100,20) must have zero tangents (no overshoot!).
    expect(mono).toContain('C 66.67 20 83.33 20 100 20');

    expect(buildCurvePath(pts, { type: 'bezier', smoothing: 0.5 })).toContain('C ');
  });
});

describe('category axis label thinning (#59)', () => {
  it.each(['bottom', 'top', 'left', 'right'] as const)(
    'thins labels on the %s axis without changing categories, grids or datum marks',
    (position) => {
      const horizontal = position === 'top' || position === 'bottom';
      const categoryAxis = horizontal ? 'x' : 'y';
      const valueAxis = horizontal ? 'y' : 'x';
      const labels = Array.from(
        { length: 100 },
        (_, i) => 'Category ' + String(i).padStart(3, '0'),
      );
      const opts = normalizeOptions({
        type: 'bar',
        id: 'dense',
        orientation: horizontal ? 'vertical' : 'horizontal',
        labels,
        data: labels.map((_, i) => i + 1),
        axes: {
          [categoryAxis]: { position, title: 'Category axis', grid: true },
          [valueAxis]: { grid: false },
        },
        locale: 'en-US',
      });
      const data = prepareData(opts);
      const compiled = compileScene(opts, data, { width: 400, height: 240, measurer });
      const nodes = flatten(compiled.scene.root);
      const ticks = nodes.filter(
        (n): n is TextNode => n.kind === 'text' && labels.includes(n.text),
      );
      expect(ticks.length).toBeGreaterThan(0);
      expect(ticks.length).toBeLessThan(100);
      expect(ticks[0]?.text).toBe(labels[0]);
      const layout = compiled.layout.axes.get(categoryAxis)!;
      const extent = horizontal ? layout.maxLabelWidth : layout.maxLabelHeight;
      const plotSpan = horizontal ? compiled.layout.plot.width : compiled.layout.plot.height;
      const stride = Math.ceil((extent + 4) / (plotSpan / labels.length));
      expect(ticks.map((n) => n.text)).toEqual(labels.filter((_, i) => i % stride === 0));
      for (let i = 1; i < ticks.length; i++) {
        const a = ticks[i - 1]!;
        const b = ticks[i]!;
        expect((horizontal ? b.x - a.x : b.y - a.y) + 0.02).toBeGreaterThanOrEqual(extent + 4);
      }
      const title = nodes.find((n) => n.kind === 'text' && n.text === 'Category axis') as TextNode;
      expect(title.rotation).toBe(
        horizontal ? undefined : position === 'left' ? -Math.PI / 2 : Math.PI / 2,
      );
      const grid = compiled.scene.root.children.find(
        (n): n is GroupNode => n.kind === 'group' && n.id === 'grid',
      );
      expect(grid?.children).toHaveLength(100);
      expect(data.axes.get(categoryAxis)?.categories).toEqual(labels);
      expect(compiled.anchors.map((a) => a.dataIndex)).toEqual(labels.map((_, i) => i));
      expect(nodes.filter((n) => n.kind === 'rect' && n.ref?.seriesId === 'dense')).toHaveLength(
        100,
      );
    },
  );

  it('retains sparse ticks and adapts to plot width, formatting and tiny positive spans', () => {
    const labels = Array.from({ length: 20 }, (_, i) => String(i));
    const visible = (width: number, format?: (value: unknown) => string) => {
      const opts = normalizeOptions({
        type: 'bar',
        labels,
        data: labels.map(() => 10),
        axes: { x: { grid: false, ...(format && { format }) }, y: { grid: false } },
      });
      const { scene } = compileScene(opts, prepareData(opts), { width, height: 240, measurer });
      const expected = labels.map((label) => format?.(label) ?? label);
      return flatten(scene.root)
        .filter((n): n is TextNode => n.kind === 'text' && expected.includes(n.text))
        .filter((n) => n.anchor === 'middle')
        .map((n) => n.text);
    };
    expect(visible(800)).toEqual(labels);
    expect(visible(400)).toEqual(labels);
    const long = (value: unknown) => 'Long category ' + String(value);
    const narrow = visible(400, long);
    expect(narrow.length).toBeGreaterThan(1);
    expect(narrow.length).toBeLessThan(visible(1000, long).length);
    expect(visible(80, long)).toEqual([long('0')]);
    expect(visible(20, long)).toEqual([]);
  });
});

describe('compileScene', () => {
  it('cycles the default palette after ten series, slices or encoded categories', () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ name: String(i), value: i + 1 }));
    for (const input of [
      { series: rows.map(({ name, value }) => ({ name, type: 'bar', data: [value] })) },
      { type: 'pie', data: rows },
      { type: 'bar', data: rows, encode: { x: 'name', y: 'value', color: 'name' } },
    ]) {
      const options = normalizeOptions(input);
      const { scene, anchors, theme } = compileScene(options, prepareData(options), {
        width: 640,
        height: 320,
        measurer,
      });
      const expected = [...theme.palette, '#5AA5FF'];
      const marks = flatten(scene.root).filter((node) => node.ref);
      expect(marks.map((node) => node.style?.fill)).toEqual(expected);
      expect(anchors.map((anchor) => anchor.color)).toEqual(expected);
      if (!('encode' in input)) {
        const legend = scene.root.children.find((node) => node.id === 'legend')!;
        const swatches = flatten(legend).filter((node) => node.kind === 'rect');
        expect(swatches.map((node) => node.style?.fill)).toEqual(expected);
      }
    }
  });

  it('compiles line + area charts with null gaps and resolves $tokens cleanly', () => {
    const opts = normalizeOptions({
      title: 'Users',
      type: 'line',
      id: 'u',
      labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May'],
      data: [10, 30, null, 20, 40],
      smooth: true,
      area: true,
      color: '$accent-1',
    });
    const { scene } = compileScene(opts, prepareData(opts), { width: 400, height: 240, measurer });
    const seriesGroup = scene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-u',
    );
    expect(seriesGroup).toBeDefined();
    const paths = seriesGroup!.children.filter((n): n is PathNode => n.kind === 'path');
    // 2 disjoint segments x (1 area + 1 stroke) = 4 paths
    expect(paths).toHaveLength(4);
    const circles = seriesGroup!.children.filter((n) => n.kind === 'circle');
    expect(circles).toHaveLength(4); // null gap skipped
    // No unresolved $token strings anywhere in Scene IR
    expect(JSON.stringify(scene)).not.toContain('$accent');
  });

  it('compiles grouped bars, horizontal bars, percent stacks, and pie empty states', () => {
    const grouped = normalizeOptions({
      labels: ['Q1', 'Q2'],
      series: [
        { id: 'a', type: 'bar', data: [10, 20] },
        { id: 'b', type: 'bar', data: [15, 25] },
      ],
    });
    const gScene = compileScene(grouped, prepareData(grouped), {
      width: 400,
      height: 240,
      measurer,
    }).scene;
    const rects = flatten(gScene.root).filter((n) => n.kind === 'rect' && n.ref !== undefined);
    expect(rects).toHaveLength(4);

    const pct = normalizeOptions({
      labels: ['Zero', 'Half'],
      series: [
        { id: 's1', type: 'bar', data: [0, 50], stack: 'p', stackMode: 'percent' },
        { id: 's2', type: 'bar', data: [0, 50], stack: 'p', stackMode: 'percent' },
      ],
    });
    const pScene = compileScene(pct, prepareData(pct), { width: 400, height: 240, measurer }).scene;
    // Zero-total category produces no rects; Half category produces 2 rects
    const pRects = flatten(pScene.root).filter((n) => n.kind === 'rect' && n.ref !== undefined);
    expect(pRects).toHaveLength(2);

    const emptyPie = normalizeOptions({
      type: 'pie',
      data: [
        { name: 'A', value: 0 },
        { name: 'B', value: 0 },
      ],
    });
    const pieScene = compileScene(emptyPie, prepareData(emptyPie), {
      width: 300,
      height: 300,
      measurer,
    }).scene;
    expect(flatten(pieScene.root).filter((n) => n.kind === 'arc')).toHaveLength(0);
  });

  it('emits alphabetic baselines using a shared per-font cap-height offset for Canvas/SVG parity', () => {
    const opts = normalizeOptions({
      title: 'Title',
      subtitle: 'Subtitle',
      type: 'line',
      id: 's',
      labels: ['Jan', 'Apr', 'May'],
      data: [10, 20, 30],
      axes: { x: { title: 'Month' } },
      legend: { enabled: true },
      annotations: [{ id: 'a1', type: 'line', axis: 'y', value: 20, label: 'Target' }],
    });
    const data = prepareData(opts);

    // Fallback (no ascent returned) uses 0.35 * fontSize
    const fallback = compileScene(opts, data, { width: 400, height: 240, measurer });
    const fallbackTexts = flatten(fallback.scene.root).filter(
      (n): n is TextNode => n.kind === 'text',
    );
    expect(fallbackTexts.length).toBeGreaterThan(0);
    expect(fallbackTexts.every((t) => t.baseline === 'alphabetic')).toBe(true);
    const titleFallback = fallbackTexts.find((t) => t.text === 'Title')!;
    expect(titleFallback.y).toBe(Math.round((fallback.layout.title!.y + 16 * 0.35) * 100) / 100);

    // Real measurer with ascent: uses cap-height / 2 from 'H', keeping all X ticks aligned
    const metricsMeasurer: TextMeasurer = {
      measure: (text, font) => ({
        width: text.length * font.size * 0.5,
        height: font.size * 1.2,
        ascent: text === 'H' ? font.size * 0.8 : font.size * 0.6,
        descent: text === 'Apr' || text === 'May' ? 3 : 0,
      }),
    };
    const exact = compileScene(opts, data, { width: 400, height: 240, measurer: metricsMeasurer });
    const exactTexts = flatten(exact.scene.root).filter((n): n is TextNode => n.kind === 'text');
    const titleExact = exactTexts.find((t) => t.text === 'Title')!;
    expect(titleExact.y).toBe(Math.round((exact.layout.title!.y + (16 * 0.8) / 2) * 100) / 100);

    const janY = exactTexts.find((t) => t.text === 'Jan')!.y;
    const aprY = exactTexts.find((t) => t.text === 'Apr')!.y;
    const mayY = exactTexts.find((t) => t.text === 'May')!.y;
    expect(aprY).toBe(janY);
    expect(mayY).toBe(janY);
  });

  it('rounds only outer bar corners for vertical, horizontal, negative, and stacked bars', () => {
    const vert = normalizeOptions({
      type: 'bar',
      id: 'v',
      labels: ['Pos', 'Neg', 'Zero'],
      data: [20, -15, 0],
      style: { borderRadius: 4 },
    });
    const vRects = flatten(
      compileScene(vert, prepareData(vert), { width: 300, height: 200, measurer }).scene.root,
    ).filter((n): n is RectNode => n.kind === 'rect' && n.ref !== undefined);
    expect(vRects.map((r) => r.radius)).toEqual([[4, 4, 0, 0], [0, 0, 4, 4], undefined]);

    const horiz = normalizeOptions({
      type: 'bar',
      id: 'h',
      orientation: 'horizontal',
      labels: ['Pos', 'Neg'],
      data: [20, -10],
      style: { borderRadius: 5 },
    });
    const hRects = flatten(
      compileScene(horiz, prepareData(horiz), { width: 300, height: 200, measurer }).scene.root,
    ).filter((n): n is RectNode => n.kind === 'rect' && n.ref !== undefined);
    expect(hRects.map((r) => r.radius)).toEqual([
      [0, 5, 5, 0],
      [5, 0, 0, 5],
    ]);

    const stacked = normalizeOptions({
      labels: ['Both', 'OnlyA', 'NegBoth'],
      series: [
        { id: 'a', type: 'bar', stack: 's', data: [10, 20, -10], style: { borderRadius: 4 } },
        { id: 'b', type: 'bar', stack: 's', data: [15, 0, -5], style: { borderRadius: 4 } },
      ],
    });
    const sRects = flatten(
      compileScene(stacked, prepareData(stacked), { width: 300, height: 200, measurer }).scene.root,
    ).filter((n): n is RectNode => n.kind === 'rect' && n.ref !== undefined);
    const byRef = (id: string, idx: number) =>
      sRects.find((r) => r.ref?.seriesId === id && r.ref.dataIndex === idx)?.radius;
    // Both positive: only top segment (b) rounded; OnlyA: b is 0 so a becomes outer cap; NegBoth: only b rounded bottom
    expect(byRef('a', 0)).toBeUndefined();
    expect(byRef('b', 0)).toEqual([4, 4, 0, 0]);
    expect(byRef('a', 1)).toEqual([4, 4, 0, 0]);
    expect(byRef('b', 1)).toBeUndefined();
    expect(byRef('a', 2)).toBeUndefined();
    expect(byRef('b', 2)).toEqual([0, 0, 4, 4]);
  });

  it('renders rotated vertical axis titles with alphabetic baseline centered in the title strip', () => {
    const opts = normalizeOptions({
      labels: ['Jan', 'Feb'],
      series: [
        { id: 'rev', type: 'bar', data: [100, 200] },
        { id: 'pct', type: 'line', data: [0.3, 0.5], axis: { y: 'y2' } },
      ],
      axes: {
        y: { title: 'Revenue' },
        y2: { position: 'right', title: 'Margin' },
      },
    });
    const compiled = compileScene(opts, prepareData(opts), { width: 400, height: 240, measurer });
    const texts = flatten(compiled.scene.root).filter((n): n is TextNode => n.kind === 'text');
    const leftTitle = texts.find((t) => t.text === 'Revenue')!;
    const rightTitle = texts.find((t) => t.text === 'Margin')!;
    const offset = 12 * 0.35;

    expect(leftTitle.rotation).toBe(-Math.PI / 2);
    expect(leftTitle.baseline).toBe('alphabetic');
    expect(leftTitle.x).toBe(
      Math.round((compiled.layout.axes.get('y')!.titlePos!.x + offset) * 100) / 100,
    );
    expect(leftTitle.y).toBe(Math.round(compiled.layout.axes.get('y')!.titlePos!.y * 100) / 100);

    expect(rightTitle.rotation).toBe(Math.PI / 2);
    expect(rightTitle.baseline).toBe('alphabetic');
    expect(rightTitle.x).toBe(
      Math.round((compiled.layout.axes.get('y2')!.titlePos!.x - offset) * 100) / 100,
    );
    expect(rightTitle.y).toBe(Math.round(compiled.layout.axes.get('y2')!.titlePos!.y * 100) / 100);
  });

  it('skips hidden series/slices, preserves colors, promotes stacked caps, expands dodged bars, and dims legend items', () => {
    // Stacked: hiding top series promotes base series to rounded top & dims legend entry with strikethrough
    const stacked = normalizeOptions({
      labels: ['Q1'],
      series: [
        { id: 'a', name: 'Base', type: 'bar', stack: 's', data: [40], style: { borderRadius: 4 } },
        { id: 'b', name: 'Top', type: 'bar', stack: 's', data: [60], style: { borderRadius: 4 } },
      ],
    });
    const hiddenTop = new Set(['b']);
    const sData = prepareData(stacked, hiddenTop);
    expect(sData.axes.get('y')?.domain).toEqual([0, 40]);
    const sScene = compileScene(stacked, sData, {
      width: 300,
      height: 200,
      measurer,
      hidden: hiddenTop,
    }).scene;
    const sRects = flatten(sScene.root).filter(
      (n): n is RectNode => n.kind === 'rect' && n.ref !== undefined,
    );
    expect(sRects).toHaveLength(1);
    expect(sRects[0]?.ref?.seriesId).toBe('a');
    expect(sRects[0]?.radius).toEqual([4, 4, 0, 0]);
    const legendGroup = sScene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'legend',
    )!;
    const dimItem = legendGroup.children[1] as GroupNode;
    expect(dimItem.style?.opacity).toBe(0.4);
    expect(dimItem.children.some((c) => c.kind === 'path')).toBe(true); // strikethrough

    // Dodged: hiding first bar widens remaining bar while preserving its original color
    const dodged = normalizeOptions({
      labels: ['Q1'],
      series: [
        { id: 'y25', name: '2025', type: 'bar', data: [80] },
        { id: 'y26', name: '2026', type: 'bar', data: [100] },
      ],
    });
    const fullDodge = flatten(
      compileScene(dodged, prepareData(dodged), { width: 300, height: 200, measurer }).scene.root,
    ).filter((n): n is RectNode => n.kind === 'rect' && n.ref?.seriesId === 'y26')[0]!;
    const soloDodge = flatten(
      compileScene(dodged, prepareData(dodged, new Set(['y25'])), {
        width: 300,
        height: 200,
        measurer,
        hidden: new Set(['y25']),
      }).scene.root,
    ).filter((n): n is RectNode => n.kind === 'rect' && n.ref?.seriesId === 'y26')[0]!;
    expect(soloDodge.width).toBeGreaterThan(fullDodge.width);
    expect(soloDodge.style?.fill).toBe(fullDodge.style?.fill);

    // Pie: hiding slice 0 & 2 leaves slice 1 as a seamless 2π ring with its original palette color
    const pie = normalizeOptions({
      type: 'pie',
      id: 'dev',
      data: [
        { name: 'Desktop', value: 50 },
        { name: 'Mobile', value: 30 },
        { name: 'Tablet', value: 20 },
      ],
    });
    const pData = prepareData(pie);
    const fullArcs = flatten(
      compileScene(pie, pData, { width: 300, height: 260, measurer }).scene.root,
    ).filter((n): n is ArcNode => n.kind === 'arc');
    const soloArcs = flatten(
      compileScene(pie, pData, {
        width: 300,
        height: 260,
        measurer,
        hidden: new Set([pieLegendId('dev', 0), pieLegendId('dev', 2)]),
      }).scene.root,
    ).filter((n): n is ArcNode => n.kind === 'arc');
    expect(soloArcs).toHaveLength(1);
    expect(soloArcs[0]!.endAngle - soloArcs[0]!.startAngle).toBeCloseTo(Math.PI * 2, 6);
    expect(soloArcs[0]!.style?.strokeWidth).toBe(0);
    expect(soloArcs[0]!.style?.fill).toBe(fullArcs[1]!.style?.fill);
  });

  it('renders logarithmic line, area, scatter, dual-axis, annotations, bounds clipping, and decimation accurately', () => {
    const lineOpts = normalizeOptions({
      type: 'line',
      id: 'log-line',
      locale: 'en-US',
      labels: ['A', 'B', 'C', 'D'],
      data: [1, 10, 100, 1000],
      area: true,
      axes: { y: { type: 'log' } },
      annotations: [{ id: 'mid', type: 'line', axis: 'y', value: 10, label: 'Target' }],
    });
    const lineRes = compileScene(lineOpts, prepareData(lineOpts), {
      width: 400,
      height: 240,
      measurer,
    });
    const ys = lineRes.anchors.map((a) => a.y);
    const step0 = ys[0]! - ys[1]!;
    const step1 = ys[1]! - ys[2]!;
    const step2 = ys[2]! - ys[3]!;
    expect(step0).toBeCloseTo(step1, 1);
    expect(step1).toBeCloseTo(step2, 1);
    expect(ys[0]!).toBeCloseTo(lineRes.layout.plot.y + lineRes.layout.plot.height, 1);
    expect(ys[3]!).toBeCloseTo(lineRes.layout.plot.y, 1);
    // Area fill anchors cleanly to plot bottom on log axis
    const lineGroup = lineRes.scene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-log-line',
    )!;
    const areaPath = lineGroup.children.find((n) => n.kind === 'path' && n.id === 'area-0');
    expect(areaPath?.kind).toBe('path');
    if (areaPath?.kind === 'path') {
      const bottomY = Math.round((lineRes.layout.plot.y + lineRes.layout.plot.height) * 100) / 100;
      expect(areaPath.d).toContain(` ${bottomY} `);
    }
    const svg = toSvg(lineRes.scene);
    expect(svg).toContain('Target');
    expect(svg).toContain('1,000');

    // Log-log scatter + bubble (size: 0 skipped) + null gap line
    const scatterOpts = normalizeOptions({
      type: 'scatter',
      id: 'log-scatter',
      encode: { x: 'x', y: 'y', size: 's' },
      data: [
        { x: 1, y: 10, s: 4 },
        { x: 10, y: 100, s: 0 },
        { x: 100, y: 1000, s: 16 },
      ],
      axes: { x: { type: 'log' }, y: { type: 'log' } },
    });
    const scatterRes = compileScene(scatterOpts, prepareData(scatterOpts), {
      width: 400,
      height: 240,
      measurer,
    });
    expect(scatterRes.anchors).toHaveLength(2);
    expect(scatterRes.anchors[0]!.x).toBeCloseTo(scatterRes.layout.plot.x, 1);
    expect(scatterRes.anchors[1]!.x).toBeCloseTo(
      scatterRes.layout.plot.x + scatterRes.layout.plot.width,
      1,
    );

    // Dual-axis linear bar + log line
    const dualOpts = normalizeOptions({
      labels: ['Q1', 'Q2', 'Q3'],
      axes: { y2: { type: 'log', position: 'right' } },
      series: [
        { id: 'bars', type: 'bar', data: [10, 20, 30] },
        { id: 'trend', type: 'line', axis: { y: 'y2' }, data: [1, 10, 1000] },
      ],
    });
    const dualRes = compileScene(dualOpts, prepareData(dualOpts), {
      width: 420,
      height: 240,
      measurer,
    });
    expect(dualRes.anchors.filter((a) => a.seriesId === 'bars')).toHaveLength(3);
    expect(dualRes.anchors.filter((a) => a.seriesId === 'trend')).toHaveLength(3);

    // Bounded log axis clips out-of-range points & respects plot hit boundaries
    const clippedOpts = normalizeOptions({
      type: 'line',
      id: 'clipped',
      data: [1, 10, 100, 1000],
      axes: { y: { type: 'log', min: 10, max: 100 } },
    });
    const clippedRes = compileScene(clippedOpts, prepareData(clippedOpts), {
      width: 400,
      height: 240,
      measurer,
    });
    const clippedGroup = clippedRes.scene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-clipped',
    )!;
    expect(clippedGroup.clip).toEqual(clippedRes.layout.plot);
    expect(
      hitTest(clippedRes.scene, clippedRes.anchors[0]!.x, clippedRes.anchors[0]!.y),
    ).toBeNull();
    expect(
      hitTest(clippedRes.scene, clippedRes.anchors[1]!.x, clippedRes.anchors[1]!.y)?.ref.dataIndex,
    ).toBe(1);

    // Dense log line decimates cleanly and retains full anchors
    const denseOpts = normalizeOptions({
      type: 'line',
      id: 'dense',
      data: Array.from({ length: 2000 }, (_, i) => [i + 1, 1 + (i % 50) * 10] as const),
      axes: { x: { type: 'log' }, y: { type: 'log' } },
    });
    const denseRes = compileScene(denseOpts, prepareData(denseOpts), {
      width: 320,
      height: 200,
      measurer,
    });
    expect(denseRes.anchors).toHaveLength(2000);
    const denseGroup = denseRes.scene.root.children.find(
      (n): n is GroupNode => n.kind === 'group' && n.id === 'series-dense',
    )!;
    const densePath = denseGroup.children.find((n) => n.kind === 'path');
    expect(densePath?.kind).toBe('path');
    if (densePath?.kind === 'path') {
      expect(densePath.d.split(' L ').length).toBeLessThan(800);
    }
  });

  it('rejects mixed-unit pie innerRadius >= outerRadius after resolving pixel radii', () => {
    const opts = normalizeOptions({
      type: 'pie',
      innerRadius: 90,
      outerRadius: '50%',
      data: [{ name: 'A', value: 10 }],
    });
    expect(() =>
      compileScene(opts, prepareData(opts), { width: 200, height: 200, measurer }),
    ).toThrow(OrdinateError);
  });

  it('produces deterministic golden SVG structure for bar, area line, and donut compositions', () => {
    const render = (input: unknown): string => {
      const opts = normalizeOptions(input);
      return toSvg(
        compileScene(opts, prepareData(opts), { width: 320, height: 200, measurer }).scene,
      );
    };

    const barInput = {
      title: 'Sales',
      type: 'bar',
      labels: ['Jan', 'Feb'],
      data: [100, 200],
      style: { borderRadius: 4 },
      axes: { y: { title: 'USD' } },
    };
    const barSvg = render(barInput);
    expect(barSvg).toBe(render(barInput));
    expect(barSvg).toMatch(
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="320" height="200"/,
    );
    expect(barSvg).toContain('dominant-baseline="alphabetic"');
    expect(barSvg).toContain('transform="rotate(-90 ');
    expect(barSvg).not.toContain('dominant-baseline="central"');

    const lineSvg = render({
      type: 'line',
      labels: ['Jan', 'Feb', 'Mar'],
      data: [10, 30, 20],
      smooth: true,
      area: true,
    });
    expect(lineSvg).toContain(' C ');
    expect(lineSvg).toContain('opacity="0.15"');
    expect((lineSvg.match(/<circle /g) ?? []).length).toBe(3);

    const donutSvg = render({
      type: 'pie',
      innerRadius: '50%',
      data: [
        { name: 'Desktop', value: 60 },
        { name: 'Mobile', value: 40 },
      ],
    });
    expect((donutSvg.match(/fill-rule="evenodd"/g) ?? []).length).toBe(2);
    expect(donutSvg).toContain('>Desktop</text>');
    expect(donutSvg).toContain('>Mobile</text>');
  });

  it('resolves donut corner radii in the base scene and interaction states', () => {
    const opts = normalizeOptions({
      type: 'pie',
      id: 'd',
      data: [20, 30, 50],
      innerRadius: '60%',
      style: { borderRadius: 5 },
      states: {
        hover: { borderRadius: 12 },
        selected: { borderRadius: 8 },
        dimmed: { borderRadius: 0 },
      },
    });
    const compiled = compileScene(opts, prepareData(opts), { width: 300, height: 300, measurer });
    const corners = (root: SceneNode) =>
      flatten(root)
        .filter((n): n is ArcNode => n.kind === 'arc')
        .map((n) => n.cornerRadius);
    expect(corners(compiled.scene.root)).toEqual([5, 5, 5]);
    const active = applyInteractionStates(compiled.scene, compiled.interactionMeta, {
      hovered: { seriesId: 'd', dataIndex: 0 },
      selected: new Set([markStateKey('d', 0), markStateKey('d', 1)]),
    });
    expect(corners(active.root)).toEqual([12, 8, 0]);
    expect(corners(compiled.scene.root)).toEqual([5, 5, 5]);
  });

  it('applies series states (hover, selected, dimmed) across bar, line, and pie with precedence hover > selected > base', () => {
    const barOpts = normalizeOptions({
      type: 'bar',
      id: 'b',
      labels: ['Jan', 'Feb', 'Mar'],
      data: [10, 20, 30],
      color: '#6366f1',
      style: { borderRadius: 2 },
      states: {
        hover: { fill: '$accent-2', borderRadius: 8 },
        selected: { stroke: '#111111', strokeWidth: 3, fill: '#f59e0b' },
        dimmed: { opacity: 0.25 },
      },
    });
    const barScene = compileScene(barOpts, prepareData(barOpts), {
      width: 320,
      height: 200,
      measurer,
      interaction: {
        hovered: { seriesId: 'b', dataIndex: 1 },
        selected: new Set([markStateKey('b', 0), markStateKey('b', 1)]),
      },
    }).scene;
    const rects = flatten(barScene.root).filter((n): n is RectNode => n.kind === 'rect' && !!n.ref);
    expect(rects).toHaveLength(3);
    // Bar 0: selected only
    expect(rects[0]?.style).toMatchObject({ fill: '#f59e0b', stroke: '#111111', strokeWidth: 3 });
    // Bar 1: both selected and hovered -> hover overrides fill & borderRadius, keeps selected stroke
    expect(rects[1]?.style).toMatchObject({ fill: '#F06565', stroke: '#111111', strokeWidth: 3 });
    expect(rects[1]?.radius).toEqual([8, 8, 0, 0]);
    // Bar 2: neither -> dimmed
    expect(rects[2]?.style?.opacity).toBe(0.25);

    // Default selection visuals (without explicit states) highlight selected and dim siblings
    const pieOpts = normalizeOptions({
      type: 'pie',
      id: 'p',
      data: [
        { name: 'A', value: 60 },
        { name: 'B', value: 40 },
      ],
    });
    const pieScene = compileScene(pieOpts, prepareData(pieOpts), {
      width: 240,
      height: 240,
      measurer,
      interaction: { selected: new Set([markStateKey('p', 0)]) },
    }).scene;
    const arcs = flatten(pieScene.root).filter((n): n is ArcNode => n.kind === 'arc');
    expect(arcs[0]?.style?.strokeWidth).toBeGreaterThanOrEqual(2);
    expect(arcs[1]?.style?.opacity).toBeCloseTo(0.45, 2);

    // Line states dim unselected sibling series and emphasize hovered/selected points
    const lineOpts = normalizeOptions({
      labels: ['Jan', 'Feb'],
      series: [
        {
          id: 'l1',
          type: 'line',
          data: [10, 20],
          area: true,
          states: { hover: { strokeWidth: 4 } },
        },
        {
          id: 'l2',
          type: 'line',
          data: [15, 25],
          area: true,
          states: { dimmed: { opacity: 0.2 } },
        },
      ],
    });
    const lineScene = compileScene(lineOpts, prepareData(lineOpts), {
      width: 320,
      height: 200,
      measurer,
      interaction: { hovered: { seriesId: 'l1', dataIndex: 1 } },
    }).scene;
    const allNodes = flatten(lineScene.root);
    const l1Path = allNodes.find(
      (n) => n.kind === 'path' && n.id === 'line-0' && n.style?.strokeWidth === 4,
    );
    expect(l1Path).toBeDefined();
    const dimmedCircle = allNodes.find(
      (n) => n.kind === 'circle' && n.ref?.seriesId === 'l2' && n.style?.opacity === 0.2,
    );
    expect(dimmedCircle).toBeDefined();
  });

  it('applyInteractionStates preserves exact object identity (===) for unaffected nodes and groups (#32)', () => {
    const opts = normalizeOptions({
      title: 'Cached Base Scene',
      labels: ['Q1', 'Q2'],
      series: [
        {
          id: 'a',
          type: 'bar',
          data: [20, 60],
          states: { hover: { fill: '#f97316' } },
        },
        {
          id: 'b',
          type: 'bar',
          data: [30, 50],
        },
      ],
    });
    const compiled = compileScene(opts, prepareData(opts), { width: 400, height: 240, measurer });
    expect(applyInteractionStates(compiled.scene, compiled.interactionMeta, undefined)).toBe(
      compiled.scene,
    );

    const hovered = applyInteractionStates(compiled.scene, compiled.interactionMeta, {
      hovered: { seriesId: 'a', dataIndex: 0 },
    });
    expect(hovered).not.toBe(compiled.scene);
    for (let i = 0; i < compiled.scene.root.children.length; i++) {
      const baseNode = compiled.scene.root.children[i]!;
      const nextNode = hovered.root.children[i]!;
      if (baseNode.kind === 'group' && baseNode.id === 'series-a') {
        expect(nextNode).not.toBe(baseNode);
        const nextGroup = nextNode as GroupNode;
        expect(nextGroup.children[0]).not.toBe(baseNode.children[0]);
        expect(nextGroup.children[1]).toBe(baseNode.children[1]);
      } else {
        expect(nextNode).toBe(baseNode);
      }
    }
  });

  it('dispatches series compilation through the registry and throws unknown-type when unregistered (#33)', () => {
    const opts = normalizeOptions({ type: 'bar', labels: ['A', 'B'], data: [10, 20] });
    const data = prepareData(opts);
    const defaultReg = createDefaultSeriesRegistry();
    expect(defaultReg.list('series')).toEqual([
      'bar',
      'boxplot',
      'bullet',
      'calendar',
      'candlestick',
      'chord',
      'contour',
      'density',
      'dumbbell',
      'errorBar',
      'funnel',
      'gantt',
      'gauge',
      'heatmap',
      'hexbin',
      'histogram',
      'icicle',
      'line',
      'marimekko',
      'network',
      'ohlc',
      'pack',
      'parallel',
      'pie',
      'polarBar',
      'radar',
      'radialBar',
      'rangeArea',
      'rangeBar',
      'sankey',
      'scatter',
      'streamgraph',
      'sunburst',
      'timeline',
      'tree',
      'treemap',
      'venn',
      'violin',
      'waffle',
      'waterfall',
    ]);

    const emptyReg = createRegistry();
    expect(() =>
      compileScene(opts, data, { width: 320, height: 200, measurer, registry: emptyReg }),
    ).toThrowError(OrdinateError);
    try {
      compileScene(opts, data, { width: 320, height: 200, measurer, registry: emptyReg });
    } catch (err) {
      expect((err as OrdinateError).code).toBe('unknown-type');
    }

    const s1 = toSvg(compileScene(opts, data, { width: 320, height: 200, measurer }).scene);
    const s2 = toSvg(
      compileScene(opts, data, { width: 320, height: 200, measurer, registry: defaultReg }).scene,
    );
    expect(s1).toBe(s2);
  });

  it('decimates dense lines, suppresses static markers while keeping anchors, and renders active hover marker (#37)', () => {
    const pts = Array.from({ length: 2000 }, (_, i) => [i, Math.sin(i * 0.05) * 40 + 50] as const);
    const autoOpts = normalizeOptions({ type: 'line', id: 's', data: pts });
    const autoData = prepareData(autoOpts);
    const compiled = compileScene(autoOpts, autoData, { width: 320, height: 200, measurer });
    const seriesGroup = compiled.scene.root.children.find(
      (n) => n.kind === 'group' && n.id === 'series-s',
    )!;
    expect(seriesGroup.kind).toBe('group');
    if (seriesGroup.kind === 'group') {
      const circles = seriesGroup.children.filter((c) => c.kind === 'circle');
      const pathNode = seriesGroup.children.find((c) => c.kind === 'path');
      expect(circles).toHaveLength(0);
      expect(pathNode?.kind).toBe('path');
      if (pathNode?.kind === 'path') {
        expect(pathNode.d.split(' L ').length).toBeLessThan(800);
      }
    }
    expect(compiled.anchors).toHaveLength(2000);

    // Interaction overlay adds 1 transient active marker circle without full marker emission
    const hoveredScene = applyInteractionStates(compiled.scene, compiled.interactionMeta, {
      hovered: { seriesId: 's', dataIndex: 1000 },
    });
    const hoveredGroup = hoveredScene.root.children.find(
      (n) => n.kind === 'group' && n.id === 'series-s',
    )!;
    if (hoveredGroup.kind === 'group') {
      const activeMarkers = hoveredGroup.children.filter((c) => c.kind === 'circle');
      expect(activeMarkers).toHaveLength(1);
      expect(activeMarkers[0]?.ref?.dataIndex).toBe(1000);
    }

    // decimation: 'off' or fullResolution emits all segments + markers
    const offOpts = normalizeOptions({ type: 'line', id: 's', data: pts, decimation: 'off' });
    const offCompiled = compileScene(offOpts, prepareData(offOpts), {
      width: 320,
      height: 200,
      measurer,
    });
    const offGroup = offCompiled.scene.root.children.find(
      (n) => n.kind === 'group' && n.id === 'series-s',
    )!;
    if (offGroup.kind === 'group') {
      expect(offGroup.children.filter((c) => c.kind === 'circle')).toHaveLength(2000);
    }
  });
});
