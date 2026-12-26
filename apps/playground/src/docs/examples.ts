import { Chart, type ChartOptions } from '@caelushq/ordinate';
import type { Example, ExampleRow } from '../examples.js';
import { examples } from '../examples.js';
import { map } from '@caelushq/ordinate/geo';
import { formatBlock } from './blocks.js';
import { sourceFor } from '../source.js';
import { icon } from './icons.js';

const views = { Area: 'area', Bar: 'charts', Line: 'line', Pie: 'pie' } as const;
type View = keyof typeof views;
// Interpolate between six-day samples for the live traffic plot.
function visits(weekly: number[]) {
  return Array.from({ length: (weekly.length - 1) * 6 + 1 }, (_, i) => {
    const index = Math.floor(i / 6);
    const from = weekly[index]!;
    const to = weekly[index + 1] ?? from;
    const t = (1 - Math.cos(((i % 6) * Math.PI) / 6)) / 2;
    return [
      Date.UTC(2026, 0, 1) + i * 86400000,
      Math.round((from + t * (to - from)) * 100),
    ] as const;
  });
}

function overview(view: View, dark: boolean): ChartOptions<ExampleRow> {
  const palette = dark
    ? ['#829fff', '#2dd4bf', '#b997ff', '#facc68']
    : ['#4354ff', '#00ac95', '#a17afe', '#f5a33b'];
  if (view === 'Pie')
    return {
      type: 'pie',
      innerRadius: '58%',
      palette,
      style: { borderRadius: 5 },
      data: [
        { name: 'Direct', value: 46 },
        { name: 'Search', value: 31 },
        { name: 'Social', value: 15 },
        { name: 'Other', value: 8 },
      ],
    };
  const y = {
    min: 0,
    max: 10000,
    format: { notation: 'compact' as const },
    grid: { style: { lineDash: [3, 4] } },
  };
  const tooltip = { trigger: 'axis' as const };
  if (view === 'Bar')
    return {
      labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      axes: { y },
      tooltip,
      palette,
      axisPointer: 'x',
      series: [
        {
          type: 'bar',
          name: 'Direct',
          data: [3200, 4800, 4200, 6800, 5900, 7700, 6600, 8100, 6100, 7300, 6800, 9400],
          style: { borderRadius: 4 },
        },
        {
          type: 'bar',
          name: 'Search',
          data: [1400, 2600, 2200, 3600, 3100, 4600, 3800, 5600, 3200, 4400, 4100, 6200],
          style: { borderRadius: 4 },
        },
      ],
    };
  const style = { strokeWidth: 2.4 };
  const area = view === 'Area' ? { style: { opacity: 0.11 } } : false;
  return {
    palette,
    locale: 'en-US',
    axes: {
      x: { type: 'time', format: { date: { month: 'short', day: 'numeric', timeZone: 'UTC' } } },
      y,
    },
    axisPointer: 'x',
    tooltip,
    aria: { description: 'Daily visits by source from January to June.' },
    series: [
      {
        type: 'line',
        name: 'Direct',
        smooth: true,
        area,
        style,
        data: visits([
          26, 40, 35, 43, 36, 28, 34, 57, 51, 68, 64, 42, 38, 48, 45, 60, 73, 69, 86, 60, 51, 57,
          45, 54, 71, 68, 77, 64, 85, 93, 79,
        ]),
      },
      {
        type: 'line',
        name: 'Search',
        smooth: true,
        area,
        style,
        data: visits([
          14, 21, 18, 28, 24, 19, 25, 33, 29, 37, 33, 26, 23, 35, 29, 31, 42, 58, 49, 37, 26, 31,
          23, 29, 41, 38, 51, 47, 60, 55, 68,
        ]),
      },
    ],
  };
}

export function mountDemo(panel: HTMLElement, example?: Example) {
  const toolbar = document.createElement('div');
  toolbar.className = 'tools';
  const stage = document.createElement('div');
  stage.className = 'stage';
  const source = document.createElement('div');
  const toggle = document.createElement('button');
  toggle.className = 'switch';
  panel.append(toolbar, stage, source);
  let chart: Chart<ExampleRow, string> | undefined;
  let view: View = 'Area';
  let showingCode = false;
  function render() {
    chart?.dispose();
    chart = undefined;
    const dark = document.documentElement.dataset['theme'] === 'dark';
    const options = example?.options() ?? overview(view, dark);
    if (dark) {
      options.theme = 'dark';
      // The gallery's fixed whisker color is the dark theme's background.
      for (const series of options.series ?? []) {
        if (series.type === 'errorBar') {
          series.color = '$text';
          series.style = { ...series.style, stroke: '$text' };
        }
      }
    }
    toggle.innerHTML = showingCode ? icon('charts') + 'Preview' : icon('code') + 'Code';
    stage.hidden = showingCode;
    source.hidden = !showingCode;
    if (showingCode) {
      source.innerHTML = '<pre><code class="language-js"></code></pre>';
      source.querySelector('code')!.textContent = sourceFor(options);
      formatBlock(source.querySelector('pre')!);
      return;
    }
    chart = options.series
      ? new Chart<ExampleRow, string>(stage, options)
      : new Chart<ExampleRow, string>(stage, options);
  }
  if (example) {
    toolbar.innerHTML = `<a href="/?example=${example.slug}">Open in playground ${icon('external')}</a>`;
  } else {
    for (const [name, symbol] of Object.entries(views)) {
      const button = document.createElement('button');
      button.innerHTML = icon(symbol) + name;
      button.ariaPressed = String(name === view);
      button.onclick = () => {
        for (const b of toolbar.querySelectorAll('[aria-pressed]'))
          b.ariaPressed = String(b === button);
        view = name as View;
        render();
      };
      toolbar.append(button);
    }
  }
  toggle.onclick = () => {
    showingCode = !showingCode;
    render();
  };
  toolbar.append(toggle);
  render();
  return { render, dispose: () => chart?.dispose() };
}

export function start(panel: HTMLElement) {
  const slug = panel.dataset['example'];
  const example = slug ? examples.find((entry) => entry.slug === slug) : undefined;
  if (slug && !example) throw new Error('Unknown gallery example ' + slug);
  Chart.use(map);
  const preview = mountDemo(panel, example);
  const observer = new MutationObserver(preview.render);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
}
