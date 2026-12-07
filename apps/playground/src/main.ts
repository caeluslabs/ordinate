import { Chart, defineOptions, token, type ChartOptions } from 'ordinate/internal';

const WIDTH = 440;
const HEIGHT = 280;
const dark = window.matchMedia('(prefers-color-scheme: dark)');
const currentTheme = (): 'light' | 'dark' => (dark.matches ? 'dark' : 'light');

const grid = document.getElementById('grid') as HTMLElement;
const readout = document.getElementById('readout') as HTMLElement;

interface DemoCard {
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

const demos: DemoCard[] = [
  {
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
      const modes = ['monotone', 'step', 'linear'] as const;
      let idx = 0;
      const curveBtn = document.createElement('button');
      curveBtn.textContent = 'Curve: smooth';
      curveBtn.addEventListener('click', () => {
        idx = (idx + 1) % modes.length;
        const m = modes[idx]!;
        curveBtn.textContent = `Curve: ${m}`;
        if (m === 'monotone') chart.update({ series: [{ id: 'mau', smooth: true, step: null }] });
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
          y: { min: 0 },
          y2: { position: 'right', format: { style: 'percent' } },
        },
        theme: currentTheme(),
      }) as unknown as ChartOptions<never, string, string>,
  },
  {
    heading: 'Grouped Bars (automatic dodge)',
    options: () =>
      ({
        title: 'Quarterly comparison',
        labels: ['Q1', 'Q2', 'Q3', 'Q4'],
        series: [
          {
            id: 'y2025',
            name: '2025',
            type: 'bar',
            data: [85, 110, 96, 140],
            style: { borderRadius: 4 },
          },
          {
            id: 'y2026',
            name: '2026',
            type: 'bar',
            data: [105, 132, 128, 175],
            style: { borderRadius: 4 },
          },
        ],
        theme: currentTheme(),
      }) as unknown as ChartOptions<never, string, string>,
  },
  {
    heading: 'Donut Chart (polar arc composition)',
    options: () =>
      ({
        title: 'Traffic by device',
        type: 'pie',
        id: 'devices',
        innerRadius: '58%',
        data: [
          { name: 'Desktop', value: 48 },
          { name: 'Mobile', value: 36 },
          { name: 'Tablet', value: 16 },
        ],
        theme: currentTheme(),
      }) as unknown as ChartOptions<never, string, string>,
  },
];

const charts: Array<{ chart: Chart<never, string, string>; syncSvg: () => Promise<void> }> = [];

for (const demo of demos) {
  const card = document.createElement('section');
  card.className = 'card';
  card.innerHTML = `
    <h2>${demo.heading}</h2>
    <div class="stage"></div>
    <div class="row">
      <button data-action="view">Show SVG</button>
      <button data-action="png">Download PNG</button>
    </div>`;
  grid.append(card);

  const stage = card.querySelector<HTMLElement>('.stage')!;
  const row = card.querySelector<HTMLElement>('.row')!;
  const chartHost = document.createElement('div');
  const svgHost = document.createElement('div');
  svgHost.hidden = true;
  stage.append(chartHost, svgHost);

  const chart = new Chart(chartHost, demo.options() as never, {
    renderer: 'canvas',
    width: WIDTH,
    height: HEIGHT,
  }) as unknown as Chart<never, string, string>;

  const syncSvg = async (): Promise<void> => {
    if (!svgHost.hidden) svgHost.innerHTML = await chart.export('svg');
  };

  chart.on('rendered', () => {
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
  charts.push({ chart, syncSvg });

  card.addEventListener('click', async (event) => {
    const btn = event.target as HTMLElement;
    const action = btn.dataset['action'];
    if (action === 'view') {
      const showSvg = svgHost.hidden;
      if (showSvg) svgHost.innerHTML = await chart.export('svg');
      svgHost.hidden = !showSvg;
      chartHost.hidden = showSvg;
      btn.textContent = showSvg ? 'Show Canvas' : 'Show SVG';
    }
    if (action === 'png') {
      try {
        const blob = await chart.export('png', { scale: 2 });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'ordinate-chart.png';
        link.click();
        URL.revokeObjectURL(link.href);
      } catch (err) {
        readout.textContent = err instanceof Error ? err.message : String(err);
      }
    }
  });
}

dark.addEventListener('change', () => {
  const theme = currentTheme();
  for (const { chart } of charts) chart.update({ theme });
});
