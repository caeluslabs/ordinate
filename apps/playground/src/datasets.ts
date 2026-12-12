import type { Chart, NumericData, PieData, PointData } from '@caelushq/ordinate';
import type { ExampleRow } from './examples.js';

type Preview = Chart<ExampleRow, string>;

export interface Datasets {
  randomize(chart: Preview): void;
  add(chart: Preview): void;
}

export function randomInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

// Each positional example owns its sample grid, missing values and value range.
export function positional(
  generate: () => NumericData | PointData,
  seriesName: (index: number) => string = (index) => `Series ${index}`,
): Datasets {
  return {
    randomize(chart) {
      const { series } = chart.getOption();
      if (series) {
        chart.update({ series: series.map(({ id }) => ({ id: id!, data: generate() })) });
      } else {
        chart.update({ data: generate() });
      }
    },
    add(chart) {
      const current = chart.getOption();
      if (current.type === 'line' && !current.encode) {
        // Shorthand accepts one series. Promote the live options once, keeping
        // chart settings separate from the curve, style and data of the line.
        const { labels, axes, aria, interaction, locale, animation, ...line } = current;
        chart.replace({
          ...(labels && { labels }),
          ...(axes && { axes }),
          ...(aria !== undefined && { aria }),
          ...(interaction && { interaction }),
          ...(locale && { locale }),
          ...(animation !== undefined && { animation }),
          series: [
            { ...line, name: line.name ?? seriesName(1) },
            { ...line, id: 'dataset-2', name: seriesName(2), data: generate() },
          ],
        });
        return;
      }
      const series = current.series;
      const template = series?.[0];
      if (!template || template.type === 'pie' || template.encode) {
        throw new Error('Expected positional bars or lines');
      }
      const next = series.length + 1;
      const name = seriesName(next);
      chart.update({ series: [{ ...template, id: `dataset-${next}`, name, data: generate() }] });
    },
  };
}

export const devices: Datasets = {
  randomize(chart) {
    const data = chart.getOption().data as PieData;
    chart.update({ data: data.map(({ name }) => ({ name, value: randomInt(8, 65) })) });
  },
  add(chart) {
    const data = chart.getOption().data as PieData;
    chart.update({
      data: [...data, { name: `Device ${data.length + 1}`, value: randomInt(8, 40) }],
    });
  },
};

const margin = () => randomInt(25, 55) / 100;

export const performanceData: Datasets = {
  randomize(chart) {
    const { data, series } = chart.getOption();
    if (!series || !data) throw new Error('Expected shared sales data');
    chart.update({
      data: data.map(({ month }) => {
        const row: ExampleRow = { month };
        for (const { id } of series) row[id!] = id === 'revenue' ? randomInt(70, 290) : margin();
        return row;
      }),
    });
  },
  add(chart) {
    const { data, series } = chart.getOption();
    if (!series || !data) throw new Error('Expected shared sales data');
    const id = 'margin' + series.length;
    chart.update({
      data: data.map((row) => ({ ...row, [id]: margin() })),
      series: [
        {
          type: 'line',
          id,
          name: 'Margin ' + series.length,
          encode: { x: 'month', y: id },
          axis: { y: 'y2' },
          style: { strokeWidth: 2.5 },
          smooth: true,
        },
      ],
    });
  },
};
