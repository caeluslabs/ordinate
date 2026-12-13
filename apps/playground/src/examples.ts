import type { ChartOptions, FullOptions } from '@caelushq/ordinate';

const sales = [
  { month: 'Jan', revenue: 100, margin: 0.4 },
  { month: 'Feb', revenue: 200, margin: 0.32 },
  { month: 'Mar', revenue: 150, margin: 0.37 },
  { month: 'Apr', revenue: 240, margin: 0.44 },
  { month: 'May', revenue: 187, margin: 0.35 },
  { month: 'Jun', revenue: 260, margin: 0.48 },
];

export type ExampleRow = Record<string, unknown>;

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const june = Array.from({ length: 30 }, (_, i) => `${i + 1} Jun`);
const sources = ['Search', 'Direct', 'Referrals', 'Social', 'Email', 'Partners', 'Events', 'Other'];

// The same readings can be compared by run number or by elapsed time.
const runTimes = [
  new Date(Date.UTC(2026, 0, 1, 2, 17)),
  new Date(Date.UTC(2026, 0, 2, 8)),
  new Date(Date.UTC(2026, 0, 2, 18)),
  new Date(Date.UTC(2026, 0, 3, 21, 33)),
  new Date(Date.UTC(2026, 0, 4, 9)),
  new Date(Date.UTC(2026, 0, 5, 3)),
  new Date(Date.UTC(2026, 0, 6, 16, 49)),
  ...Array.from({ length: 23 }, (_, i) => new Date(Date.UTC(2026, 0, 7 + i, 12))),
];
const runs = runTimes.map((_, i) => 'Run ' + (i + 1));

export interface Example {
  readonly range: readonly [number, number];
  readonly slug: string;
  readonly title: string;
  readonly category: 'Line' | 'Bar' | 'Pie' | 'Area' | 'Mixed';
  readonly description: string;
  /** Additional categories available when expanding the data point slider. */
  readonly pointLabels?: readonly string[];
  readonly timeLabels?: readonly Date[];
  readonly options: () => ChartOptions<ExampleRow>;
}

export const examples: readonly Example[] = [
  {
    slug: 'line-area',
    range: [60, 370],
    title: 'Smooth area',
    category: 'Area',
    description: 'Monthly active users. Change the line interpolation or try a new set of values.',
    options: () => ({
      type: 'line',
      id: 'mau',
      name: 'Active users',
      labels: months,
      data: [95, 148, 126, 230, 204, 265, 305, 244, 219, 292, 273, 366],
      smooth: true,
      area: { style: { opacity: 0.14 } },
      style: { strokeWidth: 2.5 },
      axes: { y: { min: 0 } },
    }),
  },
  {
    slug: 'grouped-bars',
    range: [60, 190],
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
    range: [8, 65],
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
    range: [70, 290],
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
    slug: 'basic-line',
    title: 'Basic line',
    category: 'Line',
    description:
      'Response time by run. Category spaces runs evenly, regardless of when they happened.',
    range: [5, 40],
    pointLabels: runs,
    timeLabels: runTimes,
    options: () => ({
      type: 'line',
      id: 'time',
      name: 'Response time (ms)',
      labels: runs.slice(0, 7),
      data: [14, 20, 16, 29, 23, 35, 26],
      locale: 'en-US',
      axes: { y: { min: 0 } },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'basic-bars',
    title: 'Basic bar',
    pointLabels: sources,
    category: 'Bar',
    range: [70, 450],
    description: 'Weekly signups by source. Switch to horizontal bars to compare longer labels.',
    options: () => ({
      type: 'bar',
      id: 'signups',
      name: 'Signups',
      labels: sources.slice(0, 5),
      data: [420, 315, 245, 180, 95],
      style: { borderRadius: 4 },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'multiple-lines',
    title: 'Multiple lines',
    category: 'Line',
    description: 'Monthly visits by source. Hover to compare channels or hide one in the legend.',
    range: [15, 145],
    pointLabels: months,
    options: () => ({
      labels: months.slice(0, 8),
      tooltip: { trigger: 'axis' },
      aria: { keyboard: true, dataTable: true },
      series: [
        {
          type: 'line',
          id: 'search',
          name: 'Search',
          data: [84, 110, 94, 120, 112, 138, 125, 144],
        },
        { type: 'line', id: 'direct', name: 'Direct', data: [65, 58, 82, 73, 98, 96, 105, 110] },
        { type: 'line', id: 'email', name: 'Email', data: [24, 42, 38, 57, 40, 62, 73, 65] },
      ],
    }),
  },
  {
    slug: 'stacked-bars',
    pointLabels: months,
    title: 'Stacked bars',
    category: 'Bar',
    range: [15, 135],
    description:
      'Monthly orders by delivery method. Each bar adds up to the total orders that month.',
    options: () => ({
      labels: months.slice(0, 6),
      tooltip: { trigger: 'axis' },
      aria: { keyboard: true, dataTable: true },
      series: [
        {
          id: 'standard',
          type: 'bar',
          name: 'Standard',
          stack: 'orders',
          data: [85, 114, 98, 128, 103, 135],
          style: { borderRadius: 4 },
        },
        {
          id: 'express',
          type: 'bar',
          name: 'Express',
          stack: 'orders',
          data: [40, 35, 56, 48, 63, 72],
          style: { borderRadius: 4 },
        },
        {
          id: 'pickup',
          type: 'bar',
          name: 'Pickup',
          stack: 'orders',
          data: [16, 27, 23, 35, 24, 32],
          style: { borderRadius: 4 },
        },
      ],
    }),
  },
  {
    slug: 'stacked-areas',
    range: [20, 100],
    title: 'Stacked areas',
    category: 'Area',
    description: 'Monthly orders by channel. The top edge shows the combined total.',
    options: () => ({
      labels: months,
      series: [
        {
          id: 'lower',
          name: 'Online',
          type: 'line',
          stack: 'total',
          data: [32, 46, 40, 58, 62, 54, 72, 83, 68, 78, 92, 98],
          area: { style: { opacity: 0.42 } },
        },
        {
          id: 'upper',
          name: 'In store',
          type: 'line',
          stack: 'total',
          data: [26, 24, 35, 32, 46, 38, 37, 42, 32, 48, 38, 46],
          area: { style: { opacity: 0.42 } },
        },
      ],
    }),
  },
  {
    slug: 'positive-negative-bars',
    pointLabels: months,
    title: 'Positive and negative bars',
    category: 'Bar',
    range: [-60, 80],
    description: 'Monthly change in subscribers. The dashed line separates gains from losses.',
    options: () => ({
      type: 'bar',
      id: 'change',
      name: 'Net change',
      labels: months.slice(0, 8),
      data: [42, 65, -24, 35, -48, -16, 54, 76],
      annotations: [{ id: 'zero', type: 'line', axis: 'y', value: 0 }],
      style: { borderRadius: 4 },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'isolated-points',
    pointLabels: june,
    range: [14, 28],
    title: 'Line with gaps',
    category: 'Line',
    description:
      'Daily temperature in °C. Blank readings leave gaps. Enter a value to reconnect the line.',
    options: () => ({
      type: 'line',
      id: 'isolated',
      name: 'Temperature (°C)',
      labels: june.slice(0, 12),
      data: [17, 20, 19, 23, null, 22, null, 18, 20, 24, 22, 25],
      aria: { keyboard: true },
      interaction: { selection: 'single' },
    }),
  },
];
