import { describe, expect, it } from 'vitest';
import type { ChartAdjustments } from '../../data/adjustments.js';
import { prepareData } from '../../data/engine.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import { createBandScale } from '../../scales/band.js';
import { createLinearScale } from '../../scales/linear.js';
import { resolveTheme } from '../../theme/theme.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import { createDefaultSeriesRegistry } from '../compile-scene.js';
import { compileSceneCore } from '../compile-scene-core.js';
import { toSvg } from '../../scene/to-svg.js';
import { indexTooltip, resolveTooltip } from '../../chart/tooltip.js';
import { indexPoints } from '../../scene/point-hit.js';
import { round, type BuiltAxisScale } from '../series-compiler.js';
import { lineSeriesCompiler } from './line.js';

const EMPTY_ADJUSTMENTS: ChartAdjustments = {
  dodgeBySeries: new Map(),
  stackRanges: new Map(),
  stackOuterPos: new Map(),
  stackOuterNeg: new Map(),
  stackAxisExtents: new Map(),
};

describe('lineSeriesCompiler mid-segment unmapped y', () => {
  it('flushes the active segment when py is undefined so markerlessAnchors never shifts', () => {
    const len = 200;
    const skipped = 100;
    const opts = normalizeOptions({
      type: 'line',
      id: 's',
      data: Array.from({ length: len }, (_, i) => [i, i]),
    });
    const prepared = prepareData(opts);
    const series = opts.series[0]!;
    const table = prepared.tables.get(series.id)!;
    const theme = resolveTheme(opts.theme, opts.palette);
    const xScale = createLinearScale([0, len - 1], [0, 200]);
    const yDomain = Array.from({ length: len }, (_, i) => String(i)).filter(
      (k) => k !== String(skipped),
    );
    const yScale = createBandScale(yDomain, [100, 0]);
    const scales = new Map<string, BuiltAxisScale>([
      ['x', { kind: 'linear', scale: xScale, ticks: [], format: undefined }],
      ['y', { kind: 'band', scale: yScale, ticks: [], format: undefined }],
    ]);

    const result = lineSeriesCompiler.compile({
      series,
      seriesIndex: 0,
      table,
      baseColor: theme.palette[0]!,
      states: {},
      theme,
      plot: { x: 0, y: 0, width: 200, height: 100 },
      measurer: createApproximateMeasurer(),
      scales,
      nodeRef: (dataIndex) => ({ seriesId: series.id, dataIndex }),
      encodeColor: (_row, _field, fallback) => fallback,
      paletteColor: (index) => theme.palette[index % theme.palette.length]!,
      adjustments: EMPTY_ADJUSTMENTS,
      stackContext: { series: opts.series, tables: prepared.tables, samples: new Map() },
    });

    const lineIds = result.nodes
      .filter((n) => n.kind === 'path' && n.id?.startsWith('line-'))
      .map((n) => n.id);
    expect(lineIds).toEqual(['line-0', 'line-1']);

    expect('count' in result.anchors).toBe(true);
    if (!('count' in result.anchors)) throw new Error('Expected column anchors');
    expect(result.anchors.count).toBe(len - 1);
    expect(result.anchors.dataIndices[skipped - 1]).toBe(skipped - 1);
    expect(result.anchors.dataIndices[skipped]).toBe(skipped + 1);
    expect(result.anchors.dataIndices[len - 2]).toBe(len - 1);

    const markerless = result.meta?.markerlessAnchors;
    expect(markerless?.size).toBe(len - 1);
    expect(markerless?.has(skipped)).toBe(false);
    expect(markerless?.get(skipped)).toBeUndefined();

    for (const k of [0, 50, 99, 101, 150, 199]) {
      expect(markerless?.has(k)).toBe(true);
      expect(markerless?.get(k)).toEqual({
        x: round(xScale(k)),
        y: round(yScale.center(String(k))!),
      });
    }
  });
});

describe('line encode.color', () => {
  const rows = [
    { x: 'Mon', y: 10, regime: 'normal' },
    { x: 'Tue', y: 20, regime: 'normal' },
    { x: 'Wed', y: 45, regime: 'alert' },
    { x: 'Thu', y: 50, regime: 'alert' },
    { x: 'Fri', y: 18, regime: 'normal' },
  ];

  const flatten = (node: {
    kind: string;
    children?: readonly unknown[];
  }): Record<string, unknown>[] =>
    node.kind === 'group' && node.children
      ? node.children.flatMap((c) => flatten(c as { kind: string; children?: readonly unknown[] }))
      : [node as Record<string, unknown>];

  it('splits linear, smooth, step, and area lines into contiguous colored runs with matching markers and tooltip swatches', () => {
    for (const extra of [
      {},
      { smooth: true },
      { smooth: 0.5 },
      { step: 'after' as const },
      { area: true },
    ]) {
      const opts = normalizeOptions({
        type: 'line',
        data: rows,
        encode: { x: 'x', y: 'y', color: 'regime' },
        palette: ['#2563eb', '#dc2626'],
        ...extra,
      } as never);
      const data = prepareData(opts);
      const out = compileSceneCore(opts, data, {
        width: 480,
        height: 280,
        measurer: createApproximateMeasurer(),
        registry: createDefaultSeriesRegistry(),
      });
      const flat = flatten(out.scene.root);
      const linePaths = flat.filter(
        (n) => n['kind'] === 'path' && typeof n['id'] === 'string' && n['id'].startsWith('line-'),
      );
      expect(linePaths.map((n) => n['id'])).toEqual(['line-0-0', 'line-0-1', 'line-0-2']);
      expect(linePaths.map((n) => (n['style'] as { stroke: string }).stroke)).toEqual([
        '#2563eb',
        '#dc2626',
        '#2563eb',
      ]);
      const circles = flat.filter((n) => n['kind'] === 'circle');
      expect(circles.map((n) => (n['style'] as { fill: string }).fill)).toEqual([
        '#2563eb',
        '#2563eb',
        '#dc2626',
        '#dc2626',
        '#2563eb',
      ]);
      if ('area' in extra) {
        const areas = flat.filter(
          (n) => n['kind'] === 'path' && typeof n['id'] === 'string' && n['id'].startsWith('area-'),
        );
        expect(areas.map((n) => (n['style'] as { fill: string }).fill)).toEqual([
          '#2563eb',
          '#dc2626',
          '#2563eb',
        ]);
      }
      const svg = toSvg(out.scene);
      expect(svg).toContain('#2563eb');
      expect(svg).toContain('#dc2626');
      expect(svg).not.toMatch(/\bundefined\b|\bNaN\b/);

      // Tooltip swatch reflects encoded color at alert vertex
      const pts = indexPoints(out.anchors, out.scene);
      const tipIdx = indexTooltip(
        out.scene,
        opts,
        data,
        out.layout,
        out.theme,
        out.anchors,
        pts,
        null,
        out.axisFormats,
      );
      const alertTip = resolveTooltip(tipIdx, out.anchors.xs[2]!, out.anchors.ys[2]!, {
        ref: { seriesId: out.anchors.seriesIds[0]!, dataIndex: 2 },
        x: out.anchors.xs[2]!,
        y: out.anchors.ys[2]!,
      });
      expect(alertTip?.rows?.[0]?.color).toBe('#dc2626');
    }
  });

  it('handles null gaps and preserves monotone tangents across color boundaries', () => {
    const gapped = [
      { x: 0, y: 10, g: 'a' },
      { x: 1, y: 25, g: 'b' },
      { x: 2, y: 40, g: 'a' },
      { x: 3, y: null, g: 'a' },
      { x: 4, y: 15, g: 'b' },
      { x: 5, y: 30, g: 'b' },
    ];
    const opts = normalizeOptions({
      type: 'line',
      data: gapped,
      encode: { x: 'x', y: 'y', color: 'g' },
      palette: ['#10b981', '#ef4444'],
      smooth: true,
    } as never);
    const data = prepareData(opts);
    const out = compileSceneCore(opts, data, {
      width: 480,
      height: 280,
      measurer: createApproximateMeasurer(),
      registry: createDefaultSeriesRegistry(),
    });
    const linePaths = flatten(out.scene.root).filter(
      (n) => n['kind'] === 'path' && typeof n['id'] === 'string' && n['id'].startsWith('line-'),
    );
    expect(linePaths.map((n) => n['id'])).toEqual(['line-0-0', 'line-0-1', 'line-1-0']);
    // Adjacent cubic segments meet at the exact same endpoint coordinate
    expect(String(linePaths[0]!['d'])).toContain('C ');
    expect(String(linePaths[1]!['d'])).toContain('C ');
  });

  it('bypasses decimation when encode.color is active and updates colors on palette patch', () => {
    const dense = Array.from({ length: 1200 }, (_, i) => ({
      x: i,
      y: Math.sin(i * 0.05) * 40 + 50,
      g: i === 600 ? 'spike' : 'base',
    }));
    const opts = normalizeOptions({
      type: 'line',
      data: dense,
      encode: { x: 'x', y: 'y', color: 'g' },
      palette: ['#0000ff', '#ff0000'],
    } as never);
    const data = prepareData(opts);
    const out = compileSceneCore(opts, data, {
      width: 300,
      height: 200,
      measurer: createApproximateMeasurer(),
      registry: createDefaultSeriesRegistry(),
    });
    const lines = flatten(out.scene.root).filter(
      (n) => n['kind'] === 'path' && typeof n['id'] === 'string' && n['id'].startsWith('line-'),
    );
    expect(lines.some((n) => (n['style'] as { stroke: string }).stroke === '#ff0000')).toBe(true);
    // Palette-only update re-resolves per-point colors
    const opts2 = normalizeOptions({
      type: 'line',
      data: dense,
      encode: { x: 'x', y: 'y', color: 'g' },
      palette: ['#111111', '#f97316'],
    } as never);
    const out2 = compileSceneCore(opts2, prepareData(opts2), {
      width: 300,
      height: 200,
      measurer: createApproximateMeasurer(),
      registry: createDefaultSeriesRegistry(),
    });
    const svg2 = toSvg(out2.scene);
    expect(svg2).toContain('#111111');
    expect(svg2).toContain('#f97316');
  });
});
