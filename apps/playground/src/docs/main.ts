import { archived, source, versionPicker, version } from './releases.js';
import { Chart } from '@caelushq/ordinate';
import { map } from '@caelushq/ordinate/geo';
import { icon, type Icon } from './icons.js';
import { buildNavigation, pages, seriesPages, type Page } from './pages.js';
import { formatBlock, mountDemo } from './examples.js';
import { enableSearch } from './search.js';

Chart.use(map);

const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const nav = get('#pages');
const drawer = get<HTMLDialogElement>('#drawer');
const article = get('article');
const outline = get('#sections');
const theme = get<HTMLButtonElement>('#theme');
const pager = get('.pager');
const content = get('main');

for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  el.insertAdjacentHTML('afterbegin', icon(el.dataset['icon'] as Icon));
}
versionPicker(get('#version'));
await buildNavigation(nav);
if (archived) {
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.top a[href="#introduction"]')) {
    link.href = '#' + pages[0]!.id;
  }
}
enableSearch(get('#finder'), get('.search'));

function setTheme(dark: boolean) {
  document.documentElement.dataset['theme'] = dark ? 'dark' : 'light';
  theme.innerHTML = icon(dark ? 'sun' : 'moon');
  theme.ariaLabel = dark ? 'Switch to light mode' : 'Switch to dark mode';
}
const preference = 'ordinate:docs:theme';
try {
  setTheme(localStorage.getItem(preference) === 'dark');
} catch {
  setTheme(false);
}
theme.onclick = () => {
  setTheme(document.documentElement.dataset['theme'] !== 'dark');
  preview?.render();
  try {
    localStorage.setItem(preference, document.documentElement.dataset['theme']!);
  } catch {
    // The toggle still works for this visit when browser storage is disabled.
  }
};

for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('button')!.onclick = () => dialog.close();
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    if (
      event.clientX < left ||
      event.clientX > right ||
      event.clientY < top ||
      event.clientY > bottom
    )
      dialog.close();
  });
}
get('#menu').onclick = () => {
  drawer.append(nav);
  drawer.showModal();
};
drawer.onclose = () => get('.sidebar').append(nav);
nav.addEventListener('click', (e) => {
  if (drawer.open && e.target instanceof Element && e.target.closest('a')) drawer.close();
});
matchMedia('(min-width: 901px)').onchange = (e) => {
  if (e.matches) drawer.close();
};

let current: Page | undefined;
let preview: ReturnType<typeof mountDemo> | undefined;
function render(page: Page) {
  current = page;
  preview?.dispose();
  document.title =
    page.title +
    (archived && page.id !== 'release' && pages[0]?.id === 'release' ? ' · v' + version : '') +
    ' · Ordinate Docs';
  const group = page.example ? '<a href="#charts">Chart types</a>' : page.group;
  const label = page.id === 'release' ? 'Overview' : page.title;
  get('.crumbs').innerHTML = `${group}${icon('chevron')}<span>${label}</span>`;
  const edit = get<HTMLAnchorElement>('#edit');
  if (archived) {
    edit.hidden = pages[0]?.id !== 'release';
    edit.href = source;
    edit.innerHTML = icon('external') + 'Release source';
  } else {
    edit.href =
      'https://github.com/caeluslabs/ordinate/edit/main/docs/handbook/' + page.file + '.md';
  }
  for (const link of nav.querySelectorAll('a')) {
    if (link.hash === '#' + page.file) {
      link.setAttribute('aria-current', 'page');
      link.scrollIntoView({ block: 'nearest' });
    } else link.removeAttribute('aria-current');
  }
  article.innerHTML = page.html;
  for (const block of article.querySelectorAll('pre')) formatBlock(block);
  for (const table of article.querySelectorAll('table')) {
    const container = document.createElement('div');
    container.className = 'table';
    table.replaceWith(container);
    container.append(table);
  }
  if (!archived && page.id === 'introduction')
    article.querySelector('p')!.insertAdjacentHTML('afterend', '<div class="demo intro"></div>');
  const panel = article.querySelector<HTMLElement>('.demo');
  preview = panel ? mountDemo(panel, page.example) : undefined;
  outline.replaceChildren();
  for (const heading of article.querySelectorAll('h1,h2')) {
    const link = document.createElement('a');
    link.href = '#' + heading.id;
    link.textContent = heading.textContent;
    outline.append(link);
    if (heading.matches('h2')) {
      const anchor = link.cloneNode() as HTMLAnchorElement;
      anchor.ariaLabel = 'Link to ' + link.textContent;
      anchor.className = 'permalink';
      heading.append(anchor);
    }
  }
  const collection = page.example ? seriesPages : pages;
  const i = collection.indexOf(page);
  pager.replaceChildren();
  for (const [direction, target] of [
    ['Previous', collection[i - 1]],
    ['Next', collection[i + 1]],
  ] as const) {
    if (target)
      pager.insertAdjacentHTML(
        'beforeend',
        `<a href="#${target.id}" class="${direction}"><small>${direction}</small>${target.title}${icon('arrow')}</a>`,
      );
  }
}

function trackSection() {
  const headings = [...article.querySelectorAll('h1,h2')];
  const bottom =
    window.scrollY > 0 &&
    window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
  const active = bottom
    ? headings.at(-1)
    : (headings.filter((h) => h.getBoundingClientRect().top < 125).at(-1) ?? headings[0]);
  for (const link of outline.querySelectorAll('a')) {
    if (link.hash === '#' + active?.id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

get('.skip').onclick = (event) => {
  event.preventDefault();
  content.focus({ preventScroll: true });
  window.scrollTo(0, 0);
};
function navigate() {
  const path = location.hash.slice(1);
  const page =
    [...seriesPages, ...pages].find((p) => path === p.id || path.startsWith(p.id + '/')) ??
    pages[0]!;
  if (current !== page) render(page);
  const section = path === page.id ? null : document.getElementById(path);
  if (section && article.contains(section)) {
    section.scrollIntoView();
    section.tabIndex = -1;
    section.focus({ preventScroll: true });
  } else {
    window.scrollTo(0, 0);
    if (path) content.focus({ preventScroll: true });
  }
  trackSection();
}

window.addEventListener('hashchange', navigate);
window.addEventListener('scroll', trackSection, { passive: true });
window.addEventListener('resize', trackSection);
navigate();
