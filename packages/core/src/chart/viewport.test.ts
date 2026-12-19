import { expect, it } from 'vitest';
import { normalizeOptions } from '../normalize/normalize.js';
import { prepareData } from '../data/engine.js';
import { layoutChart, resolveAxisTicks } from '../layout/layout.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { applyZoomRanges, changeView, viewRanges } from './viewport.js';

it('keeps the pointer anchored and constrains both directions to the initial bounds', () => {
  const options = normalizeOptions({
    type: 'scatter',
    data: [
      [0, 0],
      [100, 100],
    ],
    zoom: { axes: ['x', 'y'] },
    axes: { x: { min: 0, max: 100 }, y: { min: 0, max: 100 } },
  });
  const data = prepareData(options);
  const layout = layoutChart(options, data, {
    width: 500,
    height: 300,
    measurer: createApproximateMeasurer(),
  });
  const { plot } = layout;
  const zoomed = changeView(resolveAxisTicks, options, data, layout, options.axes, {
    factor: 0.5,
    x: plot.x + plot.width * 0.25,
    y: plot.y + plot.height * 0.25,
  });
  expect(zoomed).toMatchObject({
    x: { min: expect.closeTo(12.5, 10), max: expect.closeTo(62.5, 10) },
    y: { min: expect.closeTo(37.5, 10), max: expect.closeTo(87.5, 10) },
  });
  const moved = changeView(resolveAxisTicks, options, data, layout, zoomed, {
    factor: 1,
    dx: 900,
    dy: 900,
  });
  expect(moved).toMatchObject({ x: { min: 0, max: 50 }, y: { min: 50, max: 100 } });
  expect(changeView(resolveAxisTicks, options, data, layout, moved, { factor: 10 })).toEqual(
    options.axes,
  );
});
it('keeps both pinch fingers anchored during combined zoom + pan', () => {
  const options = normalizeOptions({
    type: 'scatter',
    data: [
      [0, 0],
      [100, 100],
    ],
    zoom: { axes: ['x', 'y'] },
    axes: { x: { min: 0, max: 100 }, y: { min: 0, max: 100 } },
  });
  const data = prepareData(options);
  const layout = layoutChart(options, data, {
    width: 500,
    height: 300,
    measurer: createApproximateMeasurer(),
  });
  const { plot } = layout;
  // Two fingers at 20% and 60% of plot width (midpoint 40%) expand to 20% and 100% (midpoint 60%, factor 0.5).
  const oldMidX = plot.x + plot.width * 0.4;
  const shiftX = plot.width * 0.2;
  const next = changeView(resolveAxisTicks, options, data, layout, options.axes, {
    factor: 0.5,
    x: oldMidX,
    y: plot.y + plot.height * 0.5,
    dx: shiftX,
    dy: 0,
  });
  // Data value under old midpoint (40) must now lie at new midpoint (60%):
  // left = 40 - 0.6 * 50 = 10, right = 60.
  expect(next['x']?.min).toBeCloseTo(10, 10);
  expect(next['x']?.max).toBeCloseTo(60, 10);
});

it('rejects categorical and unbound viewports', () => {
  for (const type of ['line', 'pie'])
    expect(() => prepareData(normalizeOptions({ type, data: [1, 2], zoom: true }))).toThrow(
      /bound time, linear, or log/,
    );
});

it('zooms and pans logarithmically in log10 space with exact bounds clamping and reset', () => {
  const options = normalizeOptions({
    type: 'scatter',
    data: [
      [1, 10],
      [10000, 1000],
    ],
    zoom: { axes: ['x', 'y'] },
    axes: {
      x: { type: 'log', min: 1, max: 10000 },
      y: { type: 'log', min: 10, max: 1000 },
    },
  });
  const data = prepareData(options);
  const layout = layoutChart(options, data, {
    width: 500,
    height: 300,
    measurer: createApproximateMeasurer(),
  });
  const { plot } = layout;
  const zoomed = changeView(resolveAxisTicks, options, data, layout, options.axes, {
    factor: 0.5,
    x: plot.x + plot.width * 0.5,
    y: plot.y + plot.height * 0.5,
  });
  // Centered zoom by 0.5 in log10([1, 1e4])=[0, 4] -> [1, 3] = [10, 1000]
  expect(zoomed).toMatchObject({
    x: { type: 'log', min: expect.closeTo(10, 8), max: expect.closeTo(1000, 8) },
    y: {
      type: 'log',
      min: expect.closeTo(Math.sqrt(1000), 8),
      max: expect.closeTo(Math.sqrt(100000), 8),
    },
  });
  const pannedLeft = changeView(resolveAxisTicks, options, data, layout, zoomed, {
    factor: 1,
    dx: 900,
    dy: -900,
  });
  expect(pannedLeft).toMatchObject({
    x: { min: 1, max: expect.closeTo(100, 8) },
    y: { min: 10, max: expect.closeTo(100, 8) },
  });
  expect(changeView(resolveAxisTicks, options, data, layout, pannedLeft, { factor: 10 })).toEqual(
    options.axes,
  );
});

it('supports deep zoom up to 1e6x and validates programmatic applyZoomRanges and viewRanges', () => {
  const options = normalizeOptions({
    type: 'line',
    data: [
      [0, 0],
      [1_000_000, 100],
    ],
    zoom: { axes: ['x'] },
    axes: { x: { min: 0, max: 1_000_000 }, y: { min: 0, max: 100 } },
  });
  const data = prepareData(options);
  const layout = layoutChart(options, data, {
    width: 500,
    height: 300,
    measurer: createApproximateMeasurer(),
  });
  // Zoom beyond old 1/1000 cap down to 1/1,000,000 span (span = 1)
  const deep = changeView(resolveAxisTicks, options, data, layout, options.axes, {
    factor: 1e-7,
  });
  const xMin = Number(deep['x']!.min);
  const xMax = Number(deep['x']!.max);
  expect(xMax - xMin).toBeCloseTo(1, 5);
  expect(viewRanges(resolveAxisTicks, options, data, deep)).toEqual({
    ranges: { x: [xMin, xMax] },
    reset: false,
  });

  // Programmatic applyZoomRanges clamps and detects full-domain reset
  const applied = applyZoomRanges(resolveAxisTicks, options, data, options.axes, {
    x: [-500, 2000],
  });
  expect(applied['x']).toMatchObject({ min: 0, max: 2000 });
  const reset = applyZoomRanges(resolveAxisTicks, options, data, applied, {
    x: [-10, 2_000_000],
  });
  expect(reset).toBe(options.axes);
  expect(viewRanges(resolveAxisTicks, options, data, reset)).toEqual({
    ranges: { x: [0, 1_000_000] },
    reset: true,
  });

  // Invalid bindings & bounds throw
  expect(() =>
    applyZoomRanges(resolveAxisTicks, options, data, options.axes, { y: [10, 20] }),
  ).toThrow(/not enabled for zoom/);
  expect(() =>
    applyZoomRanges(resolveAxisTicks, options, data, options.axes, { x: [50, 50] }),
  ).toThrow(/min < max/);
});

it('supports Date bounds in applyZoomRanges on time axes', () => {
  const t0 = new Date('2026-01-01T00:00:00Z');
  const t1 = new Date('2026-01-02T00:00:00Z');
  const options = normalizeOptions({
    type: 'line',
    data: [
      [t0, 1],
      [t1, 2],
    ],
    zoom: true,
  });
  const data = prepareData(options);
  const start = new Date('2026-01-01T06:00:00Z');
  const end = new Date('2026-01-01T18:00:00Z');
  const next = applyZoomRanges(resolveAxisTicks, options, data, options.axes, { x: [start, end] });
  expect(viewRanges(resolveAxisTicks, options, data, next)).toEqual({
    ranges: { x: [start.getTime(), end.getTime()] },
    reset: false,
  });

  // Sub-day, sub-5m, and sub-5s ranges trigger finer UTC tick formats
  const dateFmt = (axes: typeof next) => {
    const f = axes['x']?.format;
    return typeof f === 'object' && f !== null && 'date' in f ? f.date : undefined;
  };
  const subDay = applyZoomRanges(resolveAxisTicks, options, data, options.axes, {
    x: [t0.getTime(), t0.getTime() + 3600_000],
  });
  expect(dateFmt(subDay)).toMatchObject({ timeZone: 'UTC', hour: '2-digit' });
  const sub5m = applyZoomRanges(resolveAxisTicks, options, data, options.axes, {
    x: [t0.getTime(), t0.getTime() + 60_000],
  });
  expect(dateFmt(sub5m)).toMatchObject({ second: '2-digit' });
  const sub5s = applyZoomRanges(resolveAxisTicks, options, data, options.axes, {
    x: [t0.getTime(), t0.getTime() + 1000],
  });
  expect(dateFmt(sub5s)).toMatchObject({ fractionalSecondDigits: 3 });

  // 1ms time floor clamps tightly without collapsing min === max
  const floor = applyZoomRanges(resolveAxisTicks, options, data, options.axes, {
    x: [t0.getTime() + 100, t0.getTime() + 100.1],
  });
  const [f0, f1] = viewRanges(resolveAxisTicks, options, data, floor).ranges['x']!;
  expect(f1 - f0).toBeGreaterThanOrEqual(1);
});

it('validates log bounds, preserves unmentioned axes, and ignores empty ranges', () => {
  const options = normalizeOptions({
    type: 'scatter',
    data: [
      [1, 10],
      [1000, 1000],
    ],
    zoom: { axes: ['x', 'y'] },
    axes: {
      x: { type: 'log', min: 1, max: 1000 },
      y: { type: 'log', min: 10, max: 1000 },
    },
  });
  const data = prepareData(options);
  expect(applyZoomRanges(resolveAxisTicks, options, data, options.axes, {})).toBe(options.axes);

  const onlyX = applyZoomRanges(resolveAxisTicks, options, data, options.axes, { x: [10, 100] });
  const both = applyZoomRanges(resolveAxisTicks, options, data, onlyX, { y: [20, 200] });
  expect(viewRanges(resolveAxisTicks, options, data, both)).toMatchObject({
    ranges: {
      x: [expect.closeTo(10, 10), expect.closeTo(100, 10)],
      y: [expect.closeTo(20, 10), expect.closeTo(200, 10)],
    },
    reset: false,
  });

  for (const bad of [
    [0, 10],
    [-5, 10],
    [Number.NaN, 10],
    [10, Infinity],
    [100, 10],
  ] as const) {
    expect(() =>
      applyZoomRanges(resolveAxisTicks, options, data, options.axes, { x: bad }),
    ).toThrow();
  }
});

it('guards against missing axis layout entries in changeView', () => {
  const options = normalizeOptions({
    type: 'line',
    data: [
      [0, 0],
      [10, 10],
    ],
    zoom: true,
    axes: { x: { min: 0, max: 10 }, y: { min: 0, max: 10 } },
  });
  const data = prepareData(options);
  const emptyLayout = {
    plot: { x: 0, y: 0, width: 100, height: 100 },
    axes: new Map(),
  } as unknown as Parameters<typeof changeView>[3];
  expect(
    changeView(resolveAxisTicks, options, data, emptyLayout, options.axes, { factor: 0.5 }),
  ).toBe(options.axes);
});
