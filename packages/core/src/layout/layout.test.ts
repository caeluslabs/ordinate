import { describe, expect, it } from 'vitest';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { createApproximateMeasurer, type TextMeasurer } from '../text/measurer.js';
import { computeLayout, layoutChart } from './layout.js';

const measurer = createApproximateMeasurer();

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
});
