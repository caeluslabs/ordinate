import { describe, expect, it, vi } from 'vitest';
import { OrdinateError } from '../diagnostics/errors.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { inferScaleType, materializeSeries, prepareData } from './engine.js';
import { applyTransforms } from './transforms.js';

describe('inferScaleType', () => {
  it('infers category, linear, and time while requiring explicit time for ISO strings', () => {
    expect(inferScaleType(['Jan', 'Feb'])).toBe('category');
    expect(inferScaleType(['2026-01-01', '2026-02-01'])).toBe('category');
    expect(inferScaleType(['2026-01-01', '2026-02-01'], 'time')).toBe('time');
    expect(inferScaleType([new Date('2026-01-01'), new Date('2026-02-01')])).toBe('time');
    expect(inferScaleType([null, 10, 20])).toBe('linear');
    expect(inferScaleType([])).toBe('linear');
  });
});

describe('applyTransforms', () => {
  it('sorts, computes cumulative sums, normalizes groups, and bins without mutating input', () => {
    const rows = [
      { g: 'a', v: 20 },
      { g: 'a', v: 30 },
      { g: 'b', v: 10 },
    ];
    const sorted = applyTransforms(rows, [{ type: 'sort', by: 'v', order: 'desc' }]);
    expect(sorted.map((r) => r['v'])).toEqual([30, 20, 10]);
    expect(rows[0]?.['v']).toBe(20); // input untouched

    const cum = applyTransforms(rows, [{ type: 'cumulative', field: 'v' }]);
    expect(cum.map((r) => r['v'])).toEqual([20, 50, 60]);

    const norm = applyTransforms(rows, [{ type: 'normalize', field: 'v', groupBy: 'g' }]);
    expect(norm.map((r) => r['v'])).toEqual([0.4, 0.6, 1]);

    const binned = applyTransforms(
      [{ x: 1 }, { x: 2 }, { x: 8 }, { x: 10 }],
      [{ type: 'bin', field: 'x', thresholds: [0, 5, 10] }],
    );
    expect(binned).toEqual([
      { x0: 0, x1: 5, count: 2 },
      { x0: 5, x1: 10, count: 2 },
    ]);
  });
});

describe('materializeSeries', () => {
  it('snapshots numeric tuple columns without rereading the input during materialization', () => {
    let reads = 0;
    const point = [1, 2];
    Object.defineProperty(point, 1, { get: () => ++reads });
    const data = [point, [2, 3]];
    const opts = normalizeOptions({ type: 'line', data });
    data[1]![1] = 10;
    const table = materializeSeries(opts.series[0]);
    expect(table.col('__y')(1)).toBe(3);
    expect(table.rows).toEqual([
      { __x: 1, __y: 1 },
      { __x: 2, __y: 3 },
    ]);
    expect(reads).toBe(1);
    expect(table.rawData[0]).toBe(point);
  });

  it('keeps a numeric prefix when a gap changes tuple storage', () => {
    const opts = normalizeOptions({
      type: 'line',
      data: [
        [0, 7],
        [1, null],
        [2, 9],
      ],
    });
    const table = materializeSeries(opts.series[0]);
    expect(table.rows.map((r) => r['__y'])).toEqual([7, null, 9]);
    expect(() =>
      normalizeOptions({
        type: 'line',
        data: [
          [0, 7],
          [1, Infinity],
        ],
      }),
    ).toThrowError(expect.objectContaining({ path: 'data[1][1]' }));
  });

  it('keeps numeric fields in input order and snapshots values independently of raw data', () => {
    const data = [
      { amount: -0, time: 7 },
      { amount: 3.25, time: 4 },
    ];
    const opts = normalizeOptions({ type: 'line', data, encode: { x: 'time', y: 'amount' } });
    const prepared = prepareData(opts);
    const table = prepared.tables.get(opts.series[0].id)!;
    data[1]!.amount = 99;
    expect(prepared.axes.get('x')?.domain).toEqual([4, 7]);
    expect(prepared.axes.get('y')?.domain).toEqual([-0, 3.25]);
    expect(table.col('amount')(1)).toBe(3.25);
    expect(table.col('missing')(1)).toBeUndefined();
    expect(table.rows).toEqual([
      { amount: -0, time: 7 },
      { amount: 3.25, time: 4 },
    ]);
    expect(Object.keys(table.rows[1]!)).toEqual(['amount', 'time']);
    expect(table.rows).toBe(table.rows);
    expect(table.rawData).toBe(data);
  });

  it('preserves sparse and heterogeneous records without replaying getters on the prefix', () => {
    let reads = 0;
    const data = [
      {
        x: 0,
        get y() {
          return ++reads;
        },
      },
      { x: 1, y: 8 },
      {
        x: 2,
        y: 9,
        get label() {
          return ++reads;
        },
      },
      { x: 3, y: 10 },
      { y: null, x: 4 },
    ];
    Reflect.deleteProperty(data, 3);
    const opts = normalizeOptions({ type: 'line', data, encode: { x: 'x', y: 'y' } });
    const table = materializeSeries(opts.series[0]);
    expect(reads).toBe(2);
    expect(table.rows[0]).toEqual({ x: 0, y: 1 });
    expect(table.col('label')(2)).toBe(2);
    expect(3 in table.rows).toBe(false);
    expect(table.col('y')(4)).toBeNull();
    expect(reads).toBe(2);
  });

  it('rejects non-finite values in numeric columns even for hidden series', () => {
    const opts = normalizeOptions({
      series: [
        { type: 'line', id: 'visible', data: [1, 2] },
        {
          type: 'line',
          id: 'hidden',
          data: [
            { x: 0, y: 4 },
            { x: 1, y: Infinity },
          ],
          encode: { x: 'x', y: 'y' },
        },
      ],
    });
    expect(() => prepareData(opts, new Set(['hidden']))).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'axes.y' }),
    );
  });

  it('reads later record getters once and shares the snapshot across columns and rows', () => {
    let reads = 0;
    const data = Array.from({ length: 300 }, (_, x) => ({ x, y: x }));
    data[299] = {
      x: 299,
      get y() {
        return ++reads;
      },
    };
    const opts = normalizeOptions({ type: 'line', data, encode: { x: 'x', y: 'y' } });
    const table = materializeSeries(opts.series[0]);
    expect(table.col('y')(299)).toBe(1);
    expect(table.rows[299]?.['y']).toBe(1);
    expect(reads).toBe(1);
    expect(table.rawData[299]).toBe(data[299]);
  });

  it('materializes records, numeric arrays, tuples, and pie items with stable keys', () => {
    const records = normalizeOptions({
      data: [
        { month: 'Jan', rev: 100 },
        { month: 'Feb', rev: 200 },
      ],
      dataKey: 'month',
      series: [{ type: 'bar', encode: { x: 'month', y: 'rev' } }],
    });
    const recTable = materializeSeries(records.series[0]);
    expect(recTable.keys).toEqual(['Jan', 'Feb']);
    expect(recTable.rows).toHaveLength(2);

    const numeric = normalizeOptions({ type: 'line', labels: ['A', 'B'], data: [10, null] });
    const numTable = materializeSeries(numeric.series[0]);
    expect(numTable.keys).toEqual([0, 1]);
    expect(numTable.rows).toEqual([
      { __category: 'A', __value: 10 },
      { __category: 'B', __value: null },
    ]);

    const pts = normalizeOptions({
      type: 'line',
      data: [
        [1, 10],
        [2, 20],
      ],
    });
    expect(materializeSeries(pts.series[0]).rows).toEqual([
      { __x: 1, __y: 10 },
      { __x: 2, __y: 20 },
    ]);

    const pie = normalizeOptions({
      type: 'pie',
      data: [
        { name: 'Desktop', value: 60 },
        { name: 'Mobile', value: 40 },
      ],
    });
    expect(materializeSeries(pie.series[0]).rows).toEqual([
      { name: 'Desktop', value: 60 },
      { name: 'Mobile', value: 40 },
    ]);
  });
});

describe('prepareData', () => {
  it('skips fixed linear tuple extents while still inferring partial bounds', () => {
    const opts = normalizeOptions({
      type: 'line',
      data: [
        [1, 2],
        [3, 7],
      ],
      axes: { x: { type: 'linear', min: 0, max: 5 }, y: { type: 'linear', min: 1 } },
    });
    const series = opts.series[0];
    const table = materializeSeries(series);
    const col = vi.spyOn(table, 'col');
    const { axes } = prepareData(opts, undefined, new Map([[series.id, table]]));
    expect(axes.get('x')?.domain).toEqual([0, 5]);
    expect(axes.get('y')?.domain).toEqual([1, 7]);
    expect(col).not.toHaveBeenCalledWith('__x');
    expect(col).toHaveBeenCalledWith('__y');
  });

  it('still validates fixed bounds, logarithmic tuples and nonnumeric records', () => {
    const fixed = { min: 1, max: 10 };
    for (const options of [
      { data: [[1, 2]], axes: { y: { min: 5, max: 2 } } },
      { data: [[1, 0]], axes: { y: { type: 'log', ...fixed } } },
      {
        data: [{ x: 1, y: 'bad' }],
        encode: { x: 'x', y: 'y' },
        axes: { y: { type: 'linear', ...fixed } },
      },
    ])
      expect(() => prepareData(normalizeOptions({ type: 'line', ...options }))).toThrow(
        OrdinateError,
      );
  });

  it.each(['category', 'time'])('rejects a %s value axis on a horizontal bar', (type) => {
    const opts = normalizeOptions({
      series: [{ type: 'bar', orientation: 'horizontal', data: [1, 2], axis: { x: 'amount' } }],
      axes: { amount: { type } },
    });
    expect(() => prepareData(opts)).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'axes.amount.type' }),
    );
  });

  it('rejects a category value axis inferred from bar records', () => {
    const opts = normalizeOptions({
      type: 'bar',
      data: [{ category: 'Jan', value: 'high' }],
      encode: { x: 'category', y: 'value' },
    });
    expect(() => prepareData(opts)).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'axes.y.type' }),
    );
  });

  it('infers category x and zero-anchored linear y for vertical bars', () => {
    const opts = normalizeOptions({
      type: 'bar',
      labels: ['Jan', 'Feb', 'Mar'],
      data: [100, 200, 150],
    });
    const result = prepareData(opts);
    expect(result.axes.get('x')).toEqual({
      id: 'x',
      type: 'category',
      categories: ['Jan', 'Feb', 'Mar'],
    });
    expect(result.axes.get('y')).toEqual({
      id: 'y',
      type: 'linear',
      domain: [0, 200],
    });
  });

  it('flips axis roles for horizontal shorthand bars and respects explicit min/max', () => {
    const opts = normalizeOptions({
      type: 'bar',
      orientation: 'horizontal',
      labels: ['A', 'B'],
      data: [50, 80],
      axes: { x: { min: 20 } },
    });
    const result = prepareData(opts);
    expect(result.axes.get('y')).toEqual({ id: 'y', type: 'category', categories: ['A', 'B'] });
    expect(result.axes.get('x')).toEqual({ id: 'x', type: 'linear', domain: [20, 80] });
  });

  it('aggregates normal stacks (positive & negative separately) and percent stacks to [0, 100]', () => {
    const stacked = normalizeOptions({
      labels: ['Q1', 'Q2'],
      series: [
        { type: 'bar', data: [40, -10], stack: 's' },
        { type: 'bar', data: [60, -25], stack: 's' },
      ],
    });
    expect(prepareData(stacked).axes.get('y')).toEqual({
      id: 'y',
      type: 'linear',
      domain: [-35, 100],
    });

    const pct = normalizeOptions({
      labels: ['Q1', 'Q2'],
      series: [
        { type: 'bar', data: [20, 30], stack: 'p', stackMode: 'percent' },
        { type: 'bar', data: [80, 70], stack: 'p', stackMode: 'percent' },
      ],
    });
    expect(prepareData(pct).axes.get('y')).toEqual({
      id: 'y',
      type: 'linear',
      domain: [0, 100],
    });
  });

  it('handles dual y-axes, Date time axes, explicit ISO time axes, and rejects invalid log/time values', () => {
    const dual = normalizeOptions({
      data: [
        { d: '2026-01-01', rev: 100, margin: 0.4 },
        { d: '2026-03-01', rev: 250, margin: 0.25 },
      ],
      axes: { x: { type: 'time' }, y2: { position: 'right' } },
      series: [
        { id: 'rev', type: 'bar', encode: { x: 'd', y: 'rev' } },
        { id: 'm', type: 'line', encode: { x: 'd', y: 'margin' }, axis: { y: 'y2' } },
      ],
    });
    const res = prepareData(dual);
    expect(res.axes.get('x')?.type).toBe('time');
    expect(res.axes.get('x')?.timeDomain?.[0].toISOString().slice(0, 10)).toBe('2026-01-01');
    expect(res.axes.get('x')?.timeDomain?.[1].toISOString().slice(0, 10)).toBe('2026-03-01');
    expect(res.axes.get('y')?.domain).toEqual([0, 250]);
    expect(res.axes.get('y2')?.domain).toEqual([0.25, 0.4]);

    const badLog = normalizeOptions({
      type: 'line',
      data: [10, 0, 100],
      axes: { y: { type: 'log' } },
    });
    expect(() => prepareData(badLog)).toThrow(OrdinateError);

    const negLog = normalizeOptions({
      type: 'line',
      data: [10, -5, 100],
      axes: { y: { type: 'log' } },
    });
    expect(() => prepareData(negLog)).toThrow(OrdinateError);

    const badTime = normalizeOptions({
      type: 'line',
      labels: ['not-a-date'],
      data: [1],
      axes: { x: { type: 'time' } },
    });
    expect(() => prepareData(badTime)).toThrow(OrdinateError);
  });

  it('rejects non-numeric values on linear axes and non-ISO strings on time axes', () => {
    const strOnLinear = normalizeOptions({
      type: 'line',
      labels: ['a', 'b'],
      data: [1, 2],
      axes: { x: { type: 'linear' } },
    });
    expect(() => prepareData(strOnLinear)).toThrow(OrdinateError);

    const generatedCatsOnTime = normalizeOptions({
      type: 'line',
      data: [1, 2],
      axes: { x: { type: 'time' } },
    });
    expect(() => prepareData(generatedCatsOnTime)).toThrow(OrdinateError);

    const looseStringsOnTime = normalizeOptions({
      type: 'line',
      labels: ['Jan 5', '7'],
      data: [1, 2],
      axes: { x: { type: 'time' } },
    });
    expect(() => prepareData(looseStringsOnTime)).toThrow(OrdinateError);

    const invalidCalendarDate = normalizeOptions({
      type: 'line',
      labels: ['2026-02-31'],
      data: [1],
      axes: { x: { type: 'time' } },
    });
    expect(() => prepareData(invalidCalendarDate)).toThrow(OrdinateError);

    const dateBoundOnInferredLinear = normalizeOptions({
      type: 'line',
      data: [1, 2],
      axes: { y: { min: new Date('2026-01-01T00:00:00Z') } },
    });
    expect(() => prepareData(dateBoundOnInferredLinear)).toThrow(OrdinateError);
  });

  it('rejects min/max bounds on inferred category axes', () => {
    const withMin = normalizeOptions({
      type: 'bar',
      labels: ['A', 'B'],
      data: [1, 2],
      axes: { x: { min: 0 } },
    });
    expect(() => prepareData(withMin)).toThrow(OrdinateError);
    const withMax = normalizeOptions({
      type: 'bar',
      labels: ['A', 'B'],
      data: [1, 2],
      axes: { x: { max: 5 } },
    });
    expect(() => prepareData(withMax)).toThrow(OrdinateError);
  });
});

describe('scatter domains', () => {
  it('fits each numeric axis to all visible data without forcing a zero baseline', () => {
    const options = normalizeOptions({
      series: [
        {
          id: 'a',
          type: 'scatter',
          data: [
            [12, -3],
            [10, -8],
            [10, -4],
          ],
        },
        {
          id: 'b',
          type: 'scatter',
          data: [
            [25, 5],
            [3, 2],
          ],
        },
      ],
    });
    const full = prepareData(options);
    expect(full.axes.get('x')).toMatchObject({ type: 'linear', domain: [3, 25] });
    expect(full.axes.get('y')?.domain).toEqual([-8, 5]);
    const filtered = prepareData(options, new Set(['b']));
    expect(filtered.axes.get('x')?.domain).toEqual([10, 12]);
    expect(filtered.axes.get('y')?.domain).toEqual([-8, -3]);
  });
  it.each(['category', 'time'])('rejects an explicitly bound %s scale', (type) => {
    const options = normalizeOptions({
      axes: { other: { type } },
      type: 'scatter',
      axis: { x: 'other' },
      data: [[1, 2]],
    });
    expect(() => prepareData(options)).toThrowError(
      expect.objectContaining({ code: 'invalid-option', path: 'axes.other.type' }),
    );
  });
});

describe('log domains', () => {
  it('computes positive domains for line and scatter series, hidden series, and empty data', () => {
    const lineOpts = normalizeOptions({
      axes: { y: { type: 'log' } },
      series: [
        { id: 'a', type: 'line', data: [12, 480] },
        { id: 'b', type: 'line', data: [3, 9500] },
      ],
    });
    expect(prepareData(lineOpts).axes.get('y')).toMatchObject({ type: 'log', domain: [3, 9500] });
    expect(prepareData(lineOpts, new Set(['b'])).axes.get('y')?.domain).toEqual([12, 480]);

    const scatterOpts = normalizeOptions({
      type: 'scatter',
      data: [
        [0.5, 2],
        [50, 2000],
      ],
      axes: { x: { type: 'log' }, y: { type: 'log' } },
    });
    const scatterData = prepareData(scatterOpts);
    expect(scatterData.axes.get('x')).toMatchObject({ type: 'log', domain: [0.5, 50] });
    expect(scatterData.axes.get('y')).toMatchObject({ type: 'log', domain: [2, 2000] });

    const allNull = normalizeOptions({
      type: 'line',
      data: [null, null],
      axes: { y: { type: 'log' } },
    });
    expect(prepareData(allNull).axes.get('y')?.domain).toEqual([1, 1]);

    const smallMaxEmpty = normalizeOptions({
      type: 'line',
      data: [],
      axes: { y: { type: 'log', max: 0.01 } },
    });
    expect(prepareData(smallMaxEmpty).axes.get('y')?.domain).toEqual([0.001, 0.01]);
  });

  it('rejects stacked series on a log axis and non-numeric strings on log axes', () => {
    const baseLine = normalizeOptions({
      series: [
        { id: 'a', type: 'line', stack: 's', data: [1, 10] },
        { id: 'b', type: 'line', stack: 's', data: [2, 20] },
      ],
    });
    expect(() => prepareData({ ...baseLine, axes: { y: { type: 'log' } } })).toThrowError(
      expect.objectContaining({ code: 'unsupported', path: 'axes.y.type' }),
    );

    const strOnLog = normalizeOptions({
      type: 'line',
      labels: ['a', 'b'],
      data: [1, 10],
      axes: { x: { type: 'log' } },
    });
    expect(() => prepareData(strOnLog)).toThrow(OrdinateError);
  });
});
