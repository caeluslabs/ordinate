import { Chart, defineOptions, token, type ChartOptions } from '@caelushq/ordinate';

const WIDTH = 440;
const HEIGHT = 280;
const dark = window.matchMedia('(prefers-color-scheme: dark)');
const currentTheme = (): 'light' | 'dark' => (dark.matches ? 'dark' : 'light');

const grid = document.getElementById('grid') as HTMLElement;
const readout = document.getElementById('readout') as HTMLElement;
const toggleAllBtn = document.getElementById('toggle-all-view') as HTMLButtonElement | null;

interface DemoCard {
  readonly slug: string;
  readonly heading: string;
  readonly options: () => ChartOptions<never, string, string>;
  readonly extras?: (chart: Chart<never, string, string>, row: HTMLElement) => void;
}

const sales = [
  { month: 'Jan', revenue: 100, margin: 0.4 },
  { month: 'Feb', revenue: 200, margin: 0.32 },
  { month: 'Mar', revenue: 150, margin: 0.37 },
  { month: 'Apr', revenue: 240, margin: 0.44 },
  { month: 'May', revenue: 187, margin: 0.35 },
  { month: 'Jun', revenue: 260, margin: 0.48 },
];

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const demos: DemoCard[] = [
  {
    slug: 'line-area',
    heading: 'End-to-end Line + Area (shorthand)',
    options: () =>
      ({
        title: 'Monthly active users',
        subtitle: 'Smooth monotone cubic with area fill',
        type: 'line',
        id: 'mau',
        labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
        data: [120, 210, 175, 260, 230, 310],
        smooth: true,
        area: true,
        color: token('accent-1'),
        theme: currentTheme(),
      }) as unknown as ChartOptions<never, string, string>,
    extras: (chart, row) => {
      const modes = ['smooth', 'step', 'linear'] as const;
      let idx = 0;
      const curveBtn = document.createElement('button');
      curveBtn.dataset['action'] = 'curve';
      curveBtn.textContent = 'Curve: smooth';
      curveBtn.addEventListener('click', () => {
        idx = (idx + 1) % modes.length;
        const m = modes[idx]!;
        curveBtn.textContent = `Curve: ${m}`;
        if (m === 'smooth') chart.update({ series: [{ id: 'mau', smooth: true, step: null }] });
        else if (m === 'step')
          chart.update({ series: [{ id: 'mau', smooth: null, step: 'after' }] });
        else chart.update({ series: [{ id: 'mau', smooth: false, step: null }] });
      });

      const dataBtn = document.createElement('button');
      dataBtn.textContent = 'Randomize data';
      dataBtn.addEventListener('click', () => {
        const next = Array.from({ length: 6 }, () => Math.round(60 + Math.random() * 260));
        chart.update({ data: next });
      });

      row.prepend(curveBtn, dataBtn);
    },
  },
  {
    slug: 'dual-axis-performance',
    heading: 'Dual-Axis Business Performance (canonical)',
    options: () =>
      defineOptions({
        title: 'Business performance',
        subtitle: 'Bar (left axis) + smooth line (right axis)',
        data: sales,
        dataKey: 'month',
        series: [
          {
            id: 'revenue',
            name: 'Revenue ($k)',
            type: 'bar',
            encode: { x: 'month', y: 'revenue' },
            color: token('accent-1'),
            style: { borderRadius: 4 },
          },
          {
            id: 'margin',
            name: 'Margin',
            type: 'line',
            encode: { x: 'month', y: 'margin' },
            axis: { y: 'y2' },
            color: token('accent-2'),
            smooth: true,
          },
        ],
        axes: {
          y: { min: 0, title: 'Revenue ($k)' },
          y2: { position: 'right', title: 'Margin', format: { style: 'percent' } },
        },
        theme: currentTheme(),
      }) as unknown as ChartOptions<never, string, string>,
  },
  {
    slug: 'grouped-bars',
    heading: 'Grouped Bars (automatic dodge + selection & states)',
    options: () =>
      ({
        title: 'Quarterly comparison',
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
              hover: { borderRadius: 12, opacity: 1, stroke: token('text'), strokeWidth: 1.5 },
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
              hover: { opacity: 1, stroke: token('text'), strokeWidth: 1.5 },
              dimmed: { opacity: 0.35 },
            },
          },
        ],
        theme: currentTheme(),
      }) as unknown as ChartOptions<never, string, string>,
  },
  {
    slug: 'donut-devices',
    heading: 'Donut Chart (polar arc + single selection)',
    options: () =>
      ({
        title: 'Traffic by device',
        type: 'pie',
        id: 'devices',
        innerRadius: '58%',
        interaction: { hover: true, selection: 'single' },
        aria: { keyboard: true, dataTable: true },
        data: [
          { name: 'Desktop', value: 48 },
          { name: 'Mobile', value: 36 },
          { name: 'Tablet', value: 16 },
        ],
        theme: currentTheme(),
      }) as unknown as ChartOptions<never, string, string>,
  },
  {
    slug: 'stacked-areas',
    heading: 'Dense Stacked Areas (shared boundaries)',
    options: () =>
      ({
        animation: false,
        series: [
          {
            id: 'lower',
            type: 'line',
            stack: 'total',
            data: Array.from({ length: 2000 }, (_, i) => [i, 40 + Math.sin(i * 0.19) * 20]),
            color: '#2563eb',
            area: true,
          },
          {
            id: 'upper',
            type: 'line',
            stack: 'total',
            data: Array.from({ length: 2000 }, (_, i) => [i, 40 + Math.cos(i * 0.31) * 30]),
            color: '#f97316',
            area: true,
          },
        ],
        theme: currentTheme(),
      }) as unknown as ChartOptions<never, string, string>,
  },
  {
    slug: 'isolated-points',
    heading: 'Dense Line (isolated valid points)',
    options: () =>
      ({
        type: 'line',
        id: 'isolated',
        animation: false,
        axes: { y: { min: 0, max: 100 } },
        color: '#2563eb',
        aria: { keyboard: true },
        interaction: { selection: 'single' },
        data: Array.from({ length: 1000 }, (_, i) => [
          i,
          i === 1 || i === 498 || i === 500 || i === 998
            ? null
            : i === 0 || i === 499 || i === 999
              ? 90
              : 30 + Math.sin(i / 10) * 10,
        ]),
        theme: currentTheme(),
      }) as unknown as ChartOptions<never, string, string>,
  },
  {
    slug: 'time-bounds',
    heading: 'Time Axis (explicit epoch bounds)',
    options: () => {
      const min = Date.UTC(2026, 0, 1, 2, 17);
      const max = Date.UTC(2026, 0, 3, 16, 49);
      return {
        type: 'line',
        id: 'time',
        animation: false,
        color: '#2563eb',
        locale: 'en-US',
        axes: {
          x: { type: 'time', min, max, format: { date: { timeZone: 'UTC', day: 'numeric' } } },
        },
        data: [
          [new Date(min), 10],
          [new Date((min + max) / 2), 20],
          [new Date(max), 30],
        ],
        theme: currentTheme(),
      } as unknown as ChartOptions<never, string, string>;
    },
  },
];

const cards: Array<{
  chart: Chart<never, string, string>;
  setSvgMode: (showSvg: boolean) => Promise<void>;
}> = [];

for (const demo of demos) {
  const card = document.createElement('section');
  card.className = 'card';
  card.innerHTML = `
    <h2>${demo.heading}</h2>
    <div class="stage"><div class="stage-frame"></div></div>
    <div class="row">
      <button data-action="view">Show SVG</button>
      <button data-action="svg">Download SVG</button>
      <button data-action="png">Download PNG</button>
      <select data-role="scale" aria-label="PNG resolution scale">
        <option value="2">2× (${WIDTH * 2}×${HEIGHT * 2})</option>
        <option value="4" selected>4× (${WIDTH * 4}×${HEIGHT * 4})</option>
        <option value="6">6× (${WIDTH * 6}×${HEIGHT * 6})</option>
      </select>
    </div>`;
  grid.append(card);

  const frame = card.querySelector<HTMLElement>('.stage-frame')!;
  const row = card.querySelector<HTMLElement>('.row')!;
  const viewBtn = card.querySelector<HTMLButtonElement>('[data-action="view"]')!;
  const scaleSelect = card.querySelector<HTMLSelectElement>('[data-role="scale"]')!;

  const chartHost = document.createElement('div');
  chartHost.className = 'stage-layer';
  const svgHost = document.createElement('div');
  svgHost.className = 'stage-layer';
  svgHost.hidden = true;
  frame.append(chartHost, svgHost);

  const chart = new Chart(chartHost, demo.options() as never, {
    renderer: 'canvas',
    width: WIDTH,
    height: HEIGHT,
  }) as unknown as Chart<never, string, string>;

  const syncSvg = async (): Promise<void> => {
    if (!svgHost.hidden) svgHost.innerHTML = await chart.export('svg');
  };

  const setSvgMode = async (showSvg: boolean): Promise<void> => {
    if (showSvg) svgHost.innerHTML = await chart.export('svg');
    svgHost.hidden = !showSvg;
    chartHost.hidden = showSvg;
    viewBtn.textContent = showSvg ? 'Show Canvas' : 'Show SVG';
  };

  chart.on('rendered', ({ revision }) => {
    card.dataset['renderedRevision'] = String(revision);
    void syncSvg();
  });
  chart.on('pointerenter', (e) => {
    chartHost.style.cursor = 'pointer';
    readout.textContent = `Hover: series=${e.seriesId}, index=${e.dataIndex}, key=${String(e.key)}, value=${String(e.value)}`;
  });
  chart.on('pointerleave', () => {
    chartHost.style.cursor = 'default';
    readout.textContent = '';
  });
  chart.on('click', (e) => {
    readout.textContent = `Clicked: series=${e.seriesId}, key=${String(e.key)}, value=${String(e.value)}`;
  });

  demo.extras?.(chart, row);
  cards.push({ chart, setSvgMode });

  card.addEventListener('click', async (event) => {
    const action = (event.target as HTMLElement).dataset['action'];
    if (action === 'view') {
      await setSvgMode(svgHost.hidden);
    }
    if (action === 'svg') {
      try {
        const markup = await chart.export('svg');
        downloadBlob(
          new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }),
          `${demo.slug}.svg`,
        );
      } catch (err) {
        readout.textContent = err instanceof Error ? err.message : String(err);
      }
    }
    if (action === 'png') {
      try {
        const scale = Number(scaleSelect.value) || 4;
        const blob = await chart.export('png', { scale });
        downloadBlob(blob, `${demo.slug}-${scale}x.png`);
      } catch (err) {
        readout.textContent = err instanceof Error ? err.message : String(err);
      }
    }
  });
}

let allSvg = false;
toggleAllBtn?.addEventListener('click', async () => {
  allSvg = !allSvg;
  toggleAllBtn.textContent = allSvg ? 'View all Canvas' : 'View all SVG';
  await Promise.all(cards.map((c) => c.setSvgMode(allSvg)));
});

dark.addEventListener('change', () => {
  const theme = currentTheme();
  for (const { chart } of cards) chart.update({ theme });
});
