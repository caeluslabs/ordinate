import { Chart, type ChartOptions } from '@caelushq/ordinate';
import type { Example, ExampleRow } from '../examples.js';
import { highlight, sourceFor } from '../source.js';
import { icon } from './icons.js';

const views = { Area: 'area', Bar: 'charts', Line: 'line', Pie: 'pie' } as const;
type View = keyof typeof views;
function overview(view: View, dark: boolean): ChartOptions<ExampleRow> {
  const palette = dark
    ? ['#829fff', '#2dd4bf', '#b997ff', '#facc68']
    : ['#3866f6', '#0ca896', '#9263ea', '#f5a33b'];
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
  const direct = { name: 'Direct', data: [32, 48, 42, 68, 59, 77, 66, 81, 61, 73, 68, 94] };
  const search = { name: 'Search', data: [14, 26, 22, 36, 31, 46, 38, 56, 32, 44, 41, 62] };
  const style = { strokeWidth: 2.6 };
  const area = view === 'Area' ? { style: { opacity: 0.14 } } : false;
  return {
    labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    palette: palette.slice(0, 2),
    axes: { y: { min: 0, max: 100, grid: { style: { lineDash: [4, 4] } } } },
    tooltip: { trigger: 'axis' },
    aria: { description: 'Monthly visits by source, in thousands.' },
    series:
      view === 'Bar'
        ? [
            { type: 'bar', ...direct, style: { borderRadius: 4 } },
            { type: 'bar', ...search, style: { borderRadius: 4 } },
          ]
        : [
            { type: 'line', ...direct, smooth: true, area, style },
            { type: 'line', ...search, smooth: true, area, style },
          ],
  };
}

function copyButton(value: string) {
  const button = document.createElement('button');
  button.className = 'copy';
  button.ariaLabel = 'Copy code';
  button.title = 'Copy code';
  button.innerHTML = icon('copy');
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(value);
      button.innerHTML = icon('check') + 'Copied';
    } catch {
      button.textContent = 'Select and copy manually';
    }
    button.ariaLabel = button.textContent;
    window.setTimeout(() => {
      button.innerHTML = icon('copy');
      button.ariaLabel = 'Copy code';
    }, 1800);
  };
  return button;
}

const labels: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'React · TSX',
  js: 'JavaScript',
  html: 'HTML',
  sh: 'Terminal',
};
export function formatBlock(pre: HTMLElement) {
  const code = pre.querySelector('code')!;
  const text = code.textContent!.trimEnd();
  const lang = code.className.slice('language-'.length);
  const box = document.createElement('div');
  box.className = 'snippet';
  const header = document.createElement('div');
  header.className = 'tools';
  pre.replaceWith(box);
  box.append(header, pre);
  const install = /^npm install (@caelushq\/ordinate(?:@\d+\.\d+\.\d+)?)$/.exec(text);
  if (lang === 'sh' && install) {
    const commands = { npm: 'npm install', pnpm: 'pnpm add', yarn: 'yarn add', bun: 'bun add' };
    for (const [name, cmd] of Object.entries(commands)) {
      const tab = document.createElement('button');
      tab.textContent = name;
      header.append(tab);
      tab.onclick = () => {
        for (const item of header.querySelectorAll('button'))
          item.ariaPressed = String(item === tab);
        code.textContent = cmd + ' ' + install[1];
        header.querySelector('.copy')?.remove();
        header.append(copyButton(code.textContent));
      };
    }
    header.querySelector('button')!.click();
    box.classList.add('install');
  } else {
    header.append(labels[lang] ?? lang, copyButton(text));
    highlight(code, text);
  }
  pre.tabIndex = 0;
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
    toolbar.innerHTML = `<a href="./?example=${example.slug}">Open in playground ${icon('external')}</a>`;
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
