import type { ChartOptions } from '../src/api/ordinate-api.js';

// Shared by the headless consistency audit and the built-package browser checks.
export const ALL_FIXTURES: ReadonlyArray<{
  readonly type: string;
  readonly options: ChartOptions;
  readonly supportsColor: boolean;
  readonly extraTokenPaths?: ReadonlyArray<{
    readonly style: Record<string, unknown>;
    readonly expectedPath: string;
  }>;
}> = [
  {
    type: 'treemap',
    options: {
      type: 'treemap',
      id: 's',
      data: {
        name: 'total',
        children: [
          { name: 'A', value: 4 },
          { name: 'B', value: 2 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'sunburst',
    options: {
      type: 'sunburst',
      id: 's',
      data: {
        name: 'total',
        children: [
          { name: 'A', value: 4 },
          { name: 'B', value: 2 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'sankey',
    options: {
      type: 'sankey',
      id: 's',
      data: { nodes: [{ id: 'A' }, { id: 'B' }], links: [{ source: 'A', target: 'B', value: 6 }] },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'bar',
    options: {
      type: 'bar',
      id: 's',
      labels: ['A', 'B', 'C'],
      data: [10, 25, 15],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'boxplot',
    options: {
      type: 'boxplot',
      id: 's',
      labels: ['A', 'B'],
      data: [
        [1, 2, 3, 4, 5],
        [2, 4, 6, 8, 10],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { medianColor: '$missing' }, expectedPath: 'medianColor' }],
  },
  {
    type: 'candlestick',
    options: {
      type: 'candlestick',
      id: 's',
      data: [
        ['Mon', 10, 15, 8, 13],
        ['Tue', 13, 18, 11, 12],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { risingColor: '$missing' }, expectedPath: 'risingColor' },
      { style: { fallingColor: '$missing' }, expectedPath: 'fallingColor' },
    ],
  },
  {
    type: 'gauge',
    options: { type: 'gauge', id: 's', data: [72], min: 0, max: 100, animation: false },
    supportsColor: true,
    extraTokenPaths: [{ style: { trackColor: '$missing' }, expectedPath: 'trackColor' }],
  },
  {
    type: 'heatmap',
    options: {
      labels: ['C1', 'C2', 'C3'],
      series: [
        { type: 'heatmap', id: 'r1', name: 'Row 1', data: [0, 5, 10] },
        { type: 'heatmap', id: 'r2', name: 'Row 2', data: [3, null, 8] },
      ],
      animation: false,
    },
    supportsColor: false,
  },
  {
    type: 'histogram',
    options: {
      type: 'histogram',
      id: 's',
      data: [1, 2, 2, 3, 5, 7, 8, 9, 10],
      bins: 4,
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'line',
    options: {
      type: 'line',
      id: 's',
      labels: ['A', 'B', 'C'],
      data: [5, 15, 10],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'pie',
    options: {
      type: 'pie',
      id: 's',
      data: [
        { name: 'A', value: 40 },
        { name: 'B', value: 60 },
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'radar',
    options: {
      type: 'radar',
      id: 's',
      labels: ['Speed', 'Cost', 'Quality', 'UX'],
      data: [80, 60, 90, 75],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'rangeArea',
    options: {
      type: 'rangeArea',
      id: 's',
      data: [
        ['A', 2, 8],
        ['B', 4, 12],
        ['C', 3, 9],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'rangeBar',
    options: {
      type: 'rangeBar',
      id: 's',
      data: [
        ['A', 2, 8],
        ['B', 4, 12],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'scatter',
    options: {
      type: 'scatter',
      id: 's',
      data: [
        [1, 10],
        [2, 25],
        [3, 18],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'funnel',
    options: {
      type: 'funnel',
      id: 's',
      data: [
        { name: 'Visitors', value: 100 },
        { name: 'Signups', value: 50 },
        { name: 'Customers', value: 20 },
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'polarBar',
    options: {
      type: 'polarBar',
      id: 's',
      labels: ['N', 'E', 'S', 'W'],
      data: [80, 40, 60, 50],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'waterfall',
    options: {
      type: 'waterfall',
      id: 's',
      data: [
        { name: 'Start', value: 100 },
        { name: 'Add', value: 30 },
        { name: 'Sub', value: -20 },
        { name: 'End', total: true },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { positiveColor: '$missing' }, expectedPath: 'positiveColor' },
      { style: { negativeColor: '$missing' }, expectedPath: 'negativeColor' },
      { style: { totalColor: '$missing' }, expectedPath: 'totalColor' },
      { style: { connector: { stroke: '$missing' } }, expectedPath: 'connector.stroke' },
    ],
  },
  {
    type: 'bullet',
    options: {
      type: 'bullet',
      id: 's',
      data: [{ name: 'Rev', value: 80, target: 90, ranges: [50, 75, 100] }],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { targetColor: '$missing' }, expectedPath: 'targetColor' },
      { style: { rangeColors: ['$missing'] }, expectedPath: 'rangeColors[0]' },
    ],
  },
  {
    type: 'calendar',
    options: {
      type: 'calendar',
      id: 's',
      data: [
        ['2026-01-01', 3],
        ['2026-01-02', 7],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'gantt',
    options: {
      type: 'gantt',
      id: 's',
      data: [
        { id: 'a', name: 'Spec', start: '2026-01-01', end: '2026-01-05', progress: 0.5 },
        { id: 'b', name: 'Ship', start: '2026-01-05', end: '2026-01-05', dependsOn: ['a'] },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { progressColor: '$missing' }, expectedPath: 'progressColor' },
      { style: { dependencyColor: '$missing' }, expectedPath: 'dependencyColor' },
    ],
  },
  {
    type: 'errorBar',
    options: {
      type: 'errorBar',
      id: 's',
      labels: ['A', 'B'],
      data: [
        ['A', 10, 7, 13],
        ['B', 20, 16, 24],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'tree',
    options: {
      type: 'tree',
      id: 's',
      data: {
        name: 'Root',
        children: [
          { name: 'A', value: 1 },
          { name: 'B', value: 2 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'violin',
    options: {
      type: 'violin',
      id: 's',
      labels: ['A', 'B'],
      data: [
        [1, 2, 3, 4, 5],
        [2, 4, 5, 6, 8],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { medianColor: '$missing' }, expectedPath: 'medianColor' }],
  },
  {
    type: 'density',
    options: {
      type: 'density',
      id: 's',
      data: [10, 12, 14, 15, 18, 22, 24],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'dumbbell',
    options: {
      type: 'dumbbell',
      id: 's',
      data: [
        ['A', 20, 45],
        ['B', 35, 60],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { startColor: '$missing' }, expectedPath: 'startColor' },
      { style: { endColor: '$missing' }, expectedPath: 'endColor' },
      { style: { lineColor: '$missing' }, expectedPath: 'lineColor' },
    ],
  },
  {
    type: 'parallel',
    options: {
      type: 'parallel',
      id: 's',
      dimensions: ['a', 'b', 'c'],
      data: [
        { name: 'X', group: 'G1', values: { a: 1, b: 10, c: 100 } },
        { name: 'Y', group: 'G2', values: { a: 3, b: 20, c: 50 } },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { axisColor: '$missing' }, expectedPath: 'axisColor' }],
  },
  {
    type: 'hexbin',
    options: {
      type: 'hexbin',
      id: 's',
      data: [
        [1, 2],
        [1.2, 2.1],
        [4, 5],
        [4.1, 5.2],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { colorRange: ['$missing', '#1d4ed8'] }, expectedPath: 'colorRange[0]' },
    ],
  },
  {
    type: 'network',
    options: {
      type: 'network',
      id: 's',
      data: {
        nodes: [
          { id: 'a', name: 'A', group: 'G1', value: 5 },
          { id: 'b', name: 'B', group: 'G2', value: 3 },
        ],
        links: [{ source: 'a', target: 'b', value: 2 }],
      },
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { linkColor: '$missing' }, expectedPath: 'linkColor' }],
  },
  {
    type: 'chord',
    options: {
      type: 'chord',
      id: 's',
      data: {
        names: ['A', 'B', 'C'],
        matrix: [
          [0, 5, 3],
          [4, 0, 2],
          [1, 6, 0],
        ],
      },
      animation: false,
    },
    supportsColor: false,
  },
  {
    type: 'pack',
    options: {
      type: 'pack',
      id: 's',
      data: {
        name: 'Root',
        children: [
          { name: 'A', value: 4 },
          { name: 'B', value: 2 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'icicle',
    options: {
      type: 'icicle',
      id: 's',
      data: {
        name: 'Root',
        children: [
          { name: 'A', value: 4 },
          { name: 'B', value: 2 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'timeline',
    options: {
      type: 'timeline',
      id: 's',
      data: [
        { id: 'e1', date: '2026-01-10', title: 'Alpha', group: 'P1' },
        { id: 'e2', date: '2026-04-20', title: 'Beta', group: 'P2' },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { lineColor: '$missing' }, expectedPath: 'lineColor' }],
  },
  {
    type: 'radialBar',
    options: {
      type: 'radialBar',
      id: 's',
      max: 100,
      data: [
        { name: 'Core', value: 85 },
        { name: 'Web', value: 62 },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { trackColor: '$missing' }, expectedPath: 'trackColor' }],
  },
  {
    type: 'waffle',
    options: {
      type: 'waffle',
      id: 's',
      data: [
        { name: 'Organic', value: 60 },
        { name: 'Direct', value: 40 },
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [{ style: { emptyColor: '$missing' }, expectedPath: 'emptyColor' }],
  },
  {
    type: 'ohlc',
    options: {
      type: 'ohlc',
      id: 's',
      data: [
        ['Mon', 10, 15, 8, 13],
        ['Tue', 13, 18, 11, 12],
      ],
      animation: false,
    },
    supportsColor: true,
    extraTokenPaths: [
      { style: { risingColor: '$missing' }, expectedPath: 'risingColor' },
      { style: { fallingColor: '$missing' }, expectedPath: 'fallingColor' },
    ],
  },
  {
    type: 'streamgraph',
    options: {
      type: 'streamgraph',
      id: 's',
      data: {
        labels: ['Q1', 'Q2', 'Q3'],
        series: [
          { name: 'A', values: [12, 20, 15] },
          { name: 'B', values: [8, 14, 18] },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'marimekko',
    options: {
      type: 'marimekko',
      id: 's',
      data: [
        {
          name: 'NA',
          segments: [
            { name: 'Pro', value: 40 },
            { name: 'Std', value: 20 },
          ],
        },
        {
          name: 'EU',
          segments: [
            { name: 'Pro', value: 25 },
            { name: 'Std', value: 15 },
          ],
        },
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'contour',
    options: {
      type: 'contour',
      id: 's',
      levels: 5,
      data: [
        [1, 2],
        [2, 3],
        [2.5, 2.5],
        [5, 6],
        [5.5, 5.5],
        [6, 6.2],
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'venn',
    options: {
      type: 'venn',
      id: 's',
      data: [
        { sets: ['A'], value: 30 },
        { sets: ['B'], value: 25 },
        { sets: ['A', 'B'], value: 10 },
      ],
      animation: false,
    },
    supportsColor: true,
  },
  {
    type: 'map',
    options: {
      type: 'map',
      id: 's',
      data: {
        geo: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              id: 'A',
              properties: { name: 'Alpha' },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [-60, 10],
                    [-10, 10],
                    [-10, 50],
                    [-60, 50],
                    [-60, 10],
                  ],
                ],
              },
            },
            {
              type: 'Feature',
              id: 'B',
              properties: { name: 'Beta' },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [10, -30],
                    [60, -30],
                    [60, 20],
                    [10, 20],
                    [10, -30],
                  ],
                ],
              },
            },
          ],
        },
        values: [
          { id: 'A', value: 30 },
          { id: 'B', value: 70 },
        ],
      },
      animation: false,
    },
    supportsColor: true,
  },
];
