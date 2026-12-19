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
});
