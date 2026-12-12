import { devices, performanceData, positional, randomInt, type Datasets } from './datasets.js';
import type { ChartOptions, FullOptions, PointData } from '@caelushq/ordinate';

const sales = [
  { month: 'Jan', revenue: 100, margin: 0.4 },
  { month: 'Feb', revenue: 200, margin: 0.32 },
  { month: 'Mar', revenue: 150, margin: 0.37 },
  { month: 'Apr', revenue: 240, margin: 0.44 },
  { month: 'May', revenue: 187, margin: 0.35 },
  { month: 'Jun', revenue: 260, margin: 0.48 },
];

export type ExampleRow = Record<string, unknown>;

function gappedLine(base = 30, peak = 90, phase = 0): PointData {
  return Array.from({ length: 1000 }, (_, i): [number, number | null] => [
    i,
    i === 1 || i === 498 || i === 500 || i === 998
      ? null
      : i === 0 || i === 499 || i === 999
        ? peak
        : base + Math.sin(i / 10 + phase) * 10,
  ]);
}

const min = Date.UTC(2026, 0, 1, 2, 17);
const max = Date.UTC(2026, 0, 3, 16, 49);
function timeData(first: number, middle: number, last: number): PointData {
  return [
    [new Date(min), first],
    [new Date((min + max) / 2), middle],
    [new Date(max), last],
  ];
}

export interface Example {
  readonly datasets: Datasets;
  readonly slug: string;
  readonly title: string;
  readonly category: 'Line' | 'Bar' | 'Pie' | 'Area' | 'Mixed';
  readonly description: string;
  readonly options: () => ChartOptions<ExampleRow>;
}

export const examples: readonly Example[] = [
  {
    slug: 'line-area',
    datasets: positional(() => Array.from({ length: 12 }, () => randomInt(60, 370))),
    title: 'Smooth area',
    category: 'Area',
    description: 'Monthly active users. Change the line interpolation or try a new set of values.',
    options: () => ({
      type: 'line',
      id: 'mau',
      name: 'Active users',
      labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      data: [95, 148, 126, 230, 204, 265, 305, 244, 219, 292, 273, 366],
      smooth: true,
      area: { style: { opacity: 0.14 } },
      style: { strokeWidth: 2.5 },
      axes: { y: { min: 0 } },
    }),
  },
  {
    slug: 'grouped-bars',
    datasets: positional(
      () => Array.from({ length: 4 }, () => randomInt(60, 190)),
      (index) => String(2024 + index),
    ),
    title: 'Grouped bars',
    category: 'Bar',
    description: 'Quarterly comparison. Select multiple bars or use the legend to isolate a year.',
    options: () => ({
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      interaction: { hover: true, selection: 'multiple' },
      aria: { keyboard: true, dataTable: true },
      series: [
        {
          id: 'y2025',
          name: '2025',
          type: 'bar',
          data: [85, 110, 96, 140],
          style: { borderRadius: 4 },
          states: {
            hover: { borderRadius: 12, opacity: 1, stroke: '$text', strokeWidth: 1.5 },
            dimmed: { opacity: 0.35 },
          },
        },
        {
          id: 'y2026',
          name: '2026',
          type: 'bar',
          data: [105, 132, 128, 175],
          style: { borderRadius: 4 },
          states: {
            hover: { opacity: 1, stroke: '$text', strokeWidth: 1.5 },
            dimmed: { opacity: 0.35 },
          },
        },
      ],
    }),
  },
  {
    slug: 'donut-devices',
    datasets: devices,
    title: 'Donut',
    category: 'Pie',
    description:
      'Traffic by device. Select a slice or hide a device in the legend to recalculate shares.',
    options: () => ({
      type: 'pie',
      id: 'devices',
      innerRadius: '60%',
      interaction: { hover: true, selection: 'single' },
      aria: { keyboard: true, dataTable: true },
      data: [
        { name: 'Desktop', value: 48 },
        { name: 'Mobile', value: 36 },
        { name: 'Tablet', value: 16 },
      ],
    }),
  },
  {
    slug: 'dual-axis-performance',
    datasets: performanceData,
    title: 'Dual axis',
    category: 'Mixed',
    description:
      'Business performance. Bars show revenue on the left axis and lines show profit margin on the right.',
    options: () =>
      ({
        data: sales,
        dataKey: 'month',
        series: [
          {
            id: 'revenue',
            name: 'Revenue ($k)',
            type: 'bar',
            encode: { x: 'month', y: 'revenue' },
            style: { borderRadius: 4 },
          },
          {
            id: 'margin',
            name: 'Margin',
            type: 'line',
            encode: { x: 'month', y: 'margin' },
            axis: { y: 'y2' },
            style: { strokeWidth: 2.5 },
            smooth: true,
          },
        ],
        axes: {
          y: { min: 0, title: 'Revenue ($k)' },
          y2: { position: 'right', title: 'Margin', format: { style: 'percent' } },
        },
      }) satisfies FullOptions<(typeof sales)[number]>,
  },
  {
    slug: 'stacked-areas',
    datasets: positional(() => {
      const frequency = randomInt(15, 34) / 1000;
      const phase = Math.random() * Math.PI * 2;
      const amplitude = randomInt(15, 35);
      return Array.from({ length: 2000 }, (_, i): [number, number] => [
        i,
        40 + Math.sin(i * frequency + phase) * amplitude,
      ]);
    }),
    title: 'Stacked areas',
    category: 'Area',
    description:
      'Each area has 2,000 points. Adjacent areas share the same samples along their common edge.',
    options: () => ({
      animation: false,
      series: [
        {
          id: 'lower',
          type: 'line',
          stack: 'total',
          data: Array.from({ length: 2000 }, (_, i): [number, number] => [
            i,
            40 + Math.sin(i * 0.019) * 20,
          ]),
          area: { style: { opacity: 0.35 } },
        },
        {
          id: 'upper',
          type: 'line',
          stack: 'total',
          data: Array.from({ length: 2000 }, (_, i): [number, number] => [
            i,
            40 + Math.cos(i * 0.031) * 30,
          ]),
          area: { style: { opacity: 0.35 } },
        },
      ],
    }),
  },
  {
    slug: 'isolated-points',
    datasets: positional(() =>
      gappedLine(randomInt(15, 60), randomInt(74, 97), Math.random() * Math.PI * 2),
    ),
    title: 'Line with gaps',
    category: 'Line',
    description:
      'A dense line with missing data. The three isolated points remain visible and selectable.',
    options: () => ({
      type: 'line',
      id: 'isolated',
      animation: false,
      axes: { y: { min: 0, max: 100 } },
      aria: { keyboard: true },
      interaction: { selection: 'single' },
      data: gappedLine(),
    }),
  },
  {
    slug: 'time-bounds',
    datasets: positional(() => timeData(randomInt(5, 40), randomInt(5, 40), randomInt(5, 40))),
    title: 'Time axis',
    category: 'Line',
    description:
      'Explicit time bounds place the first and last observations at the edges of the plot.',
    options: () => ({
      type: 'line',
      id: 'time',
      animation: false,
      locale: 'en-US',
      axes: {
        x: { type: 'time', min, max, format: { date: { timeZone: 'UTC', day: 'numeric' } } },
      },
      data: timeData(10, 20, 30),
    }),
  },
];
