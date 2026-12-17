import { expect, it } from 'vitest';
import { normalizeOptions } from '../normalize/normalize.js';
import { prepareData } from '../data/engine.js';
import { layoutChart, resolveAxisTicks } from '../layout/layout.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { changeView } from './viewport.js';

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
