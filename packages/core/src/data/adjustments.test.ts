import { describe, expect, it } from 'vitest';
import { normalizeOptions } from '../normalize/normalize.js';
import { computeChartAdjustments } from './adjustments.js';
import { materializeSeries, prepareData } from './engine.js';
import type { SeriesTable } from './types.js';

describe('computeChartAdjustments (#34)', () => {
  it('computes dodge groups, normal pos/neg stacks, percent stacks, outer caps, and hidden rescaling consistently', () => {
    const opts = normalizeOptions({
      labels: ['Q1', 'Q2'],
      series: [
        { id: 'd1', type: 'bar', data: [10, 20] },
        { id: 'd2', type: 'bar', data: [15, 25] },
        { id: 's1', type: 'bar', stack: 'net', data: [30, -20] },
        { id: 's2', type: 'bar', stack: 'net', data: [20, 40] },
        {
          id: 'p1',
          type: 'bar',
          stack: 'pct',
          stackMode: 'percent',
          axis: { y: 'y2' },
          data: [0, 30],
        },
        {
          id: 'p2',
          type: 'bar',
          stack: 'pct',
          stackMode: 'percent',
          axis: { y: 'y2' },
          data: [0, 70],
        },
      ],
      axes: { y2: { position: 'right' } },
    });
    const tables = new Map<string, SeriesTable>();
    for (const s of opts.series) tables.set(s.id, materializeSeries(s));

    const adj = computeChartAdjustments(
      opts,
      tables,
      new Map([
        ['y', 'linear'],
        ['y2', 'linear'],
      ]),
    );
    expect(adj.dodgeBySeries.get('d1')).toEqual({ peers: ['d1', 'd2'], index: 0, count: 2 });
    expect(adj.dodgeBySeries.get('d2')).toEqual({ peers: ['d1', 'd2'], index: 1, count: 2 });
    const rangeOf = (seriesId: string, idx: number) => {
      const arr = adj.stackRanges.get(seriesId);
      if (!arr) return undefined;
      const start = arr[idx * 2];
      return start === undefined || Number.isNaN(start)
        ? undefined
        : { start, end: arr[idx * 2 + 1]! };
    };
    expect(rangeOf('s1', 0)).toEqual({ start: 0, end: 30 });
    expect(rangeOf('s2', 0)).toEqual({ start: 30, end: 50 });
    expect(rangeOf('s1', 1)).toEqual({ start: 0, end: -20 });
    expect(rangeOf('s2', 1)).toEqual({ start: 0, end: 40 });
    expect(adj.stackOuterPos.get('net')?.get('Q1')).toBe('s2:0');
    expect(adj.stackOuterNeg.get('net')?.get('Q2')).toBe('s1:1');
    expect(rangeOf('p1', 0)).toBeUndefined(); // zero-total percent skipped
    expect(rangeOf('p2', 1)).toEqual({ start: 30, end: 100 });
    expect(adj.stackAxisExtents.get('y')).toMatchObject({ visMin: -20, visMax: 50 });
    expect(adj.stackAxisExtents.get('y2')).toMatchObject({ hasPercent: true });

    // Hiding s2 shrinks net stack extent & updates domain via prepareData
    const dataWithHidden = prepareData(opts, new Set(['s2']));
    expect(dataWithHidden.axes.get('y')?.domain).toEqual([-20, 30]);
    expect(dataWithHidden.adjustments?.stackOuterPos.get('net')?.get('Q1')).toBe('s1:0');
  });
});
