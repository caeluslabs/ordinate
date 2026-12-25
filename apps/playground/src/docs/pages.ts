/// <reference types="vite/client" />
import type { SeriesOption } from '@caelushq/ordinate';
import type { Example } from '../examples.js';
import { examples } from '../examples.js';
import { icon } from './icons.js';
import { archived, releaseChapters, version } from './releases.js';
import { thumbnail } from './thumbnails.js';

const articles = import.meta.glob<string>('../../../../docs/handbook/*.md', {
  eager: true,
  import: 'default',
});

const groups = [
  ['Getting started', ['introduction', 'installation', 'typescript', 'charts']],
  [
    'Guides',
    ['data', 'axes', 'styling', 'interactions', 'zoom', 'streaming', 'accessibility', 'export'],
  ],
  ['Integrations', ['renderers', 'react', 'server']],
  ['API reference', ['chart', 'options', 'events', 'errors']],
] as const;

// Keep the guide tied to the public union and the editor's runnable examples.
const demos = {
  bar: 'basic-bars',
  line: 'basic-line',
  pie: 'donut-devices',
  scatter: 'basic-scatter',
  radar: 'radar',
  heatmap: 'heatmap',
  histogram: 'histogram',
  rangeBar: 'range-bar',
  rangeArea: 'range-area',
  candlestick: 'candlestick',
  waterfall: 'waterfall',
  boxplot: 'boxplot',
  gauge: 'gauge',
  treemap: 'treemap',
  sunburst: 'sunburst',
  sankey: 'sankey',
  funnel: 'funnel',
  polarBar: 'polar-bar',
  bullet: 'bullet-kpis',
  calendar: 'calendar-heatmap',
  gantt: 'gantt-roadmap',
  errorBar: 'error-bars',
  tree: 'tree-diagram',
  map: 'choropleth-map',
  violin: 'violin-distributions',
  density: 'density-curves',
  dumbbell: 'dumbbell-comparison',
  parallel: 'parallel-coordinates',
  hexbin: 'hexbin-density',
  network: 'network-graph',
  chord: 'chord-diagram',
  pack: 'circle-packing',
  icicle: 'icicle-chart',
  timeline: 'product-timeline',
  radialBar: 'radial-bar',
  waffle: 'waffle-share',
  ohlc: 'ohlc-bars',
  streamgraph: 'streamgraph-traffic',
  marimekko: 'marimekko-market',
  contour: 'contour-density',
  venn: 'venn-overlap',
} satisfies Record<SeriesOption<never>['type'], string>;

export interface Page {
  id: string;
  title: string;
  group: string;
  file: string;
  html: string;
  example?: Example;
}

export const pages: Page[] = [];
export const seriesPages: Page[] = [];
export const searchIndex: { title: string; section: string; href: string; text: string }[] = [];

function slug(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .replaceAll(' ', '-');
}

// On GitHub the catalog is a single guide. Give each series its own preview and URL here.
function splitCatalog(article: HTMLElement) {
  const types = Object.keys(demos) as (keyof typeof demos)[];
  for (const group of article.querySelectorAll('h2')) {
    const list = document.createElement('div');
    list.className = 'catalog';
    while (group.nextElementSibling?.matches('h3')) {
      const title = group.nextElementSibling.textContent!;
      const id = 'charts/' + slug(title);
      const type = types.find(
        (key) => key.toLowerCase() === title.toLowerCase().replaceAll(' ', ''),
      );
      const example = type && examples.find(({ slug }) => slug === demos[type]);
      if (!type || !example) throw new Error('No example for ' + title);
      group.nextElementSibling.remove();
      const intro = group.nextElementSibling!;
      const details = document.createElement('div');
      details.innerHTML = `<h1>${title}</h1>${intro.outerHTML}<h2>Example</h2><div class="demo"></div><h2>Data and options</h2>`;
      intro.remove();
      while (group.nextElementSibling && !group.nextElementSibling.matches('h2,h3')) {
        details.append(group.nextElementSibling);
      }
      seriesPages.push({
        title,
        id,
        group: 'Chart types',
        file: 'charts',
        html: details.innerHTML,
        example,
      });
      list.insertAdjacentHTML(
        'beforeend',
        `<a href="#${id}">${thumbnail(type)}<strong>${title}${icon('arrow')}</strong>${intro.outerHTML}</a>`,
      );
    }
    group.after(list);
  }
  if (seriesPages.length !== types.length) throw new Error('Incomplete chart catalog');
}

function prepare(page: Page) {
  const article = document.createElement('article');
  // Only repository Markdown is compiled to HTML. Search and location text never enter it.
  article.innerHTML = page.html;
  for (const link of article.querySelectorAll<HTMLAnchorElement>('a[href*=".md"]')) {
    const href = link.getAttribute('href')!;
    if (/^[\w-]+\.md(#.*)?$/.test(href))
      link.href = '#' + href.replace('.md', '').replace('#', '/');
  }
  page.title = article.querySelector('h1')!.textContent!;
  if (page.id === 'charts') {
    if (!archived) splitCatalog(article);
    else {
      // Frozen catalogs retain their original descriptions without running today's examples.
      for (const heading of article.querySelectorAll('h3')) {
        const section = heading.textContent!;
        heading.id = page.id + '/' + slug(section);
        searchIndex.push({
          title: page.title,
          section,
          href: '#' + heading.id,
          text: section.toLowerCase(),
        });
      }
    }
  }
  const react = article.querySelector<HTMLAnchorElement>(
    'a[href="https://ordinate-playground.pages.dev/react.html"]',
  );
  if (react && !archived) react.href = './react.html';
  for (const heading of article.querySelectorAll('h1,h2')) {
    const section = heading.matches('h1') ? '' : heading.textContent!;
    const href = '#' + page.id + (section ? '/' + slug(section) : '');
    heading.id = href.slice(1);
    // Each chart detail has the same two subheadings. Return one useful hit per type.
    if (page.example) {
      if (!section)
        searchIndex.push({
          title: page.title,
          section,
          href,
          text: article.textContent!.toLowerCase(),
        });
      continue;
    }
    let text = '';
    for (
      let item = heading.nextElementSibling;
      item && !item.matches('h1,h2');
      item = item.nextElementSibling
    ) {
      if (!item.matches('.catalog')) text += ' ' + item.textContent;
    }
    searchIndex.push({ title: page.title, section, href, text: text.toLowerCase() });
  }
  page.html = article.innerHTML;
}

export async function buildNavigation(nav: HTMLElement) {
  if (archived) {
    const chapters = await releaseChapters();
    const group = chapters[0]?.id === 'release' ? 'Release v' + version : 'Archive';
    nav.innerHTML = `<h2>${group}</h2>`;
    for (const { id, html } of chapters) {
      const page = { id, file: id, group, title: '', html };
      prepare(page);
      pages.push(page);
      nav.insertAdjacentHTML(
        'beforeend',
        `<a href="#${id}">${icon(id === 'release' ? 'installation' : 'introduction')}${id === 'release' ? 'Overview' : page.title}</a>`,
      );
    }
    return;
  }
  for (const [group, files] of groups) {
    nav.insertAdjacentHTML('beforeend', `<h2>${group}</h2>`);
    for (const file of files) {
      const html = articles['../../../../docs/handbook/' + file + '.md'];
      if (!html) throw new Error('Missing handbook page ' + file);
      const page = { id: file, group, file, title: '', html };
      prepare(page);
      pages.push(page);
      nav.insertAdjacentHTML(
        'beforeend',
        `<a href="#${file}">${icon(file)}${page.title}${file === 'charts' ? '<span>' + seriesPages.length + '</span>' : ''}</a>`,
      );
    }
  }
  for (const page of seriesPages) prepare(page);
}
