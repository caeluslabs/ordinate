import type { ChartOptions, FullOptions } from '@caelushq/ordinate';
import { worldContinents } from './world-geo.js';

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
  readonly category:
    | 'Area'
    | 'Bar'
    | 'Distribution'
    | 'Financial'
    | 'Flow'
    | 'Geo'
    | 'Heatmap'
    | 'Hierarchy'
    | 'Line'
    | 'Mixed'
    | 'Multivariate'
    | 'Pie'
    | 'Proportion'
    | 'Radial'
    | 'Range'
    | 'Scatter'
    | 'Timeline';
  readonly description: string;
  /** Additional categories available when expanding the data point slider. */
  readonly pointLabels?: readonly string[];
  readonly timeLabels?: readonly Date[];
  readonly stream?: {
    readonly step: number;
    readonly sample: (x: number, seriesIndex: number) => number;
  };
  readonly zoomPresets?: readonly {
    readonly label: string;
    readonly range: readonly [number, number];
  }[];
  readonly options: () => ChartOptions<ExampleRow>;
}

function streamSample(x: number, seriesIndex = 0): number {
  const value =
    52 + Math.sin((x + seriesIndex * 3) * 0.42) * 20 + Math.cos(x * 0.95 + seriesIndex) * 11;
  return Number(Math.max(12, Math.min(92, value)).toFixed(1));
}

function denseSignal(count = 5000): readonly (readonly [number, number])[] {
  return Array.from({ length: count }, (_, i) => {
    const spike1 = 38 * Math.exp(-(((i - 1250) / 18) ** 2));
    const spike2 = 34 * Math.exp(-(((i - 3480) / 24) ** 2));
    const value =
      46 +
      Math.sin(i * 0.008) * 14 +
      Math.sin(i * 0.09) * 8 +
      Math.cos(i * 0.63) * 5 +
      spike1 +
      spike2;
    return [i, Number(Math.max(10, Math.min(95, value)).toFixed(1))] as const;
  });
}

const tabularExamples: readonly Example[] = [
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
          dataLabels: true,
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
          dataLabels: true,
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
    slug: 'basic-scatter',
    title: 'Basic scatter',
    category: 'Scatter',
    range: [45, 98],
    description: 'Hours of practice and test scores. Each point represents one student.',
    options: () => ({
      type: 'scatter',
      id: 'scores',
      name: 'Score',
      data: [
        [1, 48],
        [1.6, 57],
        [2, 51],
        [2.5, 66],
        [2.7, 56],
        [3, 63],
        [3.4, 58],
        [3.8, 72],
        [4, 67],
        [4.2, 62],
        [4.8, 76],
        [5, 70],
        [5.3, 81],
        [5.6, 65],
        [6, 78],
        [6.2, 73],
        [6.8, 88],
        [7, 80],
        [7.4, 75],
        [7.6, 84],
        [8, 93],
        [8.4, 82],
        [8.6, 90],
        [9, 96],
      ],
      axes: { x: { title: 'Practice (hours)', grid: true }, y: { title: 'Test score' } },
      style: { radius: 5, opacity: 0.85 },
      states: { hover: { stroke: '$text', strokeWidth: 1.5, opacity: 1 } },
      interaction: { selection: 'multiple' },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'multiple-scatter',
    title: 'Multiple scatter',
    category: 'Scatter',
    range: [8, 54],
    description:
      'Delivery time by distance. Select points or hide a delivery method in the legend.',
    options: () => ({
      axes: { x: { title: 'Distance (km)', grid: true }, y: { title: 'Time (min)' } },
      interaction: { selection: 'multiple' },
      aria: { keyboard: true, dataTable: true },
      series: [
        {
          type: 'scatter',
          id: 'bike',
          name: 'Bike',
          data: [
            [0.5, 8],
            [1, 12],
            [1.4, 10],
            [1.8, 17],
            [2.2, 13],
            [2.4, 21],
            [2.8, 17],
            [3.3, 26],
            [3.5, 22],
            [4, 27],
            [4.2, 32],
            [4.8, 29],
            [5, 37],
            [5.4, 34],
            [6, 41],
            [6.5, 39],
            [7, 48],
            [7.6, 51],
          ],
          style: { radius: 5, opacity: 0.85 },
          states: { hover: { stroke: '$text', strokeWidth: 1.5, opacity: 1 } },
        },
        {
          type: 'scatter',
          id: 'van',
          name: 'Van',
          data: [
            [0.7, 22],
            [1.2, 19],
            [1.7, 25],
            [2, 21],
            [2.5, 28],
            [3, 23],
            [3.2, 31],
            [3.7, 28],
            [4.1, 24],
            [4.5, 30],
            [4.9, 26],
            [5.2, 32],
            [5.8, 29],
            [6.1, 35],
            [6.4, 32],
            [6.8, 39],
            [7.3, 34],
            [7.8, 38],
          ],
          style: { shape: 'diamond', radius: 5, opacity: 0.85 },
          states: { hover: { stroke: '$text', strokeWidth: 1.5, opacity: 1 } },
        },
      ],
    }),
  },
  {
    slug: 'bubble',
    title: 'Bubble',
    category: 'Scatter',
    range: [20, 90],
    description: 'Campaign spend vs. leads. Bubble area represents orders.',
    options: () => ({
      series: [
        {
          type: 'scatter',
          id: 'ads',
          name: 'Leads',
          encode: { x: 'spend', y: 'leads', size: 'orders' },
          data: [
            { spend: 14, leads: 27, orders: 6 },
            { spend: 25, leads: 52, orders: 16 },
            { spend: 33, leads: 19, orders: 3 },
            { spend: 41, leads: 37, orders: 12 },
            { spend: 45, leads: 76, orders: 28 },
            { spend: 55, leads: 57, orders: 44 },
            { spend: 65, leads: 28, orders: 8 },
            { spend: 70, leads: 71, orders: 19 },
            { spend: 81, leads: 46, orders: 23 },
            { spend: 86, leads: 84, orders: 54 },
          ],
          style: { radius: 18, opacity: 0.68 },
          states: { hover: { stroke: '$text', strokeWidth: 1.5, opacity: 1 } },
        },
      ],
      axes: {
        x: { title: 'Spend ($)', min: 0, max: 100, grid: true },
        y: { title: 'Leads', min: 0, max: 100 },
      },
      interaction: { selection: 'multiple' },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'heatmap',
    title: 'Heatmap',
    category: 'Heatmap',
    range: [0, 96],
    description:
      'Hourly orders by weekday. Darker cells show more orders. A dash marks a missing reading.',
    options: () => ({
      labels: Array.from({ length: 12 }, (_, i) => String(i + 8).padStart(2, '0') + ':00'),
      series: [
        {
          type: 'heatmap',
          id: 'mon',
          name: 'Mon',
          data: [6, 18, 35, 54, 78, 69, 42, 36, 40, 58, 38, 21],
        },
        {
          type: 'heatmap',
          id: 'tue',
          name: 'Tue',
          data: [9, 24, 43, 62, 84, 77, 54, 38, 49, 62, 47, 27],
        },
        {
          type: 'heatmap',
          id: 'wed',
          name: 'Wed',
          data: [12, 27, 48, 71, 96, 82, 59, 44, 51, 68, 52, 31],
        },
        {
          type: 'heatmap',
          id: 'thu',
          name: 'Thu',
          data: [8, 22, 36, 60, 88, 79, null, 39, 47, 64, 50, 32],
        },
        {
          type: 'heatmap',
          id: 'fri',
          name: 'Fri',
          data: [6, 14, 34, 51, 69, 66, 49, 53, 70, 89, 77, 51],
        },
        {
          type: 'heatmap',
          id: 'sat',
          name: 'Sat',
          data: [0, 7, 18, 32, 41, 47, 39, 46, 58, 72, 84, 66],
        },
        {
          type: 'heatmap',
          id: 'sun',
          name: 'Sun',
          data: [0, 3, 12, 21, 34, 36, 27, 22, 31, 45, 53, 35],
        },
      ],
      aria: { keyboard: true },
      interaction: { selection: 'multiple' },
    }),
  },
  {
    slug: 'radar',
    title: 'Radar',
    category: 'Multivariate',
    range: [35, 95],
    description: 'Compare product scores. Higher scores sit farther from the center.',
    options: () => ({
      labels: ['Quality', 'Design', 'Support', 'Value', 'Speed', 'Ease of use'],
      radar: { max: 100 },
      series: [
        {
          type: 'radar',
          id: 'atlas',
          name: 'Atlas',
          data: [86, 92, 54, 67, 90, 75],
          area: { style: { opacity: 0.18 } },
        },
        {
          type: 'radar',
          id: 'nova',
          name: 'Nova',
          data: [68, 58, 93, 86, 52, 91],
          area: { style: { opacity: 0.18 } },
        },
      ],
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
  {
    slug: 'log-scale',
    title: 'Logarithmic scale',
    category: 'Line',
    range: [10, 250000],
    description:
      'Requests per minute across five orders of magnitude. Each tick marks a tenfold step.',
    options: () => ({
      type: 'line',
      id: 'requests',
      name: 'Requests / min',
      labels: ['Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6'],
      data: [12, 85, 640, 4800, 36000, 240000],
      style: { strokeWidth: 2.5 },
      axes: { y: { type: 'log', title: 'Requests / min' } },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'histogram',
    title: 'Histogram',
    category: 'Distribution',
    range: [12, 96],
    description:
      'Distribution of API response times in ms. Observations group automatically into bins.',
    options: () => ({
      type: 'histogram',
      id: 'latency',
      name: 'Requests',
      data: [
        18, 22, 24, 27, 29, 31, 33, 35, 36, 38, 41, 42, 44, 45, 47, 49, 51, 53, 56, 58, 61, 64, 68,
        74, 79, 86, 91, 94,
      ],
      style: { borderRadius: 2 },
      axes: { x: { title: 'Response time (ms)' }, y: { title: 'Requests' } },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'range-bar',
    title: 'Range bar',
    category: 'Range',
    range: [10, 56],
    pointLabels: months,
    description: 'Monthly temperature spread in °F. Each floating bar spans low to high.',
    options: () => ({
      type: 'rangeBar',
      id: 'spread',
      name: 'Temp range (°F)',
      data: [
        ['Jan', 22, 46],
        ['Feb', 24, 48],
        ['Mar', 29, 54],
        ['Apr', 31, 56],
        ['May', 27, 51],
        ['Jun', 23, 47],
      ],
      style: { borderRadius: 4 },
      axes: { y: { title: 'Temperature (°F)' } },
      interaction: { hover: true, selection: 'multiple' },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'range-area',
    title: 'Range area',
    category: 'Range',
    range: [10, 56],
    pointLabels: months,
    description: 'Forecast confidence band. Switch curves to compare smooth vs. linear bands.',
    options: () => ({
      type: 'rangeArea',
      id: 'band',
      name: 'Forecast band',
      data: [
        ['Jan', 18, 44],
        ['Feb', 21, 46],
        ['Mar', 24, 50],
        ['Apr', 28, 54],
        ['May', 26, 52],
        ['Jun', 22, 48],
        ['Jul', 25, 51],
        ['Aug', 20, 46],
      ],
      smooth: true,
      style: { opacity: 0.28 },
      axes: { y: { title: 'Units' } },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'candlestick',
    title: 'Candlestick',
    category: 'Financial',
    range: [20, 60],
    pointLabels: [
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
      'W2 M',
      'W2 T',
      'W2 W',
      'W2 Th',
      'W2 F',
    ],
    description: 'Daily open, high, low, and close prices with green/red directional candles.',
    options: () => ({
      type: 'candlestick',
      id: 'ohlc',
      name: 'Session',
      data: [
        ['Mon', 32, 48, 25, 40],
        ['Tue', 40, 52, 27, 31],
        ['Wed', 31, 46, 24, 41],
        ['Thu', 41, 55, 28, 35],
        ['Fri', 35, 49, 26, 42],
        ['Sat', 42, 54, 29, 36],
      ],
      style: { borderRadius: 2 },
      axes: { y: { title: 'Price ($)' } },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'waterfall',
    title: 'Waterfall',
    category: 'Financial',
    range: [-35, 65],
    pointLabels: [
      'Start',
      'Sales',
      'Services',
      'Refunds',
      'OpEx',
      'Net',
      'Q2',
      'Q3',
      'Q4',
      'Bonus',
      'Tax',
      'Final',
    ],
    description: 'Cumulative cashflow bridge tracking gains, costs, and running subtotals.',
    options: () => ({
      type: 'waterfall',
      id: 'bridge',
      name: 'Cashflow ($k)',
      data: [
        { name: 'Start', value: 50 },
        { name: 'Sales', value: 42 },
        { name: 'Services', value: 18 },
        { name: 'Refunds', value: -16 },
        { name: 'OpEx', value: -28 },
        { name: 'Net', total: true },
      ],
      style: { borderRadius: 4 },
      axes: { y: { title: 'Amount ($k)' } },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'boxplot',
    title: 'Boxplot',
    category: 'Distribution',
    range: [12, 82],
    pointLabels: ['API', 'Auth', 'DB', 'Cache', 'Search', 'Queue', 'CDN', 'Worker', 'Billing'],
    description: 'Service latency distribution showing min, quartiles, median, max, and outliers.',
    options: () => ({
      type: 'boxplot',
      id: 'latency',
      name: 'Latency (ms)',
      labels: ['API', 'Auth', 'DB', 'Cache', 'Search'],
      data: [
        { min: 14, q1: 38, median: 48, q3: 60, max: 76, outliers: [88] },
        { min: 18, q1: 40, median: 50, q3: 62, max: 78 },
        { min: 20, q1: 42, median: 54, q3: 66, max: 82, outliers: [94] },
        { min: 12, q1: 36, median: 44, q3: 55, max: 70 },
        { min: 16, q1: 39, median: 49, q3: 61, max: 75 },
      ],
      axes: { y: { title: 'Latency (ms)' } },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'gauge',
    title: 'Gauge',
    category: 'Radial',
    range: [15, 95],
    description: 'Polar KPI dial tracking current CPU utilization against a 0–100% range.',
    options: () => ({
      type: 'gauge',
      id: 'cpu',
      name: 'CPU Load',
      data: [{ name: 'CPU Load', value: 72 }],
      min: 0,
      max: 100,
      style: { pointer: true, borderRadius: 4 },
      aria: { keyboard: true, dataTable: true },
    }),
  },
  {
    slug: 'live-streaming',
    title: 'Live streaming',
    category: 'Line',
    range: [15, 92],
    description:
      'Bounded ring-buffer telemetry using stream.maxPoints and chart.append(). Zoom pauses scrolling.',
    stream: { step: 1, sample: streamSample },
    options: () => ({
      type: 'line',
      id: 'throughput',
      name: 'Throughput (req/s)',
      data: Array.from({ length: 24 }, (_, i) => [i, streamSample(i)] as const),
      stream: { maxPoints: 60 },
      animation: false,
      zoom: true,
      area: { style: { opacity: 0.12 } },
      axes: { x: { title: 'Sample' }, y: { title: 'Requests / s', min: 0, max: 100 } },
      aria: { keyboard: true },
    }),
  },
  {
    slug: 'dense-zoom',
    title: 'Dense zoom & pan',
    category: 'Line',
    range: [10, 95],
    description:
      'Explore 5,000 samples. Scroll to zoom, drag to pan, Shift-drag to select and press Escape to clear.',
    zoomPresets: [
      { label: 'Spike 1', range: [1150, 1400] },
      { label: 'Spike 2', range: [3360, 3600] },
      { label: 'Deep 500×', range: [1245, 1255] },
    ],
    options: () => ({
      type: 'line',
      id: 'signal',
      axisPointer: 'cross',
      brush: 'x',
      name: 'Sensor signal',
      data: denseSignal(5000),
      animation: false,
      zoom: true,
      axes: { x: { title: 'Sample' }, y: { title: 'Amplitude' } },
      aria: { keyboard: true },
    }),
  },
];

const portfolio = {
  name: 'Portfolio',
  children: [
    {
      name: 'Digital',
      children: [
        { name: 'Web', value: 42 },
        { name: 'Mobile', value: 24 },
        { name: 'Cloud', value: 18 },
      ],
    },
    {
      name: 'Retail',
      children: [
        { name: 'Stores', value: 35 },
        { name: 'Partners', value: 20 },
      ],
    },
    {
      name: 'Services',
      children: [
        { name: 'Support', value: 16 },
        { name: 'Training', value: 10 },
      ],
    },
  ],
};
export const examples: readonly Example[] = [
  ...tabularExamples,
  {
    slug: 'treemap',
    title: 'Treemap',
    category: 'Hierarchy',
    range: [1, 50],
    description:
      'Revenue by division and product. Each rectangle represents a product, grouped by division color.',
    options: () => ({ type: 'treemap', data: portfolio }),
  },
  {
    slug: 'sunburst',
    title: 'Sunburst',
    category: 'Hierarchy',
    range: [1, 50],
    description: 'Revenue by division in the inner ring and by product in the outer ring.',
    options: () => ({ type: 'sunburst', data: portfolio }),
  },
  {
    slug: 'sankey',
    title: 'Sankey',
    category: 'Flow',
    range: [1, 50],
    description:
      'Energy from sources through the grid to end users. Ribbon width represents consumption.',
    options: () => ({
      type: 'sankey',
      data: {
        nodes: ['Solar', 'Wind', 'Grid', 'Homes', 'Industry'].map((id) => ({ id })),
        links: [
          { source: 'Solar', target: 'Grid', value: 45 },
          { source: 'Wind', target: 'Grid', value: 55 },
          { source: 'Grid', target: 'Homes', value: 60 },
          { source: 'Grid', target: 'Industry', value: 40 },
        ],
      },
    }),
  },
  {
    slug: 'funnel',
    title: 'Funnel',
    category: 'Proportion',
    range: [1, 50],
    description: 'Conversion stages from first visit through purchase as proportional trapezoids.',
    options: () => ({
      type: 'funnel',
      data: [
        { name: 'Visitors', value: 1000 },
        { name: 'Signups', value: 620 },
        { name: 'Activated', value: 380 },
        { name: 'Trials', value: 210 },
        { name: 'Customers', value: 95 },
      ],
    }),
  },
  {
    slug: 'polar-bar',
    title: 'Polar bar',
    category: 'Radial',
    range: [1, 50],
    description: 'Categories arranged in equal angular slots with radial length mapped to value.',
    options: () => ({
      type: 'polarBar',
      labels: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
      data: [78, 52, 64, 41, 86, 59, 45, 70],
      innerRadius: '18%',
      outerRadius: '90%',
      style: { borderRadius: 3 },
    }),
  },
  {
    slug: 'choropleth-map',
    title: 'World choropleth',
    category: 'Geo',
    range: [10, 95],
    description:
      'Renewable electricity share (%) by region via @caelushq/ordinate/geo with hover states and color ramp.',
    options: () => ({
      type: 'map',
      id: 'regions',
      projection: 'equirectangular',
      palette: ['#d1fae5', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857'],
      interaction: { hover: true, selection: 'single' },
      data: {
        geo: worldContinents,
        values: [
          { id: 'NA', value: 26 },
          { id: 'SA', value: 68 },
          { id: 'EU', value: 47 },
          { id: 'AF', value: 22 },
          { id: 'AS', value: 31 },
          { id: 'OC', value: 39 },
        ],
      },
    }),
  },
  {
    slug: 'bullet-kpis',
    title: 'Bullet chart',
    category: 'Bar',
    range: [20, 95],
    description: 'KPI performance against qualitative range bands and target markers.',
    options: () => ({
      type: 'bullet',
      id: 'kpis',
      orientation: 'horizontal',
      data: [
        { name: 'Revenue', value: 270, target: 250, ranges: [150, 225, 300] },
        { name: 'Profit', value: 22, target: 26, ranges: [15, 22, 30] },
        { name: 'NPS', value: 64, target: 60, ranges: [40, 60, 80] },
        { name: 'Uptime', value: 96, target: 98, ranges: [80, 92, 100] },
      ],
    }),
  },
  {
    slug: 'calendar-heatmap',
    title: 'Calendar heatmap',
    category: 'Heatmap',
    range: [0, 16],
    description: 'Daily contribution activity across a UTC week-by-weekday matrix.',
    options: () => ({
      type: 'calendar',
      id: 'activity',
      data: Array.from({ length: 182 }, (_, i) => {
        const dt = new Date(Date.UTC(2026, 0, 1 + i));
        const iso = dt.toISOString().slice(0, 10);
        const dow = dt.getUTCDay();
        const wave = Math.sin(i * 0.27) + Math.cos(i * 0.11);
        const val =
          dow === 0 || dow === 6
            ? Math.max(0, Math.round(wave * 2 + 1))
            : Math.max(0, Math.round(wave * 4 + 6));
        return [iso, val] as const;
      }),
    }),
  },
  {
    slug: 'gantt-roadmap',
    title: 'Gantt chart',
    category: 'Timeline',
    range: [0, 100],
    description:
      'Project timeline with group colors, progress overlays, milestones, and dependency arrows.',
    options: () => ({
      type: 'gantt',
      id: 'roadmap',
      data: [
        {
          id: 'spec',
          name: 'Discovery',
          start: '2026-01-05',
          end: '2026-01-16',
          progress: 1,
          group: 'Plan',
        },
        {
          id: 'design',
          name: 'UI design',
          start: '2026-01-17',
          end: '2026-01-30',
          progress: 0.9,
          group: 'Plan',
          dependsOn: ['spec'],
        },
        {
          id: 'api',
          name: 'API build',
          start: '2026-01-19',
          end: '2026-02-14',
          progress: 0.72,
          group: 'Eng',
          dependsOn: ['spec'],
        },
        {
          id: 'ui',
          name: 'Frontend',
          start: '2026-02-01',
          end: '2026-02-22',
          progress: 0.45,
          group: 'Eng',
          dependsOn: ['design'],
        },
        {
          id: 'qa',
          name: 'QA testing',
          start: '2026-02-23',
          end: '2026-03-04',
          progress: 0.2,
          group: 'Release',
          dependsOn: ['api', 'ui'],
        },
        {
          id: 'launch',
          name: 'Launch',
          start: '2026-03-07',
          end: '2026-03-07',
          group: 'Release',
          dependsOn: ['qa'],
        },
      ],
    }),
  },
  {
    slug: 'error-bars',
    title: 'Error bars',
    category: 'Distribution',
    range: [20, 80],
    description: 'Experimental group means overlaid with 95% confidence-interval whiskers.',
    options: () =>
      ({
        data: [
          { group: 'Control', mean: 42, lo: 34, hi: 50 },
          { group: 'Variant A', mean: 56, lo: 48, hi: 64 },
          { group: 'Variant B', mean: 68, lo: 59, hi: 77 },
          { group: 'Variant C', mean: 51, lo: 42, hi: 60 },
        ],
        axes: { y: { min: 0, max: 90, title: 'Conversion (%)' } },
        series: [
          { type: 'bar', id: 'mean', name: 'Mean', encode: { x: 'group', y: 'mean' } },
          {
            type: 'errorBar',
            id: 'ci',
            name: '95% CI',
            color: '#1e293b',
            encode: { x: 'group', y: 'mean', low: 'lo', high: 'hi' },
            style: { stroke: '#1e293b', capWidth: 12, whiskerWidth: 2 },
          },
        ],
      }) as FullOptions<ExampleRow>,
  },
  {
    slug: 'tree-diagram',
    title: 'Tree diagram',
    category: 'Hierarchy',
    range: [1, 20],
    description: 'Tidy node-link hierarchy with smooth cubic Bezier connectors.',
    options: () => ({
      type: 'tree',
      id: 'org',
      layout: 'horizontal',
      data: {
        name: 'Company',
        children: [
          {
            name: 'Product',
            children: [
              { name: 'Design', value: 6 },
              { name: 'Research', value: 4 },
            ],
          },
          {
            name: 'Engineering',
            children: [
              { name: 'Core', value: 10 },
              { name: 'Web', value: 8 },
              { name: 'Data', value: 5 },
            ],
          },
          {
            name: 'Growth',
            children: [
              { name: 'Marketing', value: 5 },
              { name: 'Sales', value: 7 },
            ],
          },
        ],
      },
    }),
  },
  {
    slug: 'violin-distributions',
    title: 'Violin plot',
    category: 'Distribution',
    range: [10, 90],
    description:
      'Kernel density distributions with inner quartile boxes and medians across groups.',
    options: () => ({
      type: 'violin',
      id: 'groups',
      labels: ['Control', 'Model A', 'Model B', 'Model C'],
      axes: { y: { title: 'Latency (ms)' } },
      data: [
        [28, 32, 34, 36, 38, 39, 41, 43, 45, 48, 52, 55, 62, 68, 72, 74, 78],
        [20, 22, 24, 25, 27, 28, 29, 30, 31, 33, 34, 36, 38, 41, 44, 46],
        [18, 21, 22, 24, 26, 27, 48, 50, 52, 53, 55, 57, 58, 60, 62, 65],
        [34, 37, 40, 42, 45, 47, 49, 51, 52, 54, 56, 58, 61, 64, 67, 71],
      ],
    }),
  },
  {
    slug: 'density-curves',
    title: 'Density chart',
    category: 'Distribution',
    range: [10, 90],
    description: 'Overlaid Gaussian KDE curves comparing baseline and optimized latency.',
    options: () => ({
      axes: { x: { title: 'Response time (ms)' }, y: { title: 'Density' } },
      series: [
        {
          type: 'density',
          id: 'baseline',
          name: 'Baseline',
          data: [38, 42, 45, 47, 50, 52, 54, 56, 58, 61, 64, 68, 72, 75, 79, 82],
        },
        {
          type: 'density',
          id: 'optimized',
          name: 'Optimized',
          data: [18, 20, 22, 24, 25, 27, 28, 29, 31, 33, 35, 37, 39, 42, 44, 47],
        },
      ],
    }),
  },
  {
    slug: 'dumbbell-comparison',
    title: 'Dumbbell chart',
    category: 'Range',
    range: [20, 95],
    description: 'Year-over-year score shifts per team shown as connected start and end markers.',
    options: () => ({
      type: 'dumbbell',
      id: 'scores',
      orientation: 'horizontal',
      axes: { x: { min: 20, max: 100, title: 'Reliability score' } },
      data: [
        ['Payments', 58, 86],
        ['Search', 64, 79],
        ['Checkout', 52, 81],
        ['Auth', 71, 90],
        ['Billing', 49, 68],
        ['Analytics', 62, 74],
      ],
    }),
  },
  {
    slug: 'parallel-coordinates',
    title: 'Parallel coordinates',
    category: 'Multivariate',
    range: [10, 95],
    description: 'Multi-dimensional vehicle profiles plotted across normalized vertical axes.',
    options: () => ({
      type: 'parallel',
      id: 'vehicles',
      dimensions: [
        { key: 'mpg', name: 'MPG', min: 15, max: 45 },
        { key: 'hp', name: 'Power', min: 100, max: 320 },
        { key: 'weight', name: 'Weight', min: 2000, max: 5000 },
        { key: 'accel', name: '0-60s', min: 5, max: 11 },
      ],
      data: [
        { name: 'Civic', group: 'Compact', values: { mpg: 36, hp: 158, weight: 2880, accel: 8.1 } },
        {
          name: 'Corolla',
          group: 'Compact',
          values: { mpg: 38, hp: 139, weight: 2910, accel: 9.2 },
        },
        { name: 'Golf', group: 'Compact', values: { mpg: 34, hp: 170, weight: 3020, accel: 7.4 } },
        { name: 'Accord', group: 'Sedan', values: { mpg: 32, hp: 192, weight: 3280, accel: 7.1 } },
        { name: 'Camry', group: 'Sedan', values: { mpg: 33, hp: 203, weight: 3340, accel: 7.6 } },
        { name: 'Model 3', group: 'Sedan', values: { mpg: 42, hp: 271, weight: 3860, accel: 5.8 } },
        { name: 'RAV4', group: 'SUV', values: { mpg: 29, hp: 203, weight: 3615, accel: 8.2 } },
        { name: 'Pilot', group: 'SUV', values: { mpg: 22, hp: 285, weight: 4320, accel: 6.9 } },
        { name: 'Tahoe', group: 'SUV', values: { mpg: 18, hp: 310, weight: 4850, accel: 7.5 } },
      ],
    }),
  },
  {
    slug: 'hexbin-density',
    title: 'Hexbin chart',
    category: 'Scatter',
    range: [0, 100],
    description:
      '240-point two-cluster distribution aggregated into pointy-top hexagonal density bins.',
    options: () => {
      const pts: [number, number][] = [];
      for (let i = 0; i < 240; i++) {
        const cluster = i < 140 ? 0 : 1;
        const a = (i * 2.39996) % (Math.PI * 2);
        const u = ((i * 73 + 19) % 97) / 97;
        const rad = Math.sqrt(u) * (cluster === 0 ? 22 : 18);
        const cx = cluster === 0 ? 34 : 70;
        const cy = cluster === 0 ? 38 : 66;
        pts.push([
          Number((cx + Math.cos(a) * rad).toFixed(1)),
          Number((cy + Math.sin(a) * rad).toFixed(1)),
        ]);
      }
      return {
        type: 'hexbin',
        id: 'clusters',
        radius: 14,
        axes: {
          x: { min: 0, max: 100, title: 'Feature X' },
          y: { min: 0, max: 100, title: 'Feature Y' },
        },
        data: pts,
      };
    },
  },
  {
    slug: 'network-graph',
    title: 'Network graph',
    category: 'Flow',
    range: [1, 20],
    description: 'Service topology laid out deterministically via force-directed simulation.',
    options: () => ({
      type: 'network',
      id: 'services',
      layout: 'force',
      data: {
        nodes: [
          { id: 'cdn', name: 'CDN', group: 'Edge', value: 14 },
          { id: 'gw', name: 'Gateway', group: 'Edge', value: 18 },
          { id: 'auth', name: 'Auth', group: 'Core', value: 12 },
          { id: 'api', name: 'API', group: 'Core', value: 20 },
          { id: 'billing', name: 'Billing', group: 'Core', value: 10 },
          { id: 'search', name: 'Search', group: 'Core', value: 11 },
          { id: 'queue', name: 'Queue', group: 'Core', value: 9 },
          { id: 'pg', name: 'Postgres', group: 'Data', value: 16 },
          { id: 'redis', name: 'Redis', group: 'Data', value: 12 },
          { id: 'warehouse', name: 'Warehouse', group: 'Data', value: 10 },
        ],
        links: [
          { source: 'cdn', target: 'gw', value: 12 },
          { source: 'gw', target: 'auth', value: 7 },
          { source: 'gw', target: 'api', value: 14 },
          { source: 'api', target: 'auth', value: 5 },
          { source: 'api', target: 'billing', value: 6 },
          { source: 'api', target: 'search', value: 8 },
          { source: 'api', target: 'pg', value: 12 },
          { source: 'api', target: 'redis', value: 9 },
          { source: 'api', target: 'queue', value: 6 },
          { source: 'billing', target: 'pg', value: 5 },
          { source: 'search', target: 'redis', value: 4 },
          { source: 'queue', target: 'warehouse', value: 7 },
          { source: 'pg', target: 'warehouse', value: 6 },
        ],
      },
    }),
  },
  {
    slug: 'chord-diagram',
    title: 'Chord diagram',
    category: 'Flow',
    range: [1, 40],
    description: 'Circular regional trade flows with proportional outer arcs and Bezier ribbons.',
    options: () => ({
      type: 'chord',
      id: 'trade',
      data: {
        names: ['Americas', 'Europe', 'APAC', 'LATAM', 'MEA'],
        matrix: [
          [0, 28, 34, 19, 10],
          [26, 0, 24, 9, 16],
          [31, 22, 0, 12, 14],
          [17, 8, 10, 0, 5],
          [9, 15, 13, 4, 0],
        ],
      },
    }),
  },
  {
    slug: 'circle-packing',
    title: 'Circle packing',
    category: 'Hierarchy',
    range: [1, 30],
    description: 'Nested tangent circles encoding cloud spend across teams and services.',
    options: () => ({
      type: 'pack',
      id: 'spend',
      data: {
        name: 'Cloud',
        children: [
          {
            name: 'Platform',
            children: [
              { name: 'Compute', value: 38 },
              { name: 'Storage', value: 22 },
              { name: 'Network', value: 14 },
            ],
          },
          {
            name: 'Product',
            children: [
              { name: 'API', value: 26 },
              { name: 'Web', value: 16 },
              { name: 'Mobile', value: 12 },
            ],
          },
          {
            name: 'Data',
            children: [
              { name: 'Warehouse', value: 24 },
              { name: 'ML', value: 18 },
            ],
          },
        ],
      },
    }),
  },
  {
    slug: 'icicle-chart',
    title: 'Icicle chart',
    category: 'Hierarchy',
    range: [1, 30],
    description: 'Horizontal level-partitioned hierarchy proportional to subtree weight.',
    options: () => ({
      type: 'icicle',
      id: 'bundle',
      layout: 'horizontal',
      data: {
        name: 'Bundle',
        children: [
          {
            name: 'Core',
            children: [
              { name: 'Scales', value: 18 },
              { name: 'Layout', value: 22 },
              { name: 'Scene', value: 16 },
            ],
          },
          {
            name: 'UI',
            children: [
              { name: 'Tooltip', value: 14 },
              { name: 'Legend', value: 10 },
              { name: 'A11y', value: 12 },
            ],
          },
          {
            name: 'Analytics',
            children: [
              { name: 'KDE', value: 15 },
              { name: 'Hexbin', value: 9 },
            ],
          },
        ],
      },
    }),
  },
  {
    slug: 'product-timeline',
    title: 'Timeline chart',
    category: 'Timeline',
    range: [1, 365],
    description: 'Chronological product milestones with alternating callouts along a UTC spine.',
    options: () => ({
      type: 'timeline',
      id: 'milestones',
      data: [
        { id: 'm1', date: '2026-01-15', title: 'Kickoff', group: 'Alpha' },
        { id: 'm2', date: '2026-03-10', title: 'Core API', group: 'Alpha' },
        { id: 'm3', date: '2026-05-18', title: 'Beta open', group: 'Beta' },
        { id: 'm4', date: '2026-07-22', title: 'Perf audit', group: 'Beta' },
        { id: 'm5', date: '2026-09-30', title: 'RC freeze', group: 'GA' },
        { id: 'm6', date: '2026-11-20', title: 'v1.0 launch', group: 'GA' },
      ],
    }),
  },
  {
    slug: 'radial-bar',
    title: 'Radial bar',
    category: 'Radial',
    range: [10, 100],
    description: 'Concentric circular progress rings comparing team OKR attainment.',
    options: () => ({
      type: 'radialBar',
      id: 'okrs',
      max: 100,
      startAngle: 0,
      endAngle: 270,
      data: [
        { name: 'Platform', value: 92 },
        { name: 'Growth', value: 78 },
        { name: 'Design', value: 65 },
      ],
    }),
  },
  {
    slug: 'waffle-share',
    title: 'Waffle chart',
    category: 'Proportion',
    range: [5, 65],
    description: 'Proportional 10×10 unit grid visualizing acquisition channel mix.',
    options: () => ({
      type: 'waffle',
      id: 'channels',
      rows: 10,
      columns: 10,
      data: [
        { name: 'Organic', value: 52 },
        { name: 'Direct', value: 30 },
        { name: 'Social', value: 18 },
      ],
    }),
  },
  {
    slug: 'ohlc-bars',
    title: 'OHLC chart',
    category: 'Financial',
    range: [20, 65],
    description: 'Open-high-low-close range bars with directional ticks per trading session.',
    options: () => ({
      type: 'ohlc',
      id: 'sessions',
      data: [
        ['Mon 1', 36, 44, 33, 42],
        ['Tue 2', 42, 46, 38, 39],
        ['Wed 3', 39, 43, 34, 41],
        ['Thu 4', 41, 49, 40, 47],
        ['Fri 5', 47, 51, 42, 44],
        ['Mon 8', 44, 48, 39, 46],
        ['Tue 9', 46, 54, 45, 52],
        ['Wed 10', 52, 55, 47, 49],
        ['Thu 11', 39, 49, 32, 44],
        ['Fri 12', 44, 52, 29, 47],
      ],
    }),
  },
  {
    slug: 'streamgraph-traffic',
    title: 'Streamgraph',
    category: 'Area',
    range: [5, 55],
    description: 'Weighted-wiggle smooth ribbons tracking quarterly media listening.',
    options: () => ({
      type: 'streamgraph',
      id: 'media',
      offset: 'wiggle',
      data: {
        labels: ["Q1 '25", "Q2 '25", "Q3 '25", "Q4 '25", "Q1 '26", "Q2 '26", "Q3 '26", "Q4 '26"],
        series: [
          { name: 'Streaming', values: [14, 24, 38, 48, 34, 46, 58, 42] },
          { name: 'Podcasts', values: [28, 36, 22, 16, 34, 42, 26, 38] },
          { name: 'Radio', values: [40, 28, 34, 20, 18, 12, 22, 16] },
          { name: 'Live', values: [10, 18, 26, 42, 30, 18, 28, 46] },
        ],
      },
    }),
  },
  {
    slug: 'marimekko-market',
    title: 'Marimekko',
    category: 'Proportion',
    range: [10, 80],
    description: 'Variable-width columns showing regional market size and product tier mix.',
    options: () => ({
      type: 'marimekko',
      id: 'market',
      data: [
        {
          name: 'Americas',
          segments: [
            { name: 'Enterprise', value: 52 },
            { name: 'Team', value: 34 },
            { name: 'Starter', value: 18 },
          ],
        },
        {
          name: 'EMEA',
          segments: [
            { name: 'Enterprise', value: 36 },
            { name: 'Team', value: 28 },
            { name: 'Starter', value: 20 },
          ],
        },
        {
          name: 'APAC',
          segments: [
            { name: 'Enterprise', value: 20 },
            { name: 'Team', value: 22 },
            { name: 'Starter', value: 16 },
          ],
        },
      ],
    }),
  },
  {
    slug: 'contour-density',
    title: 'Contour plot',
    category: 'Distribution',
    range: [0, 100],
    description: '2D Gaussian kernel density bands and isolines extracted with Marching Squares.',
    options: () => ({
      type: 'contour',
      id: 'density',
      levels: 7,
      data: Array.from({ length: 180 }, (_, i) => {
        const s1 = Math.sin(i * 12.9898) * 43758.5453;
        const s2 = Math.sin(i * 78.233 + 1.3) * 24634.6345;
        const u1 = Math.max(1e-4, s1 - Math.floor(s1));
        const u2 = s2 - Math.floor(s2);
        const r = Math.sqrt(-2 * Math.log(u1));
        const zx = r * Math.cos(2 * Math.PI * u2);
        const zy = r * Math.sin(2 * Math.PI * u2);
        const cluster = i % 2 === 0;
        const cx = cluster ? 34 : 68;
        const cy = cluster ? 38 : 64;
        const sx = cluster ? 11 : 13;
        const sy = cluster ? 12 : 10;
        return [
          Math.max(4, Math.min(96, Math.round((cx + zx * sx) * 10) / 10)),
          Math.max(4, Math.min(96, Math.round((cy + zy * sy) * 10) / 10)),
        ] as const;
      }),
    }),
  },
  {
    slug: 'venn-overlap',
    title: 'Venn diagram',
    category: 'Proportion',
    range: [5, 60],
    description:
      'Proportional overlapping circles highlighting cross-functional skill intersections.',
    options: () => ({
      type: 'venn',
      id: 'skills',
      data: [
        { sets: ['Design'], value: 44 },
        { sets: ['Engineering'], value: 56 },
        { sets: ['Product'], value: 36 },
        { sets: ['Design', 'Engineering'], value: 16 },
        { sets: ['Engineering', 'Product'], value: 14 },
        { sets: ['Design', 'Product'], value: 11 },
      ],
    }),
  },
];
