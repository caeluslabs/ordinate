import { buildTooltipIndex } from '../chart/scene-indexes.js';
import { describe, expect, it, vi } from 'vitest';
import { resolveTooltip } from '../chart/tooltip.js';
import { compileScene } from '../compile/compile-scene.js';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { createApproximateMeasurer, type TextMeasurer } from '../text/measurer.js';
import {
  computeLayout,
  createValueFormatter,
  formatValue,
  hitTestLegend,
  layoutChart,
  pieLegendId,
  resolveAxisFormat,
  resolveAxisTicks,
} from './layout.js';

const measurer = createApproximateMeasurer();

it('preserves separators within a pie series ID or data key', () => {
  expect(pieLegendId('a:b', 'c')).not.toBe(pieLegendId('a', 'b:c'));
});

describe('scoped Intl formatter reuse (#53)', () => {
  it('constructs equivalent number and date formatters once per pass', () => {
    const numberSpy = vi.spyOn(Intl, 'NumberFormat');
    const dateSpy = vi.spyOn(Intl, 'DateTimeFormat');
    try {
      const format = createValueFormatter('en-US');
      for (let i = 0; i < 100; i++) {
        format(i, undefined);
        format(i / 100, { style: 'percent', maximumFractionDigits: 2 });
        format(i / 100, { maximumFractionDigits: 2, style: 'percent' });
        format(new Date(i * 86400000), { date: { timeZone: 'UTC', year: 'numeric' } });
      }
      expect(numberSpy).toHaveBeenCalledTimes(2);
      expect(dateSpy).toHaveBeenCalledTimes(1);
      const other = createValueFormatter('de-DE');
      expect(other(1234.5, undefined)).toBe('1.234,5');
      expect(numberSpy).toHaveBeenCalledTimes(3);
    } finally {
      numberSpy.mockRestore();
      dateSpy.mockRestore();
    }
  });

  it('matches uncached formatting and respects mutation, callbacks and errors', () => {
    for (const locale of ['en-US', 'de-DE', 'en-IN']) {
      const format = createValueFormatter(locale);
      for (const value of [-0, 0, -1e-12, 0.0000123, 0.002345, 1e21, -1250, NaN, Infinity]) {
        expect(format(value, undefined)).toBe(formatValue(value, undefined, locale));
        expect(format(value, { notation: 'compact' })).toBe(
          formatValue(value, { notation: 'compact' }, locale),
        );
        expect(format(value, { style: 'percent' })).toBe(
          formatValue(value, { style: 'percent' }, locale),
        );
      }
      const date = new Date('2026-01-01T01:00:00Z');
      for (const timeZone of ['UTC', 'America/New_York', 'Asia/Kolkata']) {
        const options = { date: { timeZone, day: 'numeric', month: 'short' } } as const;
        expect(format(date, options)).toBe(formatValue(date, options, locale));
      }
      const options = { maximumFractionDigits: 0 };
      expect(format(1.25, options)).toBe(formatValue(1.25, options, locale));
      options.maximumFractionDigits = 2;
      expect(format(1.25, options)).toBe(formatValue(1.25, options, locale));
      const callback = vi.fn(() => 'custom');
      expect(format(1, callback)).toBe('custom');
      expect(format(1, callback)).toBe('custom');
      expect(callback).toHaveBeenCalledTimes(2);
      expect(() => format(1, { maximumFractionDigits: -1 })).toThrow(RangeError);
      expect(() => format(date, { date: { timeZone: 'not-a-zone' } })).toThrow(RangeError);
      expect(() => format(new Date(NaN), undefined)).toThrow(RangeError);
    }
  });

  it('distinguishes non-enumerable options from defaults and observes mutations', () => {
    const format = createValueFormatter('en-US');
    const options = Object.defineProperty({}, 'style', {
      value: 'percent',
      writable: true,
      configurable: true,
    });
    expect(format(0.5, undefined)).toBe('0.5');
    expect(format(0.5, options)).toBe('50%');
    Object.defineProperty(options, 'style', { value: 'decimal' });
    expect(format(0.5, options)).toBe('0.5');
    expect(format(0.5, { style: 'percent' })).toBe('50%');
  });

  it('bounds each cache and bypasses accessor and inherited options', () => {
    const spy = vi.spyOn(Intl, 'NumberFormat');
    try {
      const format = createValueFormatter('en-CA');
      format(1, undefined);
      for (let i = 0; i < 33; i++) {
        const currency = `X${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}`;
        format(1, { style: 'currency', currency });
      }
      format(1, undefined);
      expect(spy).toHaveBeenCalledTimes(35);
      let digits = 0;
      const dynamic = {
        get maximumFractionDigits() {
          return digits;
        },
      };
      expect(format(1.25, dynamic)).toBe('1');
      digits = 2;
      expect(format(1.25, dynamic)).toBe('1.25');
      const inherited = Object.create({ style: 'percent' }) as Intl.NumberFormatOptions;
      expect(format(0.5, inherited)).toBe('50%');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('computeLayout', () => {
  it('allocates non-overlapping boxes for title, subtitle, axes, and plot area', () => {
    const layout = computeLayout(
      {
        width: 600,
        height: 400,
        padding: 16,
        title: { text: 'Revenue', align: 'center' },
        subtitle: { text: 'FY26', align: 'right' },
        axes: [
          { id: 'y', position: 'left', labels: ['0', '100', '200'], title: 'USD' },
          { id: 'x', position: 'bottom', labels: ['Jan', 'Feb', 'Mar'], title: 'Month' },
        ],
      },
      measurer,
    );

    expect(layout.title).toBeDefined();
    expect(layout.subtitle).toBeDefined();
    expect(layout.title!.x).toBeCloseTo(300);
    expect(layout.subtitle!.x).toBeCloseTo(584);
    expect(layout.subtitle!.box.y).toBeGreaterThan(layout.title!.box.y + layout.title!.box.height);

    const yAxis = layout.axes.get('y')!;
    const xAxis = layout.axes.get('x')!;
    expect(yAxis.box.y).toBe(layout.plot.y);
    expect(yAxis.box.height).toBe(layout.plot.height);
    expect(yAxis.titlePos?.rotated).toBe(true);
    expect(xAxis.box.x).toBe(layout.plot.x);
    expect(xAxis.box.width).toBe(layout.plot.width);
    expect(xAxis.titlePos?.rotated).toBe(false);

    // Boxes do not overlap the plot area
    expect(yAxis.box.x + yAxis.box.width).toBeLessThanOrEqual(layout.plot.x);
    expect(layout.plot.y + layout.plot.height).toBeLessThanOrEqual(xAxis.box.y);
    expect(layout.plot.width).toBeGreaterThan(0);
    expect(layout.plot.height).toBeGreaterThan(0);
  });

  it('adapts plot size to TextMeasurer output without mutating options', () => {
    const narrowMeasurer: TextMeasurer = { measure: () => ({ width: 20, height: 12 }) };
    const wideMeasurer: TextMeasurer = { measure: () => ({ width: 80, height: 12 }) };
    const input = {
      width: 400,
      height: 300,
      axes: [{ id: 'y', position: 'left' as const, labels: ['1,000,000'] }],
    };

    const narrow = computeLayout(input, narrowMeasurer);
    const wide = computeLayout(input, wideMeasurer);
    expect(wide.axes.get('y')!.box.width - narrow.axes.get('y')!.box.width).toBeCloseTo(60);
    expect(narrow.plot.width - wide.plot.width).toBeCloseTo(60);
  });

  it('fits long legend labels while retaining full names and distinct hit targets', () => {
    const prefix = 'Worldwide enterprise infrastructure and operations '.repeat(2);
    const items = [prefix + 'North', prefix + 'South'];
    for (const position of ['top', 'bottom', 'left', 'right'] as const) {
      const layout = computeLayout(
        { width: 400, height: 240, legend: { position, items, ids: ['north', 'south'] } },
        measurer,
      );
      expect(layout.plot.width).toBeGreaterThan(0);
      const legend = layout.legend!;
      expect(legend.position).toBe(position === 'top' ? 'top' : 'bottom');
      expect(legend.items.map((item) => item.label)).toEqual(items);
      for (const item of legend.items) {
        expect(item.displayLabel).toMatch(/…$/);
        expect(item.x + item.width).toBeLessThanOrEqual(384);
        expect(hitTestLegend(layout, item.x + item.width / 2, item.y + item.height / 2)).toBe(item);
      }
    }
  });

  it('wraps horizontal legends across rows and stacks vertical legends on sides', () => {
    const topWrapped = computeLayout(
      {
        width: 180,
        height: 240,
        padding: 10,
        legend: {
          position: 'top',
          items: ['North America', 'Europe', 'Asia Pacific'],
        },
      },
      measurer,
    );
    expect(topWrapped.legend).toBeDefined();
    expect(topWrapped.legend!.items).toHaveLength(3);
    // Wrapping means at least one item moved onto a lower y row
    const ys = new Set(topWrapped.legend!.items.map((item) => item.y));
    expect(ys.size).toBeGreaterThan(1);
    expect(topWrapped.plot.y).toBeGreaterThan(
      topWrapped.legend!.box.y + topWrapped.legend!.box.height,
    );

    const rightLegend = computeLayout(
      {
        width: 400,
        height: 240,
        legend: { position: 'right', items: ['Revenue', 'Margin'] },
      },
      measurer,
    );
    expect(rightLegend.legend!.items[1]!.y).toBeGreaterThan(rightLegend.legend!.items[0]!.y);
    expect(rightLegend.plot.x + rightLegend.plot.width).toBeLessThan(rightLegend.legend!.box.x);
  });

  it('clamps plot dimensions to >= 0 in tiny containers', () => {
    const tiny = computeLayout(
      {
        width: 20,
        height: 20,
        title: { text: 'Long Title', align: 'left' },
        axes: [
          { id: 'y', position: 'left', labels: ['100000'] },
          { id: 'x', position: 'bottom', labels: ['January'] },
        ],
      },
      measurer,
    );
    expect(tiny.plot.width).toBe(0);
    expect(tiny.plot.height).toBe(0);
  });
});

describe('layoutChart', () => {
  it('hides auto legend for single shorthand series and shows it for multi-series & pie', () => {
    const singleOpts = normalizeOptions({
      type: 'bar',
      labels: ['Jan', 'Feb', 'Mar'],
      data: [100, 200, 150],
    });
    const single = layoutChart(singleOpts, prepareData(singleOpts), {
      width: 500,
      height: 300,
      measurer,
    });
    expect(single.legend).toBeUndefined();
    expect(single.axes.get('x')?.position).toBe('bottom');
    expect(single.axes.get('y')?.position).toBe('left');

    const multiOpts = normalizeOptions({
      title: 'Sales',
      data: [
        { month: 'Jan', rev: 100000, margin: 0.4 },
        { month: 'Feb', rev: 200000, margin: 0.32 },
      ],
      axes: {
        y: { min: 0, format: { style: 'currency', currency: 'USD', maximumFractionDigits: 0 } },
        y2: { position: 'right', format: { style: 'percent' } },
      },
      series: [
        { id: 'rev', name: 'Revenue', type: 'bar', encode: { x: 'month', y: 'rev' } },
        {
          id: 'margin',
          name: 'Margin',
          type: 'line',
          encode: { x: 'month', y: 'margin' },
          axis: { y: 'y2' },
        },
      ],
    });
    const multi = layoutChart(multiOpts, prepareData(multiOpts), {
      width: 640,
      height: 360,
      measurer,
    });
    expect(multi.legend?.items.map((i) => i.label)).toEqual(['Revenue', 'Margin']);
    expect(multi.axes.get('y')?.position).toBe('left');
    expect(multi.axes.get('y2')?.position).toBe('right');
    expect(multi.plot.x).toBeGreaterThan(multi.axes.get('y')!.box.x);
    expect(multi.plot.x + multi.plot.width).toBeLessThanOrEqual(multi.axes.get('y2')!.box.x);

    const pieOpts = normalizeOptions({
      type: 'pie',
      data: [
        { name: 'Desktop', value: 60 },
        { name: 'Mobile', value: 40 },
      ],
    });
    const pie = layoutChart(pieOpts, prepareData(pieOpts), {
      width: 400,
      height: 300,
      measurer,
    });
    expect(pie.axes.size).toBe(0);
    expect(pie.legend?.items.map((i) => i.label)).toEqual(['Desktop', 'Mobile']);
  });

  it('applies explicit min/max overrides and category format callbacks when measuring axis ticks', () => {
    const rawOpts = normalizeOptions({
      type: 'bar',
      orientation: 'horizontal',
      labels: ['A', 'B'],
      data: [10, 95],
      axes: { x: { min: 0, max: 99 } },
    });
    const formattedOpts = normalizeOptions({
      type: 'bar',
      orientation: 'horizontal',
      labels: ['A', 'B'],
      data: [10, 95],
      axes: {
        x: { min: 0, max: 99 },
        y: { format: (v: unknown) => `Category Label ${String(v)}` },
      },
    });
    const rawLayout = layoutChart(rawOpts, prepareData(rawOpts), {
      width: 400,
      height: 240,
      measurer,
    });
    const fmtLayout = layoutChart(formattedOpts, prepareData(formattedOpts), {
      width: 400,
      height: 240,
      measurer,
    });
    expect(fmtLayout.axes.get('y')!.maxLabelWidth).toBeGreaterThan(
      rawLayout.axes.get('y')!.maxLabelWidth,
    );
    expect(fmtLayout.plot.x).toBeGreaterThan(rawLayout.plot.x);

    const boundedOpts = normalizeOptions({
      type: 'line',
      labels: ['Jan', 'Feb'],
      data: [10, 95],
      axes: { y: { min: 0, max: 99 } },
    });
    const niceOpts = normalizeOptions({
      type: 'line',
      labels: ['Jan', 'Feb'],
      data: [10, 95],
    });
    const bounded = layoutChart(boundedOpts, prepareData(boundedOpts), {
      width: 400,
      height: 240,
      measurer,
    });
    const nice = layoutChart(niceOpts, prepareData(niceOpts), {
      width: 400,
      height: 240,
      measurer,
    });
    // Bounded [0, 99] stops ticks at 80 (2 digits) whereas niceDomain widens to 100 (3 digits).
    expect(bounded.axes.get('y')!.maxLabelWidth).toBeLessThan(nice.axes.get('y')!.maxLabelWidth);
  });

  it('preserves distinct tick labels for tiny values (#25) and formats extreme large values readably (#26)', () => {
    // Issue #25 reproduction: bar chart with [1e-9, 2e-9, 3e-9]
    const tinyOpts = normalizeOptions({
      type: 'bar',
      labels: ['a', 'b', 'c'],
      data: [1e-9, 2e-9, 3e-9],
      locale: 'en-US',
    });
    const tinyData = prepareData(tinyOpts);
    const tinyTicks = resolveAxisTicks(tinyData.axes.get('y')!, tinyOpts.axes['y'], 5);
    const tinyFmt = resolveAxisFormat(tinyTicks, undefined, 'en-US');
    const tinyLabels = tinyTicks.ticks.map((t) => formatValue(t, tinyFmt, 'en-US'));
    expect(tinyLabels[0]).toBe('0');
    expect(new Set(tinyLabels).size).toBe(tinyLabels.length);
    expect(tinyLabels).toContain('1E-9');
    expect(tinyLabels).toContain('3E-9');

    // Negative tiny values + zero + de-DE locale
    const negTinyOpts = normalizeOptions({
      type: 'bar',
      labels: ['a', 'b'],
      data: [-1.5e-9, 1.5e-9],
      locale: 'de-DE',
    });
    const negTinyData = prepareData(negTinyOpts);
    const negTinyTicks = resolveAxisTicks(negTinyData.axes.get('y')!, undefined, 5);
    const negTinyFmt = resolveAxisFormat(negTinyTicks, undefined, 'de-DE');
    const negTinyLabels = negTinyTicks.ticks.map((t) => formatValue(t, negTinyFmt, 'de-DE'));
    expect(negTinyLabels).toContain('0');
    expect(negTinyLabels.some((l) => l.startsWith('-') && l.includes(','))).toBe(true);
    expect(new Set(negTinyLabels).size).toBe(negTinyLabels.length);

    // Fine decimal spacing on ordinary magnitude (no scientific E0 noise, all distinct)
    const fineOpts = normalizeOptions({
      type: 'line',
      labels: ['a', 'b', 'c'],
      data: [10.0001, 10.0002, 10.0003],
      locale: 'en-US',
    });
    const fineData = prepareData(fineOpts);
    const fineTicks = resolveAxisTicks(fineData.axes.get('y')!, undefined, 5);
    const fineFmt = resolveAxisFormat(fineTicks, undefined, 'en-US');
    const fineLabels = fineTicks.ticks.map((t) => formatValue(t, fineFmt, 'en-US'));
    expect(new Set(fineLabels).size).toBe(fineLabels.length);
    expect(fineLabels.every((l) => !l.includes('E'))).toBe(true);

    // Issue #26 reproduction: extreme large values (1e21, negative, and fine offset at 1e15)
    const hugeOpts = normalizeOptions({
      type: 'bar',
      labels: ['a', 'b'],
      data: [-1e21, 2e21],
      locale: 'en-US',
    });
    const hugeData = prepareData(hugeOpts);
    const hugeCompiled = compileScene(hugeOpts, hugeData, { width: 400, height: 240, measurer });
    const hugeTicks = resolveAxisTicks(hugeData.axes.get('y')!, undefined, 5);
    const hugeFmt = resolveAxisFormat(hugeTicks, undefined, 'en-US');
    const hugeLabels = hugeTicks.ticks.map((t) => formatValue(t, hugeFmt, 'en-US'));
    expect(hugeLabels).toContain('0');
    expect(hugeLabels).toContain('-1E21');
    expect(hugeLabels).toContain('2E21');
    expect(hugeLabels.every((l) => l.length <= 8)).toBe(true);
    // Layout reserves compact axis width rather than 29-char '1,000,000,000,000,000,000,000'
    expect(hugeCompiled.layout.axes.get('y')!.maxLabelWidth).toBeLessThan(70);

    // Offset huge range preserves tick distinctions
    const offsetHugeTicks = resolveAxisTicks(
      { id: 'y', type: 'linear', domain: [1e15, 1.0004e15] },
      { min: 1e15, max: 1.0004e15 },
      5,
    );
    const offsetHugeFmt = resolveAxisFormat(offsetHugeTicks, undefined, 'en-US');
    const offsetHugeLabels = offsetHugeTicks.ticks.map((t) =>
      formatValue(t, offsetHugeFmt, 'en-US'),
    );
    expect(new Set(offsetHugeLabels).size).toBe(offsetHugeLabels.length);

    // Ordinary labels and explicit formatting remain untouched
    expect(formatValue(0, undefined, 'en-US')).toBe('0');
    expect(formatValue(-0, undefined, 'en-US')).toBe('0');
    expect(formatValue(1250000, undefined, 'en-US')).toBe('1,250,000');
    expect(formatValue(1e21, { notation: 'compact' }, 'en-US')).toBe(
      new Intl.NumberFormat('en-US', { notation: 'compact' }).format(1e21),
    );
    expect(formatValue(1e-9, { maximumFractionDigits: 2 }, 'en-US')).toBe('0');

    // Shared tooltip formatting renders readable tiny & huge values
    const tinyCompiled = compileScene(tinyOpts, tinyData, { width: 400, height: 240, measurer });
    const tipIdx = buildTooltipIndex(
      tinyCompiled.scene,
      tinyOpts,
      tinyData,
      tinyCompiled.layout,
      tinyCompiled.theme,
    );
    const tip = resolveTooltip(tipIdx, 0, 0, {
      ref: { seriesId: tinyOpts.series[0]!.id, dataIndex: 0 },
      x: 50,
      y: 50,
    });
    expect(tip?.rows?.[0]?.value).toBe('1E-9');
    const hugeTipIdx = buildTooltipIndex(
      hugeCompiled.scene,
      hugeOpts,
      hugeData,
      hugeCompiled.layout,
      hugeCompiled.theme,
    );
    const hugeTip = resolveTooltip(hugeTipIdx, 0, 0, {
      ref: { seriesId: hugeOpts.series[0]!.id, dataIndex: 0 },
      x: 50,
      y: 50,
    });
    expect(hugeTip?.rows?.[0]?.value).toBe('-1E21');
  });

  it('resolves logarithmic domains, ticks, and magnitude-appropriate labels without linear drift', () => {
    const wideOpts = normalizeOptions({
      type: 'line',
      locale: 'en-US',
      labels: ['A', 'B', 'C', 'D'],
      data: [1e-6, 0.01, 100, 1e10],
      axes: { y: { type: 'log' } },
    });
    const wideData = prepareData(wideOpts);
    const wideTicks = resolveAxisTicks(wideData.axes.get('y')!, wideOpts.axes['y'], 5);
    expect(wideTicks).toEqual({
      kind: 'log',
      domain: [1e-6, 1e10],
      ticks: [1e-5, 1, 1e5, 1e10],
    });
    const wideFmt = resolveAxisFormat(wideTicks, undefined, 'en-US');
    expect(wideFmt).toBeUndefined();
    const wideLabels = wideTicks.ticks.map((t) => formatValue(t, wideFmt, 'en-US'));
    expect(wideLabels).toEqual(['1E-5', '1', '100,000', '1E10']);

    const subDecadeOpts = normalizeOptions({
      type: 'line',
      locale: 'en-US',
      labels: ['A', 'B'],
      data: [0.2, 0.8],
      axes: { y: { type: 'log' } },
    });
    const subTicks = resolveAxisTicks(prepareData(subDecadeOpts).axes.get('y')!, undefined, 5);
    expect(subTicks).toEqual({
      kind: 'log',
      domain: [0.1, 1],
      ticks: [0.1, 0.2, 0.5, 1],
    });

    const narrowTicks = resolveAxisTicks(
      { id: 'y', type: 'log', domain: [10.0001, 10.0003] },
      { type: 'log', min: 10.0001, max: 10.0003 },
      5,
    );
    const narrowFmt = resolveAxisFormat(narrowTicks, undefined, 'en-US');
    const narrowLabels = narrowTicks.ticks.map((t) => formatValue(t, narrowFmt, 'en-US'));
    expect(new Set(narrowLabels).size).toBe(narrowLabels.length);

    for (const hi of [1.000000000001, 1 + Number.EPSILON]) {
      const ticks = resolveAxisTicks(
        { id: 'y', type: 'log', domain: [1, hi] },
        { type: 'log', min: 1, max: hi },
        5,
      );
      const fmt = resolveAxisFormat(ticks, undefined, 'en-US');
      const labels = ticks.ticks.map((t) => formatValue(t, fmt, 'en-US'));
      expect(labels.length).toBeGreaterThanOrEqual(2);
      expect(new Set(labels).size).toBe(labels.length);
    }

    const layout = layoutChart(wideOpts, wideData, { width: 420, height: 240, measurer });
    expect(layout.resolvedAxes?.get('y')?.labels).toEqual(wideLabels);
  });

  it('adapts titles, side legends, vertical axis labels, and numeric ticks on narrow screens', () => {
    // 1. Long title & subtitle ellipsize cleanly inside narrow width.
    const titledOpts = normalizeOptions({
      type: 'bar',
      title: 'Quarterly Regional Enterprise Revenue Performance (FY2026)',
      subtitle: 'Comparison across North America, EMEA, and Asia-Pacific business units',
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      data: [100, 140, 120, 180],
    });
    const titled = layoutChart(titledOpts, prepareData(titledOpts), {
      width: 280,
      height: 220,
      measurer,
    });
    expect(titled.title!.text.endsWith('…')).toBe(true);
    expect(titled.subtitle!.text.endsWith('…')).toBe(true);
    expect(
      measurer.measure(titled.title!.text, { family: 'Inter', size: 16, weight: 600 }).width,
    ).toBeLessThanOrEqual(248);

    // 2. Side legend reflows to bottom at narrow width (280px), stays right at 400px.
    const sideOpts = normalizeOptions({
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      legend: { position: 'right' },
      series: [
        { type: 'bar', id: 'a', name: 'Enterprise Cloud', data: [100, 140, 120, 180] },
        { type: 'bar', id: 'b', name: 'Self-Serve Growth', data: [80, 95, 110, 130] },
      ],
    });
    const narrowSide = layoutChart(sideOpts, prepareData(sideOpts), {
      width: 280,
      height: 220,
      measurer,
    });
    expect(narrowSide.legend!.position).toBe('bottom');
    expect(narrowSide.plot.width).toBeGreaterThan(180);

    const wideSide = layoutChart(sideOpts, prepareData(sideOpts), {
      width: 400,
      height: 220,
      measurer,
    });
    expect(wideSide.legend!.position).toBe('right');

    // 3. Long horizontal bar Y-axis labels cap at <= 38% width and ellipsize in compiled scene.
    const hOpts = normalizeOptions({
      type: 'bar',
      orientation: 'horizontal',
      labels: [
        'Enterprise Cloud Infrastructure',
        'Customer Acquisition & Retention',
        'Developer Platform Services',
      ],
      data: [420, 315, 245],
    });
    const hData = prepareData(hOpts);
    const hLayout = layoutChart(hOpts, hData, { width: 280, height: 220, measurer });
    expect(hLayout.axes.get('y')!.maxLabelWidth).toBeLessThanOrEqual(Math.floor(280 * 0.38));
    expect(hLayout.plot.width).toBeGreaterThan(120);
    const hScene = compileScene(hOpts, hData, { width: 280, height: 220, measurer });
    const hTexts: string[] = [];
    const walk = (n: { kind: string; text?: string; children?: readonly unknown[] }) => {
      if (n.kind === 'text' && n.text) hTexts.push(n.text);
      if (n.kind === 'group' && n.children) n.children.forEach((c) => walk(c as never));
    };
    walk(hScene.scene.root as never);
    expect(hTexts.some((t) => t.endsWith('…'))).toBe(true);

    // 4. Non-zoomed linear X-axis ticks at 260px avoid overlaps and right-edge overflow.
    const xOpts = normalizeOptions({
      type: 'scatter',
      data: [
        [100000, 10],
        [250000, 20],
        [500000, 35],
        [750000, 45],
        [1000000, 60],
      ],
    });
    const xScene = compileScene(xOpts, prepareData(xOpts), { width: 260, height: 200, measurer });
    const xTicks: { x0: number; x1: number }[] = [];
    const walkX = (n: {
      kind: string;
      x?: number;
      y?: number;
      text?: string;
      anchor?: string;
      children?: readonly unknown[];
    }) => {
      if (n.kind === 'text' && n.text && n.y! > 165) {
        const w = measurer.measure(n.text, { family: 'Inter', size: 11 }).width;
        const a = n.anchor ?? 'start';
        const x0 = a === 'middle' ? n.x! - w / 2 : a === 'end' ? n.x! - w : n.x!;
        xTicks.push({ x0, x1: x0 + w });
      }
      if (n.kind === 'group' && n.children) n.children.forEach((c) => walkX(c as never));
    };
    walkX(xScene.scene.root as never);
    xTicks.sort((a, b) => a.x0 - b.x0);
    for (const t of xTicks) expect(t.x1).toBeLessThanOrEqual(260);
    for (let i = 1; i < xTicks.length; i++) {
      expect(xTicks[i]!.x0).toBeGreaterThanOrEqual(xTicks[i - 1]!.x1);
    }
  });
});
