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

  it('keeps full signed extents when the first or all stack members are hidden', () => {
    const opts = normalizeOptions({
      series: [
        { type: 'bar', id: 'a', stack: 'net', data: [12, -7, null] },
        { type: 'bar', id: 'b', stack: 'net', data: [3, -4, null] },
      ],
    });
    const result = prepareData(opts, new Set(['a']));
    const adj = result.adjustments!;
    expect(adj.stackAxisExtents.get('y')).toMatchObject({
      fullMin: -11,
      fullMax: 15,
      visMin: -4,
      visMax: 3,
    });
    expect([...adj.stackRanges.get('b')!]).toEqual([0, 3, 0, -4, NaN, NaN]);
    expect(adj.stackRanges.has('a')).toBe(false);
    const none = prepareData(opts, new Set(['a', 'b']));
    expect(none.axes.get('y')?.domain).toEqual([-11, 15]);
    expect(none.adjustments?.stackRanges.size).toBe(0);
  });

  it('normalizes percentage ranges over visible values, preserving gaps', () => {
    const opts = normalizeOptions({
      series: [2, 3, 6].map((n, i) => ({
        id: String(i),
        type: 'bar',
        stack: 'share',
        stackMode: 'percent',
        data: [n, 0, null],
      })),
    });
    const { stackRanges, stackOuterPos } = prepareData(opts, new Set(['1'])).adjustments!;
    expect([...stackRanges.get('2')!]).toEqual([25, 100, NaN, NaN, NaN, NaN]);
    expect(stackOuterPos.get('share')?.get('0')).toBe('2:0');
  });
});
