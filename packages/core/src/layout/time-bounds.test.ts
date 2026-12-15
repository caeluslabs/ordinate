import { buildTooltipIndex } from '../chart/scene-indexes.js';
import { describe, expect, it } from 'vitest';
import { resolveTooltip } from '../chart/tooltip.js';
import { compileScene } from '../compile/compile-scene.js';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { createTimeScale, niceTimeDomain, timeTicks } from '../scales/time.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { formatValue, layoutChart, resolveAxisTicks } from './layout.js';

const start = Date.UTC(2026, 0, 1, 2, 17);
const end = Date.UTC(2026, 0, 3, 16, 49);
const config = { width: 480, height: 300, measurer: createApproximateMeasurer() };
const dateFormat = { date: { month: 'short', day: 'numeric', timeZone: 'Asia/Kolkata' } } as const;

function options(min?: number | Date, max?: number | Date) {
  return normalizeOptions({
    type: 'line',
    id: 's',
    locale: 'en-US',
    data: [
      [new Date(start), 10],
      [new Date((start + end) / 2), 20],
      [new Date(end), 30],
    ],
    axes: {
      x: {
        type: 'time',
        format: dateFormat,
        ...(min !== undefined && { min }),
        ...(max !== undefined && { max }),
      },
    },
    tooltip: { trigger: 'axis' },
  });
}

describe('explicit time-axis bounds (#47)', () => {
  it.each([
    { min: start, max: end },
    { min: start, max: undefined },
    { min: undefined, max: end },
    { min: undefined, max: undefined },
  ])('matches Date bounds and nices only unspecified sides ($min, $max)', ({ min, max }) => {
    const numeric = options(min, max);
    const dates = options(
      min === undefined ? undefined : new Date(min),
      max === undefined ? undefined : new Date(max),
    );
    const numData = prepareData(numeric);
    const dateData = prepareData(dates);
    const axis = numData.axes.get('x')!;
    const actual = resolveAxisTicks(axis, numeric.axes['x'], 5);
    const expected = resolveAxisTicks(dateData.axes.get('x')!, dates.axes['x'], 5);
    expect(actual).toEqual(expected);
    if (actual.kind !== 'time') throw new Error('Expected a time axis');
    const nice = niceTimeDomain(new Date(start), new Date(end), 5);
    expect(actual.domain).toEqual([
      min === undefined ? nice[0] : new Date(min),
      max === undefined ? nice[1] : new Date(max),
    ]);
    expect(actual.ticks).toEqual(timeTicks(actual.domain[0], actual.domain[1], 5));
    expect(actual.ticks.length).toBeGreaterThan(1);
    expect(actual.ticks.every((t) => t >= actual.domain[0] && t <= actual.domain[1])).toBe(true);
    expect(layoutChart(numeric, numData, config)).toEqual(layoutChart(dates, dateData, config));
    const compiled = compileScene(numeric, numData, config);
    const dateCompiled = compileScene(dates, dateData, config);
    expect(compiled.scene).toEqual(dateCompiled.scene);
    expect(compiled.anchors).toEqual(dateCompiled.anchors);

    const { plot } = compiled.layout;
    const scale = createTimeScale(actual.domain, [plot.x, plot.x + plot.width]);
    const anchor = compiled.anchors[1]!;
    expect(anchor.x).toBeCloseTo(scale((start + end) / 2), 1);
    expect(scale.invert(scale((start + end) / 2)).getTime()).toBeCloseTo((start + end) / 2, 0);
    if (min !== undefined) expect(compiled.anchors[0]!.x).toBeCloseTo(plot.x, 1);
    if (max !== undefined) expect(compiled.anchors[2]!.x).toBeCloseTo(plot.x + plot.width, 1);

    const index = buildTooltipIndex(
      compiled.scene,
      numeric,
      numData,
      compiled.layout,
      compiled.theme,
      compiled.anchors,
    );
    const tip = resolveTooltip(index, anchor.x, anchor.y, null);
    expect(tip?.title).toBe(formatValue(new Date((start + end) / 2), dateFormat, 'en-US'));
    expect(tip?.rows?.[0]?.value).toBe('20');
    expect(tip?.guide?.x).toBeCloseTo(anchor.x);
  });

  it.each([
    { min: -54321, max: 0 },
    { min: 0, max: 54321 },
    { min: -54321, max: -1234 },
  ])('preserves zero and negative epochs ($min, $max)', ({ min, max }) => {
    const opts = normalizeOptions({
      type: 'line',
      data: [
        [new Date(min), 10],
        [new Date(max), 20],
      ],
      axes: { x: { min, max } },
    });
    const data = prepareData(opts);
    const resolved = resolveAxisTicks(data.axes.get('x')!, opts.axes['x'], 5);
    expect(resolved).toMatchObject({ kind: 'time', domain: [new Date(min), new Date(max)] });
    const { layout, anchors } = compileScene(opts, data, config);
    expect(anchors[0]!.x).toBeCloseTo(layout.plot.x, 1);
    expect(anchors[1]!.x).toBeCloseTo(layout.plot.x + layout.plot.width, 1);
  });

  it('preserves equal explicit bounds', () => {
    const opts = options(start, start);
    const data = prepareData(opts);
    expect(resolveAxisTicks(data.axes.get('x')!, opts.axes['x'], 5)).toEqual({
      kind: 'time',
      domain: [new Date(start), new Date(start)],
      ticks: [new Date(start)],
    });
  });

  it('preserves existing range and representation diagnostics', () => {
    expect(() => options(end, start)).toThrow(/Axis min must be <= max/);
    expect(() => options(start, new Date(end))).toThrow(/must use the same type/);
    expect(() => options(NaN)).toThrow(/Expected a finite number or valid Date/);
    const invalidDate = new Date(NaN);
    expect(() => options(undefined, invalidDate)).toThrow(/Expected a finite number or valid Date/);
    expect(() => prepareData(options(end + 1))).toThrow(/min exceeds max/);
    expect(() => prepareData(options(undefined, start - 1))).toThrow(/min exceeds max/);
  });
});
