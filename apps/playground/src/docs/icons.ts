const paths = {
  menu: 'M3 5h18M3 12h18M3 19h18',
  close: 'm6 6 12 12M6 18 18 6',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  external: 'M6 18 18 6M7 6h11v11',
  moon: 'M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  chevron: 'm9 6 6 6-6 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  check: 'm4 12 5 5L20 6',
  pencil: 'm4 16 13-13 4 4-13 13-5 1Zm10-10 4 4',
  message: 'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-6 4V5a1 1 0 0 1 1-1Z',
  introduction: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  installation: 'm3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',
  charts: 'M3 20h18M5 16v-5h3v5m3 0V4h3v12m3 0V8h3v8',
  typescript: 'M3 3h18v18H3zM6 10h5m-2.5 0v7M18 11q-1-2-3-1t1 3.5q3 1 1.5 3T14 16',
  data: 'M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0',
  axes: 'M4 3v17h17M4 7h3M4 13h3M11 17v3M17 17v3',
  styling: 'M12 21a9 9 0 1 1 9-9q0 4-4 4h-3q-2 0-1 2t-1 3ZM7 12h.5M9 8h.5m4-1h.5m3 3h.5',
  interactions: 'm4 3 6 17 2.5-7.5L20 10ZM14 14l6 6',
  zoom: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5M7 10.5h7m-3.5-3.5v7',
  streaming: 'M2 12h5l3-9 4 18 3-9h5',
  accessibility: 'M14 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM3 8q9 3 18 0m-9 2v4l-5 7m5-7 5 7',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  renderers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  react:
    'M2 12a10 4 0 1 0 20 0 10 4 0 1 0-20 0Zm5-8.66a4 10-30 1 0 10 17.32 4 10-30 1 0-10-17.32Zm10 0A4 10 30 1 0 7 20.66 4 10 30 1 0 17 3.34ZM11.5 12h1',
  server: 'M3 4h18v6H3zM3 14h18v6H3zM7 7h1m-1 10h1',
  chart: 'M9 3H7q-2 0-2 2v5l-2 2 2 2v5q0 2 2 2h2M15 3h2q2 0 2 2v5l2 2-2 2v5q0 2-2 2h-2',
  options: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  events: 'm14 2-10 12h7l-1 8 10-12h-7z',
  errors: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v6m0 3v.5',
  code: 'm7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  area: 'M3 6v14h18M6 16v-4l4-5 4 4 6-7v12Z',
  line: 'M2 17 9 9l4 4 8-9',
  pie: 'M10 3a9 9 0 1 0 11 11H10zM14 2a9 9 0 0 1 8 8h-8z',
};

export type Icon = keyof typeof paths;
export function icon(name: Icon): string {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
