import { describe, expect, it, vi } from 'vitest';
import { OrdinateError, type ErrorCode } from '../diagnostics/errors.js';
import { normalizeInit, normalizeOptions, parseColorToken } from './normalize.js';

function expectError(
  fn: () => unknown,
  expected: { code: ErrorCode; path?: string; message?: string | RegExp },
): void {
  try {
    fn();
    expect.unreachable('Expected function to throw OrdinateError');
  } catch (err) {
    expect(err).toBeInstanceOf(OrdinateError);
    const e = err as OrdinateError;
    expect(e.code).toBe(expected.code);
    if (expected.path !== undefined) expect(e.path).toBe(expected.path);
    if (expected.message !== undefined) expect(e.message).toMatch(expected.message);
  }
}

describe('parseColorToken', () => {
  it('returns null for literal CSS colors', () => {
    expect(parseColorToken('#6366f1')).toBeNull();
    expect(parseColorToken('rgb(10, 20, 30)')).toBeNull();
    expect(parseColorToken('rebeccapurple')).toBeNull();
  });

  it('parses valid $token and $token/opacity references', () => {
    expect(parseColorToken('$accent-1')).toEqual({ name: 'accent-1' });
    expect(parseColorToken('$accent_2/50')).toEqual({ name: 'accent_2', opacity: 50 });
    expect(parseColorToken('$border/12.5')).toEqual({ name: 'border', opacity: 12.5 });
  });

  it('rejects malformed tokens and out-of-range opacity', () => {
    expectError(() => parseColorToken('', 'color'), { code: 'invalid-option', path: 'color' });
    expectError(() => parseColorToken('$', 'color'), { code: 'invalid-option', path: 'color' });
    expectError(() => parseColorToken('$1bad', 'color'), { code: 'invalid-option', path: 'color' });
    expectError(() => parseColorToken('$accent/120', 'color'), {
      code: 'invalid-option',
      path: 'color',
    });
    expectError(() => parseColorToken('$accent/abc', 'color'), {
      code: 'invalid-option',
      path: 'color',
    });
  });
});

describe('normalizeInit', () => {
  it('defaults to canvas with auto dimensions', () => {
    expect(normalizeInit()).toEqual({ renderer: 'canvas', width: 'auto', height: 'auto' });
    expect(
      normalizeInit({ renderer: 'canvas', width: 640, height: 360, devicePixelRatio: 2 }),
    ).toEqual({
      renderer: 'canvas',
      width: 640,
      height: 360,
      devicePixelRatio: 2,
    });
  });

  it('preserves the requested SVG renderer', () => {
    expect(normalizeInit({ renderer: 'svg' })).toEqual({
      renderer: 'svg',
      width: 'auto',
      height: 'auto',
    });
  });

  it('rejects invalid renderer and non-positive dimensions', () => {
    expectError(() => normalizeInit({ renderer: 'canvass' }), {
      code: 'invalid-option',
      path: 'init.renderer',
      message: /Did you mean 'canvas'/,
    });
    expectError(() => normalizeInit({ width: 0 }), { code: 'invalid-option', path: 'init.width' });
    expectError(() => normalizeInit({ height: -10 }), {
      code: 'invalid-option',
      path: 'init.height',
    });
    expectError(() => normalizeInit({ devicePixelRatio: Number.NaN }), {
      code: 'invalid-option',
      path: 'init.devicePixelRatio',
    });
  });
});

describe('normalizeOptions: shorthand and canonical unification', () => {
  it('reports the exact missing slot in sparse chart and theme palettes', () => {
    const palette = new Array<string>(2);
    palette[1] = '#fff';
    const bar = { type: 'bar', data: [1] };
    expectError(() => normalizeOptions({ ...bar, palette }), {
      code: 'invalid-option',
      path: 'palette[0]',
    });
    expectError(() => normalizeOptions({ ...bar, theme: { palette } }), {
      code: 'invalid-option',
      path: 'theme.palette[0]',
    });
  });

  it('normalizes shorthand bar with labels into canonical form feeding compose', () => {
    const input = { type: 'bar', labels: ['Jan', 'Feb', 'Mar'], data: [100, 200, 150] };
    const result = normalizeOptions(input);

    expect(result.mode).toBe('shorthand');
    expect(result.theme).toBe('light');
    expect(result.legend).toEqual({ enabled: 'auto', position: 'top', interactive: true });
    expect(result.tooltip).toEqual({ enabled: true, trigger: 'auto' });
    expect(result.animation).toEqual({
      enabled: true,
      duration: 400,
      easing: 'cubicOut',
      reducedMotion: 'system',
    });
    expect(result.series).toHaveLength(1);
    expect(result.series[0]).toMatchObject({
      id: '__series_0',
      explicitId: false,
      type: 'bar',
      axis: { x: 'x', y: 'y' },
      source: { kind: 'numeric', values: [100, 200, 150], labels: ['Jan', 'Feb', 'Mar'] },
      spec: { type: 'bar', orientation: 'vertical', encode: { x: '__category', y: '__value' } },
      composition: {
        coordinate: { type: 'cartesian' },
        marks: [{ type: 'rect', encode: { x: '__category', y: '__value' } }],
      },
    });
    // Never mutates caller input
    expect('series' in input).toBe(false);
  });

  it('flips category/value encoding for horizontal shorthand bars, but not for tuples', () => {
    const horiz = normalizeOptions({
      type: 'bar',
      orientation: 'horizontal',
      labels: ['A', 'B'],
      data: [10, 20],
    });
    expect(horiz.series[0].spec).toMatchObject({
      type: 'bar',
      orientation: 'horizontal',
      encode: { x: '__value', y: '__category' },
    });
    expect(horiz.series[0].composition.coordinate).toEqual({ type: 'cartesian', transpose: true });

    const tuples = normalizeOptions({
      type: 'bar',
      orientation: 'horizontal',
      data: [
        ['A', 10],
        ['B', 20],
      ],
    });
    expect(tuples.series[0].source.kind).toBe('points');
    expect(tuples.series[0].spec).toMatchObject({ encode: { x: '__x', y: '__y' } });
  });

  it('normalizes canonical multi-series chart from api-spec.md', () => {
    const sales = [
      { month: 'Jan', revenue: 100000, margin: 0.4 },
      { month: 'Feb', revenue: 200000, margin: 0.32 },
    ];
    const result = normalizeOptions({
      title: 'Business performance',
      subtitle: { text: 'FY26', align: 'center' },
      data: sales,
      dataKey: 'month',
      locale: 'en-IN',
      series: [
        { id: 'revenue', type: 'bar', encode: { x: 'month', y: 'revenue' }, color: '$accent-1' },
        {
          id: 'margin',
          type: 'line',
          encode: { x: 'month', y: 'margin' },
          axis: { y: 'y2' },
          smooth: true,
        },
      ],
      axes: {
        y: {
          min: 0,
          format: { style: 'currency', currency: 'INR' },
          grid: { style: { lineDash: [4, 4] } },
        },
        y2: { position: 'right', format: { style: 'percent' } },
      },
      legend: 'auto',
      tooltip: true,
      theme: 'light',
      animation: {
        easing: 'cubicOut',
        stagger: 30,
        enter: { duration: 600, delay: 0 },
        update: { easing: 'cubicInOut' },
        exit: { duration: 200, easing: 'quadIn' },
      },
    });

    expect(result.mode).toBe('canonical');
    expect(result.title).toEqual({ text: 'Business performance', align: 'left' });
    expect(result.subtitle).toEqual({ text: 'FY26', align: 'center' });
    expect(result.series).toHaveLength(2);
    expect(result.series[0].id).toBe('revenue');
    expect(result.series[0].source).toEqual({ kind: 'records', rows: sales, dataKey: 'month' });
    expect(result.series[1]?.axis).toEqual({ x: 'x', y: 'y2' });
    expect(result.series[1]?.composition.marks[0]).toMatchObject({
      type: 'line',
      curve: 'monotone',
    });
  });

  it('normalizes pie shorthand with named items, numeric arrays, and encoded records', () => {
    const named = normalizeOptions({
      type: 'pie',
      innerRadius: '55%',
      data: [
        { name: 'Desktop', value: 60 },
        { name: 'Mobile', value: 40 },
      ],
    });
    expect(named.series[0].source.kind).toBe('pie');
    expect(named.series[0].composition).toEqual({
      coordinate: { type: 'polar', innerRadius: '55%' },
      adjustments: [{ type: 'stack', mode: 'percent' }],
      marks: [{ type: 'arc', encode: { angle: 'value', group: 'name', color: 'name' } }],
    });

    const numeric = normalizeOptions({ type: 'pie', labels: ['A', 'B'], data: [30, 70] });
    expect(numeric.series[0].source.kind).toBe('numeric');

    const records = normalizeOptions({
      type: 'pie',
      data: [{ device: 'Web', share: 100 }],
      encode: { name: 'device', value: 'share' },
    });
    expect(records.series[0].composition.marks[0]).toMatchObject({
      encode: { angle: 'share', group: 'device', color: 'device' },
    });
  });

  it('assigns deterministic anonymous IDs without colliding with explicit IDs', () => {
    const result = normalizeOptions({
      series: [
        { id: '__series_0', type: 'line', data: [1, 2] },
        { type: 'line', data: [3, 4] },
      ],
    });
    expect(result.series.map((s) => s.id)).toEqual(['__series_0', '__series_1']);
    expect(result.series.map((s) => s.explicitId)).toEqual([true, false]);
  });
});

describe('normalizeOptions: record key discovery (#54)', () => {
  it('discovers sorted own enumerable keys across heterogeneous records and sparse arrays', () => {
    const prototype = { inherited: 7 };
    const first = Object.assign(Object.create(prototype), { z: 1, x: 2, id: 'a' });
    Object.defineProperty(first, 'hidden', { value: 8 });
    Object.defineProperty(first, Symbol('symbol'), { value: 9, enumerable: true });
    const data = [first, {}, { id: 'b', x: 3, y: 4, a: 5 }];
    Reflect.deleteProperty(data, 1);
    const series = [{ type: 'line', encode: { x: 'x', y: 'y' } }];
    const result = normalizeOptions({ data, dataKey: 'id', series });
    const expected = { kind: 'records', rows: data, dataKey: 'id' };
    expect(result.series[0]!.source).toEqual(expected);
    for (const key of ['hidden', 'inherited', 'symbol', 'missing']) {
      const invalid = { data, series: [{ type: 'line', encode: { x: 'x', y: key } }] };
      expectError(() => normalizeOptions(invalid), {
        code: 'unknown-field',
        path: 'series[0].encode.y',
        message: /Available: a, id, x, y, z\./,
      });
    }
    const empty = normalizeOptions({ data: [], dataKey: 'id', series });
    expect(empty.series[0]!.source).toEqual({
      kind: 'records',
      rows: [],
      dataKey: 'id',
    });
  });

  it('discovers each shared dataset once per pass and refreshes after mutation', () => {
    const data = [
      { id: 'a', x: 1, y: 2 },
      { id: 'b', x: 2, y: 3 },
    ];
    const other = [{ id: 'c', x: 1, y: 4 }];
    const original = Object.hasOwn;
    const records = new Set<unknown>([...data, ...other]);
    const spy = vi.spyOn(Object, 'hasOwn');
    const series = [
      { type: 'line', encode: { x: 'x', y: 'y' } },
      { type: 'line', data, encode: { x: 'x', y: 'y' } },
      { type: 'line', data: other, encode: { x: 'x', y: 'y' } },
      { type: 'line', data: other, encode: { x: 'x', y: 'y' } },
    ];
    const input = { data, dataKey: 'id', series };
    try {
      const result = normalizeOptions(input);
      const recordCalls = spy.mock.calls.filter(([row]) => records.has(row));
      expect(recordCalls).toHaveLength(9);
      const expected = [data, data, other, other].map((rows) => ({
        kind: 'records',
        rows,
        dataKey: 'id',
      }));
      expect(result.series.map((s) => s.source)).toEqual(expected);
    } finally {
      spy.mockRestore();
    }
    expect(Object.hasOwn).toBe(original);
    Object.assign(data[0]!, { extra: 5 });
    const updated = normalizeOptions({
      data,
      series: [{ type: 'line', encode: { x: 'x', y: 'extra' } }],
    });
    expect(updated.series[0]!.source).toEqual({ kind: 'records', rows: data });
    Reflect.deleteProperty(data[0]!, 'extra');
    const invalid = { data, series: [{ type: 'line', encode: { x: 'x', y: 'extra' } }] };
    expectError(() => normalizeOptions(invalid), {
      code: 'unknown-field',
      path: 'series[0].encode.y',
    });
  });
});

describe('normalizeOptions: dodge, stacks, and dataKey inheritance', () => {
  it('marks multiple unstacked bars sharing axes as grouped (dodge)', () => {
    const result = normalizeOptions({
      series: [
        { type: 'bar', data: [1, 2] },
        { type: 'bar', data: [3, 4] },
      ],
    });
    expect(result.series[0].composition.adjustments).toEqual([{ type: 'dodge' }]);
    expect(result.series[1]?.composition.adjustments).toEqual([{ type: 'dodge' }]);
  });

  it('validates stack axis compatibility, stackMode agreement, and non-negative percent stacks', () => {
    const ok = normalizeOptions({
      series: [
        { type: 'bar', data: [10, 20], stack: 's', stackMode: 'percent' },
        { type: 'bar', data: [30, 40], stack: 's', stackMode: 'percent' },
      ],
    });
    expect(ok.series[0].composition.adjustments).toEqual([
      { type: 'stack', groupBy: '__category', mode: 'percent' },
    ]);

    expectError(
      () =>
        normalizeOptions({
          axes: { y2: { position: 'right' } },
          series: [
            { type: 'bar', data: [1], stack: 's' },
            { type: 'bar', data: [2], stack: 's', axis: { y: 'y2' } },
          ],
        }),
      { code: 'invalid-binding', path: 'series[1].stack' },
    );

    expectError(
      () =>
        normalizeOptions({
          series: [
            { type: 'bar', data: [1], stack: 's', stackMode: 'percent' },
            { type: 'bar', data: [2], stack: 's', stackMode: 'normal' },
          ],
        }),
      { code: 'invalid-option', path: 'series[1].stackMode' },
    );

    expectError(
      () =>
        normalizeOptions({
          series: [{ type: 'bar', data: [10, -5], stack: 's', stackMode: 'percent' }],
        }),
      { code: 'invalid-option', path: 'series[0].data[1]' },
    );
  });

  it('applies dataKey inheritance rules and rejects duplicates or invalid keys', () => {
    const shared = [{ id: 'a', x: 1, y: 2 }];
    const localWithId = [{ id: 'b', x: 1, y: 3 }];
    const localWithoutId = [{ other: 'c', x: 1, y: 4 }];

    const res = normalizeOptions({
      data: shared,
      dataKey: 'id',
      series: [
        { type: 'line', encode: { x: 'x', y: 'y' } },
        { type: 'line', data: localWithId, encode: { x: 'x', y: 'y' } },
        { type: 'line', data: localWithoutId, encode: { x: 'x', y: 'y' } },
        { type: 'line', data: localWithoutId, dataKey: 'other', encode: { x: 'x', y: 'y' } },
      ],
    });

    expect(res.series[0].source).toMatchObject({ kind: 'records', dataKey: 'id' });
    expect(res.series[1]?.source).toMatchObject({ kind: 'records', dataKey: 'id' });
    expect(res.series[2]?.source).toEqual({ kind: 'records', rows: localWithoutId });
    expect(res.series[3]?.source).toMatchObject({ kind: 'records', dataKey: 'other' });

    expectError(
      () =>
        normalizeOptions({
          data: [
            { id: 'dup', x: 1, y: 2 },
            { id: 'dup', x: 2, y: 3 },
          ],
          dataKey: 'id',
          series: [{ type: 'line', encode: { x: 'x', y: 'y' } }],
        }),
      { code: 'duplicate-id', path: 'dataKey' },
    );
  });
});

describe('normalizeOptions: strict validation and diagnostics', () => {
  it('rejects structural errors, mixing modes, and top-level grid', () => {
    expectError(() => normalizeOptions(null), { code: 'invalid-option' });
    expectError(() => normalizeOptions({}), { code: 'invalid-option' });
    expectError(() => normalizeOptions({ type: 'bar', data: [1], grid: true }), {
      code: 'invalid-option',
      path: 'grid',
    });
    expectError(
      () => normalizeOptions({ type: 'bar', data: [1], series: [{ type: 'line', data: [1] }] }),
      {
        code: 'invalid-option',
        path: 'series',
      },
    );
    expectError(() => normalizeOptions({ series: [] }), { code: 'invalid-option', path: 'series' });
    expectError(() => normalizeOptions({ type: 'bar' }), { code: 'invalid-option', path: 'data' });
  });

  it('rejects unknown series types, duplicate IDs, and incompatible series options', () => {
    expectError(() => normalizeOptions({ type: 'baar', data: [1] }), {
      code: 'unknown-type',
      path: 'type',
      message: /Did you mean 'bar'/,
    });
    expectError(
      () =>
        normalizeOptions({
          series: [
            { id: 'a', type: 'bar', data: [1] },
            { id: 'a', type: 'line', data: [2] },
          ],
        }),
      { code: 'duplicate-id', path: 'series[1].id' },
    );
    expectError(() => normalizeOptions({ type: 'bar', data: [1], smooth: true }), {
      code: 'invalid-option',
      path: 'smooth',
    });
    expectError(() => normalizeOptions({ type: 'bar', data: [1], step: 'after' }), {
      code: 'invalid-option',
      path: 'step',
    });
    expectError(() => normalizeOptions({ type: 'pie', data: [1], axis: { x: 'x' } }), {
      code: 'invalid-option',
      path: 'axis',
    });
    expectError(() => normalizeOptions({ type: 'line', data: [1], style: { fill: 'red' } }), {
      code: 'invalid-option',
      path: 'style.fill',
    });
  });

  it('rejects invalid curves, unknown fields, length mismatches, and bad pie inputs', () => {
    expectError(
      () => normalizeOptions({ type: 'line', data: [1, 2], smooth: true, step: 'after' }),
      {
        code: 'invalid-option',
        path: 'step',
      },
    );
    expectError(() => normalizeOptions({ type: 'line', data: [1, 2], smooth: 1.5 }), {
      code: 'invalid-option',
      path: 'smooth',
    });
    expectError(() => normalizeOptions({ type: 'line', data: [1, 2], step: 'start' }), {
      code: 'invalid-option',
      path: 'step',
    });
    expectError(
      () =>
        normalizeOptions({
          data: [{ month: 'Jan', revenue: 100 }],
          series: [{ type: 'bar', encode: { x: 'month', y: 'reveneu' } }],
        }),
      { code: 'unknown-field', path: 'series[0].encode.y', message: /Did you mean 'revenue'/ },
    );
    expectError(() => normalizeOptions({ type: 'bar', data: [{ x: 1, y: 2 }] }), {
      code: 'invalid-option',
      path: 'encode',
    });
    expectError(() => normalizeOptions({ type: 'bar', labels: ['Jan'], data: [1, 2] }), {
      code: 'invalid-option',
      path: 'labels',
    });
    expectError(() => normalizeOptions({ type: 'pie', data: [{ name: 'A', value: -1 }] }), {
      code: 'invalid-option',
      path: 'data[0].value',
    });
    expectError(
      () => normalizeOptions({ type: 'pie', data: [1], innerRadius: '70%', outerRadius: '50%' }),
      { code: 'invalid-option', path: 'innerRadius' },
    );
  });

  it('rejects bad axis bindings, log bars, string formats, and invalid animation easing', () => {
    expectError(
      () =>
        normalizeOptions({
          axes: { secondary: {} },
          series: [{ type: 'line', data: [1], axis: { y: 'secondry' } }],
        }),
      { code: 'invalid-binding', path: 'series[0].axis.y', message: /Did you mean 'secondary'/ },
    );
    expectError(() => normalizeOptions({ type: 'bar', data: [1], axes: { y: { type: 'log' } } }), {
      code: 'unsupported',
      path: 'axis',
    });
    expectError(
      () =>
        normalizeOptions({
          type: 'bar',
          orientation: 'horizontal',
          data: [1],
          axes: { x: { type: 'log' } },
        }),
      { code: 'unsupported', path: 'axis' },
    );
    expectError(
      () =>
        normalizeOptions({
          series: [{ type: 'line', stack: 's', data: [1, 10] }],
          axes: { y: { type: 'log' } },
        }),
      { code: 'unsupported', path: 'series[0].stack' },
    );
    expectError(
      () =>
        normalizeOptions({
          type: 'line',
          data: [1, 10],
          axes: { y: { type: 'log' } },
          annotations: [{ id: 'a0', type: 'line', axis: 'y', value: 0 }],
        }),
      { code: 'invalid-option', path: 'annotations[0].value' },
    );
    expectError(
      () => normalizeOptions({ type: 'line', data: [1], axes: { y: { format: '$.2f' } } }),
      { code: 'unsupported', path: 'axes.y.format' },
    );
    expectError(
      () => normalizeOptions({ type: 'line', data: [1], axes: { y: { min: 10, max: 5 } } }),
      { code: 'invalid-option', path: 'axes.y' },
    );
    expectError(
      () => normalizeOptions({ type: 'line', data: [1], animation: { easing: 'bounce' } }),
      { code: 'invalid-option', path: 'animation.easing' },
    );
    expectError(() => normalizeOptions({ type: 'line', data: [1], zoom: { axes: ['bad'] } }), {
      code: 'invalid-binding',
      path: 'zoom.axes[0]',
    });
    expectError(
      () =>
        normalizeOptions({
          type: 'line',
          data: [1],
          annotations: [{ id: 'a1', type: 'line', axis: 'bad', value: 5 }],
        }),
      { code: 'invalid-binding', path: 'annotations[0].axis' },
    );
  });

  it('rejects unknown/typo option keys everywhere with didYouMean suggestions', () => {
    expectError(() => normalizeOptions({ type: 'line', data: [1, 2], smoth: true }), {
      code: 'invalid-option',
      path: 'smoth',
      message: /Did you mean 'smooth'/,
    });
    expectError(() => normalizeOptions({ titl: 'Hi', series: [{ type: 'bar', data: [1] }] }), {
      code: 'invalid-option',
      path: 'titl',
      message: /Did you mean 'title'/,
    });
    expectError(() => normalizeOptions({ series: [{ type: 'bar', data: [1], colr: 'red' }] }), {
      code: 'invalid-option',
      path: 'series[0].colr',
      message: /Did you mean 'color'/,
    });
    expectError(
      () =>
        normalizeOptions({
          type: 'bar',
          data: [{ a: 1, b: 2 }],
          encode: { x: 'a', y: 'b', siz: 'a' },
        }),
      { code: 'invalid-option', path: 'encode.siz' },
    );
    expectError(() => normalizeOptions({ type: 'line', data: [1], axes: { y: { mni: 0 } } }), {
      code: 'invalid-option',
      path: 'axes.y.mni',
      message: /Did you mean 'min'/,
    });
    expectError(() => normalizeOptions({ type: 'line', data: [1], style: { borderRadius: 4 } }), {
      code: 'invalid-option',
      path: 'style.borderRadius',
    });
    expectError(() => normalizeInit({ rendrer: 'canvas' }), {
      code: 'invalid-option',
      path: 'init.rendrer',
      message: /Did you mean 'renderer'/,
    });
  });

  it('rejects mismatched axis bound types and validates unused canonical shared dataKey', () => {
    expectError(
      () =>
        normalizeOptions({
          type: 'line',
          data: [1],
          axes: { y: { min: 0, max: new Date('2026-01-01T00:00:00Z') } },
        }),
      { code: 'invalid-option', path: 'axes.y' },
    );
    expectError(
      () =>
        normalizeOptions({
          type: 'line',
          data: [1],
          axes: { y: { type: 'linear', min: new Date('2026-01-01T00:00:00Z') } },
        }),
      { code: 'invalid-option', path: 'axes.y.min' },
    );
    expectError(
      () => normalizeOptions({ type: 'line', data: [1], axes: { y: { type: 'log', min: 0 } } }),
      { code: 'invalid-option', path: 'axes.y.min' },
    );
    expectError(
      () =>
        normalizeOptions({
          data: [{ month: 'Jan', rev: 10 }],
          dataKey: 'monht',
          series: [{ type: 'line', data: [1, 2] }],
        }),
      { code: 'unknown-field', path: 'dataKey', message: /Did you mean 'month'/ },
    );
  });

  it('explicitly rejects unimplemented and silent no-op options while accepting implemented states, selection, and aria', () => {
    // Implemented options (aria, states, interaction.selection) and disabled zoom remain valid.
    const valid = normalizeOptions({
      type: 'bar',
      data: [1, 2],
      aria: { description: 'Sales', keyboard: true, dataTable: true },
      zoom: false,
      interaction: { hover: true, selection: 'multiple' },
      states: {
        hover: { fill: '$accent-2', borderRadius: 6 },
        selected: { stroke: '#000', strokeWidth: 2 },
        dimmed: { opacity: 0.3 },
      },
    });
    expect(valid.aria).toEqual({
      enabled: true,
      description: 'Sales',
      keyboard: true,
      dataTable: true,
    });
    expect(valid.interaction.selection).toBe('multiple');
    expect(valid.series[0].states?.hover).toEqual({ fill: '$accent-2', borderRadius: 6 });

    expect(() => normalizeOptions({ type: 'line', data: [1, 2], aria: false })).not.toThrow();
    expect(() => normalizeOptions({ type: 'line', data: [1, 2], aria: true })).not.toThrow();

    // Line states reject fill; pie states reject negative radii; invalid keys are still rejected.
    expectError(
      () => normalizeOptions({ type: 'line', data: [1, 2], states: { hover: { fill: '#000' } } }),
      { code: 'invalid-option', path: 'states.hover.fill' },
    );
    expectError(
      () =>
        normalizeOptions({
          type: 'pie',
          data: [{ name: 'A', value: 1 }],
          states: { hover: { borderRadius: -1 } },
        }),
      { code: 'invalid-option', path: 'states.hover.borderRadius' },
    );
    expectError(() => normalizeOptions({ type: 'bar', data: [1, 2], states: { focused: {} } }), {
      code: 'invalid-option',
      path: 'states.focused',
    });
    expectError(() => normalizeOptions({ type: 'bar', data: [1, 2], aria: { unknownKey: true } }), {
      code: 'invalid-option',
      path: 'aria.unknownKey',
    });

    expect(normalizeOptions({ type: 'line', data: [[1, 2]], zoom: true }).zoom).toEqual({
      enabled: true,
      axes: ['x'],
      wheel: true,
      pan: true,
    });
    expectError(() => normalizeOptions({ type: 'line', data: [1, 2], zoom: { axes: [] } }), {
      code: 'invalid-option',
      path: 'zoom.axes',
    });
    expectError(
      () =>
        normalizeOptions({
          type: 'pie',
          data: [{ name: 'A', value: 10 }],
          style: { borderRadius: Infinity },
        }),
      { code: 'invalid-option', path: 'style.borderRadius' },
    );
    const coloredLine = normalizeOptions({
      type: 'line',
      data: [{ x: 'Jan', y: 10, g: 'A' }],
      encode: { x: 'x', y: 'y', color: 'g' },
    });
    expect(coloredLine.series[0]?.spec.encode).toEqual({ x: 'x', y: 'y', color: 'g' });
    expectError(() => normalizeOptions({ type: 'bar', data: [1, 2], stackMode: 'percent' }), {
      code: 'invalid-option',
      path: 'stackMode',
    });
    expectError(
      () =>
        normalizeOptions({
          type: 'bar',
          data: [1, 2],
          axes: { x: { type: 'category', min: 0 } },
        }),
      { code: 'invalid-option', path: 'axes.x.min' },
    );
    expectError(
      () =>
        normalizeOptions({
          type: 'bar',
          labels: ['Jan'],
          data: [{ x: 'Jan', y: 1 }],
          encode: { x: 'x', y: 'y' },
        }),
      { code: 'invalid-option', path: 'labels' },
    );
    expectError(
      () =>
        normalizeOptions({
          type: 'pie',
          labels: ['A'],
          data: [{ name: 'A', value: 1 }],
        }),
      { code: 'invalid-option', path: 'labels' },
    );
    const logLine = normalizeOptions({
      type: 'line',
      data: [1, 10, 100],
      axes: { y: { type: 'log', min: 1, max: 1000 } },
      annotations: [{ id: 'goal', type: 'line', axis: 'y', value: 10 }],
    });
    expect(logLine.axes['y']).toEqual({ type: 'log', min: 1, max: 1000 });
    const logDual = normalizeOptions({
      labels: ['A', 'B'],
      axes: { y2: { type: 'log', position: 'right' } },
      series: [
        { id: 'b', type: 'bar', data: [10, 20] },
        { id: 'l', type: 'line', axis: { y: 'y2' }, data: [1, 100] },
      ],
    });
    expect(logDual.axes['y2']?.type).toBe('log');
    expectError(
      () =>
        normalizeOptions({
          type: 'line',
          data: [1],
          axes: { y: { type: 'log', min: new Date('2026-01-01T00:00:00Z') } },
        }),
      { code: 'invalid-option', path: 'axes.y.min' },
    );
    expectError(
      () =>
        normalizeOptions({
          type: 'pie',
          data: [{ name: 'A', value: 1 }],
          annotations: [{ id: 'a1', type: 'line', axis: 'y', value: 1 }],
        }),
      { code: 'invalid-binding', path: 'annotations[0].axis' },
    );
    expectError(
      () =>
        normalizeOptions({
          type: 'line',
          data: [1, 2],
          axes: { y2: {} },
          annotations: [{ id: 'a1', type: 'line', axis: 'y2', value: 1 }],
        }),
      { code: 'invalid-binding', path: 'annotations[0].axis' },
    );
    expectError(() => normalizeOptions({ type: 'line', data: [1, 2], locale: 'bad_locale!!!' }), {
      code: 'invalid-option',
      path: 'locale',
    });
    expectError(
      () =>
        normalizeOptions({
          type: 'line',
          data: [1, 2],
          axes: { y: { format: { style: 'currency' } } },
        }),
      { code: 'invalid-option', path: 'axes.y.format' },
    );
    expectError(
      () => normalizeOptions({ type: 'line', data: [1, 2], decimation: 'lttb' as never }),
      { code: 'invalid-option', path: 'decimation' },
    );
    expectError(
      () =>
        normalizeOptions({
          series: [{ type: 'bar', data: [1, 2], decimation: 'off' as never }],
        }),
      {
        code: 'invalid-option',
        path: 'series[0].decimation',
      },
    );
    expect(
      normalizeOptions({ type: 'line', data: [1, 2], decimation: 'off' }).series[0].decimation,
    ).toBe('off');
  });
});

describe('scatter options', () => {
  it.each([-1, Infinity, NaN, '1', null, undefined])(
    'rejects invalid bubble size %s at the source row',
    (n) => {
      expectError(
        () =>
          normalizeOptions({
            data: [
              { x: 1, y: 2, n: 2 },
              { x: 3, y: 4, n },
            ],
            series: [{ type: 'scatter', encode: { x: 'x', y: 'y', size: 'n' } }],
          }),
        { code: 'invalid-option', path: 'data[1].n' },
      );
    },
  );

  it('normalizes pairs identically in both syntaxes, including an empty dataset', () => {
    for (const data of [
      [],
      [
        [2, -3],
        [2, 0],
        [-1, 4],
      ],
    ]) {
      const scatter = {
        id: 's',
        type: 'scatter',
        data,
        style: { radius: 5, shape: 'square', opacity: 0.8 },
      };
      const s = normalizeOptions(scatter).series[0];
      expect(normalizeOptions({ series: [scatter] }).series[0]).toEqual(s);
      expect(s.source).toEqual({ kind: 'points', points: data });
      expect(s.composition.marks).toEqual([{ type: 'point', encode: { x: '__x', y: '__y' } }]);
    }
  });

  it.each([
    [{ data: [3] }, 'data[0]'],
    [{ data: [[1, 2, 3]] }, 'data[0]'],
    [{ data: [['A', 2]] }, 'data[0][0]'],
    [{ data: [[0, null]] }, 'data[0][1]'],
    [{ data: [[0, Infinity]] }, 'data[0][1]'],
    [
      {
        data: [
          { a: 0, b: 1 },
          { a: NaN, b: 3 },
        ],
        encode: { x: 'a', y: 'b' },
      },
      'data[1].a',
    ],
    [{ style: { radius: 0 } }, 'style.radius'],
    [{ style: { shape: 'triangle' } }, 'style.shape'],
    [{ style: { opacity: 1.2 } }, 'style.opacity'],
    [{ style: { borderRadius: 2 } }, 'style.borderRadius'],
    [{ states: { hover: { radius: 8 } } }, 'states.hover.radius'],
    [{ smooth: true }, 'smooth'],
    [{ stack: 'a' }, 'stack'],
    [{ decimation: 'auto' }, 'decimation'],
    [{ innerRadius: '50%' }, 'innerRadius'],
  ] as const)('rejects %j at %s', (patch, path) => {
    expectError(
      () => normalizeOptions({ series: [{ type: 'scatter', data: [[1, 2]], ...patch }] }),
      { code: 'invalid-option', path: 'series[0].' + path },
    );
  });
});

describe('radar validation', () => {
  const valid = { type: 'radar', data: [10, 20, 30] };
  it.each([
    [{ labels: ['A', 'B'] }, 'labels'],
    [{ data: [1, 2] }, 'labels'],
    [{ data: [1, -2, 3] }, 'data[1]'],
    [{ data: [1, null, 3] }, 'data[1]'],
    [{ data: [1, Infinity, 3] }, 'data[1]'],
    [
      {
        data: [
          [1, 2],
          [2, 3],
          [3, 4],
        ],
      },
      'data[0]',
    ],
    [{ radar: { max: 20 } }, 'data[2]'],
    [{ radar: { max: 0 } }, 'radar.max'],
    [{ radar: { grid: 1 } }, 'radar.grid'],
    [{ radar: { shape: 'circle' } }, 'radar.shape'],
    [{ axes: { x: {} } }, 'axes'],
    [{ smooth: true }, 'smooth'],
    [{ encode: { x: 'a', y: 'b' } }, 'encode'],
    [{ tooltip: { trigger: 'axis' } }, 'tooltip.trigger'],
    [{ type: 'bar', radar: {} }, 'radar'],
  ] as const)('rejects %j at %s', (patch, path) => {
    expectError(() => normalizeOptions({ ...valid, labels: ['A', 'B', 'C'], ...patch }), {
      code: 'invalid-option',
      path,
    });
  });
  it('rejects mixed coordinates', () => {
    expectError(
      () =>
        normalizeOptions({
          labels: ['A', 'B', 'C'],
          series: [valid, { type: 'line', data: [1, 2, 3] }],
        }),
      { code: 'invalid-option', path: 'series[1].type' },
    );
  });
});

describe('heatmap validation', () => {
  it.each([
    [{ labels: [] }, 'labels'],
    [{ data: [1] }, 'labels'],
    [{ data: [1, Infinity] }, 'data[1]'],
    [
      {
        data: [
          [1, 2],
          [3, 4],
        ],
      },
      'data[0]',
    ],
    [{ palette: ['red'] }, 'palette'],
    [{ axes: {} }, 'axes'],
    [{ color: 'red' }, 'color'],
    [{ stack: 'a' }, 'stack'],
    [{ legend: { position: 'right' } }, 'legend.position'],
    [{ tooltip: { trigger: 'axis' } }, 'tooltip.trigger'],
  ] as const)('rejects %j at %s', (patch, path) => {
    expectError(
      () => normalizeOptions({ type: 'heatmap', labels: ['a', 'b'], data: [1, null], ...patch }),
      { code: 'invalid-option', path },
    );
  });
  it('rejects mixed coordinates', () => {
    expectError(
      () =>
        normalizeOptions({
          labels: ['a'],
          series: [
            { type: 'heatmap', data: [1] },
            { type: 'line', data: [2] },
          ],
        }),
      { code: 'invalid-option', path: 'series[1].type' },
    );
  });
});

describe('normalizeOptions dataLabels validation', () => {
  it('normalizes boolean and object dataLabels with defaults', () => {
    expect(
      normalizeOptions({ type: 'bar', data: [1], dataLabels: false }).series[0].dataLabels,
    ).toBeUndefined();
    expect(
      normalizeOptions({ type: 'bar', data: [1], dataLabels: true }).series[0].dataLabels,
    ).toEqual({
      position: 'auto',
      show: 'value',
    });
    expect(
      normalizeOptions({
        type: 'bar',
        data: [1],
        dataLabels: {
          position: 'outside',
          show: 'both',
          style: { fontSize: 13, fontWeight: 'bold' },
        },
      }).series[0].dataLabels,
    ).toEqual({
      position: 'outside',
      show: 'both',
      style: { fontSize: 13, fontWeight: 'bold' },
    });
  });

  it('rejects invalid dataLabels shapes, keys, values and unsupported series', () => {
    expectError(() => normalizeOptions({ type: 'bar', data: [1], dataLabels: 'top' }), {
      code: 'invalid-option',
      path: 'dataLabels',
    });
    expectError(
      () => normalizeOptions({ type: 'bar', data: [1], dataLabels: { position: 'left' } }),
      {
        code: 'invalid-option',
        path: 'dataLabels.position',
      },
    );
    expectError(() => normalizeOptions({ type: 'bar', data: [1], dataLabels: { show: 'name' } }), {
      code: 'invalid-option',
      path: 'dataLabels.show',
    });
    expectError(() => normalizeOptions({ type: 'bar', data: [1], dataLabels: { offset: 4 } }), {
      code: 'invalid-option',
      path: 'dataLabels.offset',
    });
    expectError(
      () => normalizeOptions({ type: 'bar', data: [1], dataLabels: { format: '0.0%' } }),
      {
        code: 'unsupported',
        path: 'dataLabels.format',
      },
    );
    expectError(
      () => normalizeOptions({ type: 'bar', data: [1], dataLabels: { style: { fontSize: 0 } } }),
      { code: 'invalid-option', path: 'dataLabels.style.fontSize' },
    );
    expectError(
      () => normalizeOptions({ type: 'bar', data: [1], dataLabels: { style: { fontWeight: '' } } }),
      { code: 'invalid-option', path: 'dataLabels.style.fontWeight' },
    );
    expectError(() => normalizeOptions({ type: 'gauge', data: [1], dataLabels: false }), {
      code: 'invalid-option',
      path: 'dataLabels',
    });
  });
});

describe.each(['pie', 'funnel', 'polarBar', 'radialBar', 'waffle'])('%s named values', (type) => {
  it('keeps chart-specific diagnostics and the original data path', () => {
    const options = { type, data: [{ name: 'A', value: 1 }] };
    const label = type === 'pie' ? 'Pie' : type;
    expectError(() => normalizeOptions({ ...options, axes: {} }), {
      code: 'invalid-option',
      path: 'axes',
      message: label + ' does not support axes',
    });
    expectError(() => normalizeOptions({ ...options, tooltip: { trigger: 'axis' } }), {
      code: 'invalid-option',
      path: 'tooltip.trigger',
      message: label + ' uses item tooltips',
    });
    expectError(() => normalizeOptions({ type, data: [{ name: 'A', value: -1 }] }), {
      code: 'invalid-option',
      path: 'data[0].value',
    });
  });
});
