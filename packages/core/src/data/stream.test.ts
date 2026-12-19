import { describe, expect, it } from 'vitest';
import { prepareData } from './engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { createStreamStore } from './stream.js';

describe('createStreamStore (columnar ring buffer)', () => {
  it('bounds numeric buffers, keeps initial data immutable, and advances monotonic sequence keys', () => {
    const initial = [10, 20, 30];
    const options = normalizeOptions({
      type: 'line',
      id: 's',
      data: initial,
      stream: { maxPoints: 4 },
    });
    expect(options.animation.enabled).toBe(false);
    const store = createStreamStore(options);
    const axes = prepareData(options, undefined, store.tables()).axes;

    expect(store.append('s', 40, options, axes)).toBe(true);
    let table = store.tables().get('s')!;
    expect(table.rawData).toEqual([10, 20, 30, 40]);
    expect(table.keys).toEqual([0, 1, 2, 3]);
    expect(table.keyed).toBe(true);

    expect(store.append('s', [50, null], options, axes)).toBe(true);
    table = store.tables().get('s')!;
    expect(table.rawData).toEqual([30, 40, 50, null]);
    expect(table.keys).toEqual([2, 3, 4, 5]);
    expect(table.numericColumn?.('__value')).toBeUndefined(); // null gap present
    const getY = table.col('__value');
    expect([0, 1, 2, 3].map((i) => getY(i))).toEqual([30, 40, 50, null]);

    // Filling past the gap restores the zero-copy typed numericColumn fast path
    store.append('s', [60, 70, 80, 90], options, axes);
    table = store.tables().get('s')!;
    expect(table.keys).toEqual([6, 7, 8, 9]);
    expect(Array.from(table.numericColumn!('__value')!)).toEqual([60, 70, 80, 90]);
    expect(initial).toEqual([10, 20, 30]);
  });

  it('supports empty initial tuple series on linear and time axes and rejects invalid batches atomically', () => {
    const options = normalizeOptions({
      type: 'line',
      id: 't',
      data: [],
      axes: { x: { type: 'linear' } },
      stream: { maxPoints: 3 },
    });
    const store = createStreamStore(options);
    const axes = prepareData(options, undefined, store.tables()).axes;

    expect(store.append('t', [], options, axes)).toBe(false);
    expect(store.append('t', [1, 10], options, axes)).toBe(true);
    expect(
      store.append(
        't',
        [
          [2, 20],
          [3, 30],
        ],
        options,
        axes,
      ),
    ).toBe(true);
    expect(() =>
      store.append(
        't',
        [
          [4, 40],
          [5, Number.NaN],
        ],
        options,
        axes,
      ),
    ).toThrow(/finite number/);

    const table = store.tables().get('t')!;
    expect(table.keys).toEqual([0, 1, 2]);
    expect(Array.from(table.numericColumn!('__x')!)).toEqual([1, 2, 3]);
    expect(Array.from(table.numericColumn!('__y')!)).toEqual([10, 20, 30]);
  });

  it('tracks dynamic scatter sizeMax and validates record dataKey uniqueness across surviving window', () => {
    const scatterOpts = normalizeOptions({
      type: 'scatter',
      id: 'b',
      data: [{ x: 1, y: 2, sz: 100 }],
      encode: { x: 'x', y: 'y', size: 'sz' },
      stream: { maxPoints: 2 },
    });
    const bStore = createStreamStore(scatterOpts);
    const bAxes = prepareData(scatterOpts, undefined, bStore.tables()).axes;
    expect(bStore.tables().get('b')!.sizeMax).toBe(100);
    bStore.append(
      'b',
      [
        { x: 2, y: 3, sz: 25 },
        { x: 3, y: 4, sz: 16 },
      ],
      scatterOpts,
      bAxes,
    );
    // Initial sz: 100 was evicted, so sizeMax drops to 25
    expect(bStore.tables().get('b')!.sizeMax).toBe(25);

    const keyedOpts = normalizeOptions({
      type: 'line',
      id: 'k',
      dataKey: 'id',
      data: [
        { id: 'a', x: 1, y: 10 },
        { id: 'b', x: 2, y: 20 },
      ],
      encode: { x: 'x', y: 'y' },
      stream: { maxPoints: 2 },
    });
    const kStore = createStreamStore(keyedOpts);
    const kAxes = prepareData(keyedOpts, undefined, kStore.tables()).axes;
    expect(() => kStore.append('k', { id: 'b', x: 3, y: 30 }, keyedOpts, kAxes)).toThrow(
      /Duplicate dataKey/,
    );
    // Replacing 'a' as it gets evicted is allowed
    expect(kStore.append('k', { id: 'a', x: 3, y: 30 }, keyedOpts, kAxes)).toBe(true);
    expect(kStore.tables().get('k')!.keys).toEqual(['b', 'a']);
  });

  it('preserves and resizes ring buffers across sync()', () => {
    const initial = normalizeOptions({
      type: 'line',
      id: 's',
      data: [1, 2, 3, 4],
      stream: { maxPoints: 4 },
    });
    const store = createStreamStore(initial);
    const axes = prepareData(initial, undefined, store.tables()).axes;
    store.append('s', 5, initial, axes); // [2, 3, 4, 5], keys [1, 2, 3, 4]

    const shrunk = normalizeOptions({
      type: 'line',
      id: 's',
      data: [1, 2, 3, 4],
      stream: { maxPoints: 2 },
    });
    const synced = store.sync(shrunk);
    const table = synced.tables().get('s')!;
    expect(table.rawData).toEqual([4, 5]);
    expect(table.keys).toEqual([3, 4]);
  });

  it('rejects unsupported series types for streaming', () => {
    expect(() =>
      normalizeOptions({ type: 'pie', data: [1, 2], stream: { maxPoints: 10 } }),
    ).toThrow(/not supported/);
    expect(() =>
      normalizeOptions({ type: 'line', data: [1, 2], stream: { maxPoints: 0 } }),
    ).toThrow(/positive integer/);
  });

  it('handles maxPoints: 1, initial truncation, oversized batches, and empty appends', () => {
    const opts = normalizeOptions({
      type: 'line',
      id: 's',
      data: [10, 20, 30, 40],
      stream: { maxPoints: 1 },
    });
    const store = createStreamStore(opts);
    const axes = prepareData(opts, undefined, store.tables()).axes;
    let table = store.tables().get('s')!;
    expect(table.rawData).toEqual([40]);
    expect(table.keys).toEqual([3]);

    expect(store.append('s', [], opts, axes)).toBe(false);
    expect(store.append('s', [50, 60, 70], opts, axes)).toBe(true);
    table = store.tables().get('s')!;
    expect(table.rawData).toEqual([70]);
    expect(table.keys).toEqual([6]);
    expect(Array.from(table.numericColumn!('__value')!)).toEqual([70]);
  });

  it('supports ISO-string and empty Date initialization on time axes', () => {
    const isoOpts = normalizeOptions({
      type: 'line',
      id: 't',
      data: [
        ['2026-01-01T00:00:00Z', 10],
        ['2026-01-01T00:01:00Z', 20],
      ],
      axes: { x: { type: 'time' } },
      stream: { maxPoints: 3 },
    });
    const isoStore = createStreamStore(isoOpts);
    const isoAxes = prepareData(isoOpts, undefined, isoStore.tables()).axes;
    expect(isoStore.append('t', ['2026-01-01T00:02:00Z', 30], isoOpts, isoAxes)).toBe(true);
    const isoTable = isoStore.tables().get('t')!;
    expect(isoTable.col('__x')(0)).toBeInstanceOf(Date);
    expect((isoTable.col('__x')(2) as Date).toISOString()).toBe('2026-01-01T00:02:00.000Z');
    expect(isoTable.col('__y')(2)).toBe(30);

    // Empty initial time-axis tuple series keeps Date objects on first Date append
    const emptyOpts = normalizeOptions({
      type: 'line',
      id: 'e',
      data: [],
      axes: { x: { type: 'time' } },
      stream: { maxPoints: 3 },
    });
    const emptyStore = createStreamStore(emptyOpts);
    const emptyAxes = prepareData(emptyOpts, undefined, emptyStore.tables()).axes;
    const d0 = new Date('2026-01-01T01:00:00Z');
    expect(emptyStore.append('e', [d0, 42], emptyOpts, emptyAxes)).toBe(true);
    expect(emptyStore.tables().get('e')!.col('__x')(0)).toEqual(d0);

    // Empty initial log-axis tuple series rejects non-positive appends atomically
    const logOpts = normalizeOptions({
      type: 'line',
      id: 'l',
      data: [],
      axes: { x: { type: 'log' }, y: { type: 'log' } },
      stream: { maxPoints: 3 },
    });
    const logStore = createStreamStore(logOpts);
    const logAxes = prepareData(logOpts, undefined, logStore.tables()).axes;
    expect(() =>
      logStore.append(
        'l',
        [
          [1, 10],
          [0, 20],
        ],
        logOpts,
        logAxes,
      ),
    ).toThrow(/positive/);
    expect(logStore.tables().get('l')!.rawData).toEqual([]);
    expect(logStore.append('l', [10, 100], logOpts, logAxes)).toBe(true);
    expect(logStore.tables().get('l')!.col('__x')(0)).toBe(10);
    expect(logStore.tables().get('l')!.col('__y')(0)).toBe(100);
  });

  it('maps horizontal bar channels accurately for numeric and record sources', () => {
    const numOpts = normalizeOptions({
      type: 'bar',
      id: 'hb',
      orientation: 'horizontal',
      labels: ['A', 'B'],
      data: [10, 20],
      stream: { maxPoints: 3 },
    });
    const numStore = createStreamStore(numOpts);
    const numAxes = prepareData(numOpts, undefined, numStore.tables()).axes;
    expect(numStore.append('hb', 30, numOpts, numAxes)).toBe(true);
    const nt = numStore.tables().get('hb')!;
    expect([0, 1, 2].map((i) => nt.col('__value')(i))).toEqual([10, 20, 30]);
    expect([0, 1, 2].map((i) => nt.col('__category')(i))).toEqual(['A', 'B', '2']);

    const recOpts = normalizeOptions({
      type: 'bar',
      id: 'hr',
      orientation: 'horizontal',
      data: [
        { cat: 'A', val: 10 },
        { cat: 'B', val: 20 },
      ],
      encode: { x: 'val', y: 'cat' },
      stream: { maxPoints: 2 },
    });
    const recStore = createStreamStore(recOpts);
    const recAxes = prepareData(recOpts, undefined, recStore.tables()).axes;
    expect(recStore.append('hr', { cat: 'C', val: 30 }, recOpts, recAxes)).toBe(true);
    const rt = recStore.tables().get('hr')!;
    expect([0, 1].map((i) => rt.col('cat')(i))).toEqual(['B', 'C']);
    expect([0, 1].map((i) => rt.col('val')(i))).toEqual([20, 30]);
    expect(() => recStore.append('hr', { cat: 'D', val: Number.NaN }, recOpts, recAxes)).toThrow(
      /finite number/,
    );
  });

  it('rejects negative appends on percent-stacked series and validates multi-series appendArgs', () => {
    const pctOpts = normalizeOptions({
      data: [
        { c: 'A', a: 10, b: 20 },
        { c: 'B', a: 15, b: 25 },
      ],
      series: [
        { id: 's1', type: 'bar', stack: 'tot', stackMode: 'percent', encode: { x: 'c', y: 'a' } },
        { id: 's2', type: 'bar', stack: 'tot', stackMode: 'percent', encode: { x: 'c', y: 'b' } },
      ],
      stream: { maxPoints: 4 },
    });
    const pctStore = createStreamStore(pctOpts);
    const pctAxes = prepareData(pctOpts, undefined, pctStore.tables()).axes;
    expect(() =>
      pctStore.appendArgs(
        [
          's1',
          [
            { c: 'C', a: 5, b: 5 },
            { c: 'D', a: -1, b: 5 },
          ],
        ],
        pctOpts,
        pctAxes,
      ),
    ).toThrow(/non-negative/);
    expect(pctStore.tables().get('s1')!.rawData).toHaveLength(2);
    expect(() => pctStore.appendArgs([{ c: 'C', a: 5, b: 5 }], pctOpts, pctAxes)).toThrow(
      /Specify a series id/,
    );
    expect(() =>
      pctStore.appendArgs(['missing', { c: 'C', a: 5, b: 5 }], pctOpts, pctAxes),
    ).toThrow(/Unknown series/);
    expect(pctStore.appendArgs(['s1', { c: 'C', a: 5, b: 5 }], pctOpts, pctAxes)).toBe(true);
    expect(pctStore.tables().get('s1')!.rawData).toHaveLength(3);
  });

  it('resets ring buffers when labels or data patch, and grows or shrinks on maxPoints change', () => {
    const opts = normalizeOptions({
      type: 'line',
      id: 's',
      labels: ['a', 'b'],
      data: [1, 2],
      stream: { maxPoints: 3 },
    });
    const store = createStreamStore(opts);
    const axes = prepareData(opts, undefined, store.tables()).axes;
    store.append('s', [3, 4], opts, axes);
    expect(store.tables().get('s')!.rawData).toEqual([2, 3, 4]);

    const grown = normalizeOptions({
      type: 'line',
      id: 's',
      labels: ['a', 'b'],
      data: [1, 2],
      stream: { maxPoints: 5 },
    });
    const grownStore = store.sync(grown, { stream: { maxPoints: 5 } });
    expect(grownStore.tables().get('s')!.rawData).toEqual([2, 3, 4]);
    expect(grownStore.tables().get('s')!.keys).toEqual([1, 2, 3]);

    const relabeled = normalizeOptions({
      type: 'line',
      id: 's',
      labels: ['x', 'y'],
      data: [1, 2],
      stream: { maxPoints: 5 },
    });
    const relabeledStore = grownStore.sync(relabeled, { labels: ['x', 'y'] });
    expect(relabeledStore.tables().get('s')!.rawData).toEqual([1, 2]);
    expect([0, 1].map((i) => relabeledStore.tables().get('s')!.col('__category')(i))).toEqual([
      'x',
      'y',
    ]);
  });
});
