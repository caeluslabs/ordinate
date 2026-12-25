import type { SeriesOption } from '@caelushq/ordinate';

type Series = SeriesOption<never>['type'];
const dot = (x: number, y: number, r = 2) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const tiles = (start: number, count: number) =>
  Array.from({ length: count }, (_, n) => {
    const i = start + n;
    return `M${5 + (i % 6) * 8} ${4 + Math.floor(i / 6) * 8}h6v6h-6Z`;
  }).join('');

// Two colors and an optional line layer keep these diagrams legible at sidebar scale.
const shapes: Record<Series, [string, string?, string?]> = {
  bar: ['M3 16h9v19H3zM29 10h9v25h-9z', 'M16 3h9v32h-9zM42 21h9v14h-9z'],
  line: ['', '', 'M2 32L13 14 24 21 38 6 46 15 54 3'],
  dumbbell: [
    dot(11, 6, 3) + dot(4, 19, 3) + dot(22, 32, 3),
    dot(41, 6, 3) + dot(28, 19, 3) + dot(51, 32, 3),
    'M11 6H41M4 19H28M22 32H51',
  ],
  bullet: ['M2 5h35v9H2zM2 23h48v9H2z', '', 'M43 2v15M30 20v15'],
  waterfall: ['M3 17h9v18H3zM16 3h9v13h-9zM42 12h9v23h-9z', 'M29 3h9v8h-9z'],
  radar: [
    'M28 2 45 19 34 31 12 35 17 13Z',
    'M28 12 49 9 41 34 25 25 4 11Z',
    'M28 2 50 13 42 35H14L6 13Z',
  ],
  parallel: [
    '',
    '',
    'M5 2v34M20 2v34M35 2v34M50 2v34M5 5l15 17 15-11 15 22M5 32l15-21 15 17 15-20',
  ],
  scatter: [
    dot(4, 28) +
      dot(9, 34) +
      dot(14, 23, 3) +
      dot(24, 28) +
      dot(29, 16) +
      dot(39, 18, 3) +
      dot(47, 11) +
      dot(51, 3),
    dot(11, 14) + dot(22, 19) + dot(25, 11, 3) + dot(37, 4) + dot(43, 9) + dot(48, 22),
  ],
  histogram: [
    'M1 30h6v5H1zM9 18h6v17H9zM17 10h6v25h-6zM25 3h6v32h-6z',
    'M33 14h6v21h-6zM41 20h6v15h-6zM49 28h6v7h-6z',
  ],
  boxplot: [
    'M4 12h11v15H4zM40 17h11v13H40z',
    'M22 6h11v16H22z',
    'M9 4V34M27 2V28M45 10V36M4 19h11M22 12h11M40 23h11',
  ],
  violin: [
    'M14 1C12 16-6 32 14 36C34 32 16 16 14 1M43 1Q23 19 43 36Q62 19 43 1',
    'M28 2C9 22 26 14 28 36C30 14 46 22 28 2',
  ],
  density: ['M1 34C12 32 10 4 22 4S31 33 54 34Z', 'M4 34C25 34 23 12 36 12S42 33 54 34Z'],
  hexbin: [
    'M21 5l7 4v8l-7 4-7-4V9ZM37 5l7 4v8l-7 4-7-4V9ZM29 19l7 4v8l-7 4-7-4v-8Z',
    'M13 19l7 4v8l-7 4-7-4v-8ZM45 19l7 4v8l-7 4-7-4v-8Z',
  ],
  contour: [
    dot(20, 23, 13) + dot(37, 14, 12),
    dot(20, 23, 8) + dot(37, 14, 7),
    dot(20, 23, 3) + dot(37, 14, 2),
  ],
  heatmap: [tiles(0, 24), tiles(1, 3) + tiles(7, 2) + tiles(15, 2) + tiles(20, 4)],
  pie: ['M27 2a17 17 0 1 0 18 18H27Z', 'M29 2v16h16A16 16 0 0 0 29 2'],
  funnel: ['M1 4h54l-9 10H10zM18 26h20l-7 9h-6z', 'M11 16h34l-6 8H17Z'],
  waffle: [tiles(0, 16), tiles(16, 8)],
  marimekko: [
    'M2 2h24v12H2zM28 2h10v23H28zM40 2h14v7H40z',
    'M2 16h24v20H2zM28 27h10v9H28zM40 11h14v25H40z',
  ],
  venn: [dot(18, 19, 16), dot(37, 19, 14)],
  gauge: [
    'M3 30A25 25 0 0 1 40 8l-4 6a18 18 0 0 0-26 16Z',
    'M42 9q11 8 11 21h-7q0-11-8-16Z',
    'M28 30l14-15' + dot(28, 30, 2),
  ],
  polarBar: [
    'M27 18V1a17 17 0 0 0-17 17Z M29 20v15q15-2 15-15Z',
    'M29 18h11Q40 7 29 7Z M27 20H8q3 15 19 17Z',
  ],
  radialBar: [
    'M27 1a18 18 0 1 1-18 18h5A13 13 0 1 0 27 6Z',
    'M27 8a11 11 0 0 1 0 22v-5a6 6 0 0 0 0-12Z',
  ],
  rangeBar: ['M3 19h9v16H3zM29 7h9v16h-9z', 'M16 12h9v14h-9zM42 3h9v12h-9z'],
  rangeArea: ['M2 21 16 7 36 13 54 2V20L36 31 16 25 2 36Z', '', 'M2 29 16 15 36 22 54 11'],
  errorBar: [
    'M4 20h11v15H4zM22 9h11v26H22zM40 15h11v20H40z',
    '',
    'M9 12v15m-3-15h6m-6 15h6M27 3v13m-3-13h6m-6 13h6M45 8v14m-3-14h6m-6 14h6',
  ],
  candlestick: ['M5 12h9v15H5zM40 8h9v16h-9z', 'M23 7h9v13h-9z', 'M9 5v28M27 1v24M44 3v28'],
  ohlc: ['', '', 'M9 10v25M3 30h6v-14h6M27 3v26M21 12h6v9h6M45 7v28M39 24h6v-11h6'],
  calendar: [
    tiles(0, 7) + tiles(10, 6) + tiles(18, 5),
    tiles(3, 1) + tiles(10, 2) + tiles(14, 1) + tiles(19, 2),
  ],
  gantt: ['M1 3h25v8H1zM22 26h18v8H22z', 'M15 15h30v8H15zM43 26h12v8H43z'],
  timeline: [dot(7, 9, 4) + dot(44, 6, 4), dot(24, 30, 4), 'M2 18h52M7 18V9M24 18v12M44 18V6'],
  streamgraph: [
    'M1 24Q10-5 27 8T55 6V18Q41 31 27 20T1 24Z',
    'M1 26Q13 10 27 22T55 20V30Q44 41 27 32T1 26Z',
  ],
  treemap: ['M2 3h29v32H2zM33 24h21v11H33z', 'M33 3h21v19H33z'],
  sunburst: [
    dot(28, 19, 10),
    'M28 1a18 18 0 1 0 18 18h-6A12 12 0 1 1 28 7ZM30 1V7q9 1 10 10h6Q45 3 30 1',
  ],
  tree: [dot(28, 5, 4) + dot(6, 32, 4) + dot(50, 32, 4), dot(28, 32, 4), 'M28 5v27M6 32V18h44v14'],
  pack: [dot(22, 15, 9) + dot(35, 26, 6), dot(37, 12, 5) + dot(23, 29, 4), dot(28, 19, 18)],
  icicle: [
    'M1 2h54v10H1zM1 26h15v10H1zM18 26h17v10H18zM37 26h18v10H37z',
    'M1 14h34v10H1zM37 14h18v10H37z',
  ],
  sankey: [
    'M2 2C28 2 28 18 54 18V33C28 33 28 17 2 17Z',
    'M2 26C28 26 28 2 54 2V11C28 11 28 35 2 35Z',
  ],
  network: [
    dot(8, 12, 5) + dot(48, 8, 4) + dot(41, 32, 5),
    dot(29, 18, 7) + dot(15, 31, 4),
    'M8 12 29 18 48 8 41 32 29 18 15 31Z',
  ],
  chord: [
    dot(28, 19, 17),
    'M12 14Q28 24 35 3L44 14Q34 12 30 36ZM15 30Q31 16 42 29L29 34Z',
    dot(28, 19, 17),
  ],
  map: [
    'M2 8 13 3 23 10 16 17 23 24 17 36 12 21Z',
    'M27 9 39 3 54 8 48 20 39 17 33 30 26 18 32 14Z',
  ],
};

export function thumbnail(type: Series) {
  const [primary, secondary = '', line = ''] = shapes[type];
  return `<svg class="mini" aria-hidden="true" viewBox="0 0 56 38">
    <path d="${line}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${primary}" fill="currentColor" fill-opacity=".8"/>
    <path d="${secondary}" fill="var(--aqua)" fill-opacity=".82"/>
  </svg>`;
}
