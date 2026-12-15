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
  readonly category:
    | 'Line'
    | 'Bar'
    | 'Pie'
    | 'Area'
    | 'Mixed'
    | 'Scatter'
    | 'Radar'
    | 'Heatmap'
    | 'Histogram'
    | 'Range';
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
    category: 'Radar',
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
    category: 'Histogram',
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
];
