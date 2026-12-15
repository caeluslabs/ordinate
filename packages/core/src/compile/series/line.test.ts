import { describe, expect, it } from 'vitest';
import type { ChartAdjustments } from '../../data/adjustments.js';
import { prepareData } from '../../data/engine.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import { createBandScale } from '../../scales/band.js';
import { createLinearScale } from '../../scales/linear.js';
import { resolveTheme } from '../../theme/theme.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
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
