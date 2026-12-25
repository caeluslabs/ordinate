import { Chart } from '@caelushq/ordinate';
import { map } from '@caelushq/ordinate/geo';
import { mountExample } from './card.js';
import { examples, type Example } from './examples.js';

Chart.use(map);

const grid = document.querySelector<HTMLElement>('#grid')!;
const search = document.querySelector<HTMLInputElement>('input[type="search"]')!;
const categories = document.querySelector<HTMLElement>('#categories')!;
const categorySelect = document.querySelector<HTMLSelectElement>('#category')!;
const heading = document.querySelector('h1')!;
const empty = document.querySelector<HTMLElement>('#empty')!;
const results = document.querySelector<HTMLElement>('#results')!;
const help = document.querySelector<HTMLDialogElement>('#help')!;
const shortcut = document.querySelector<HTMLInputElement>('#search-shortcut')!;
shortcut.onchange = () => {
  if (shortcut.checked) search.setAttribute('aria-keyshortcuts', '/');
  else search.removeAttribute('aria-keyshortcuts');
  document.querySelector<HTMLElement>('.search kbd')!.hidden = !shortcut.checked;
};
const modes = document.querySelectorAll<HTMLButtonElement>('[data-mode]');

const cards = examples.map((example) => {
  const slot = document.createElement('div');
  grid.append(slot);
  return {
    slot,
    example,
    keywords: [
      example.title,
      example.category,
      example.description,
      example.slug,
      example.timeLabels ? 'time axis timeline time series category' : '',
      example.category === 'Bar' ? 'vertical horizontal bars' : '',
      example.category === 'Line' || example.category === 'Area'
        ? 'linear smooth step line area fill'
        : '',
      example.slug.startsWith('stacked-') ? '100% percentage' : '',
      example.stream ? 'stream streaming live append ring buffer realtime' : '',
      example.zoomPresets ? 'zoom pan dense large dataset decimation' : '',
    ]
      .join(' ')
      .toLowerCase(),
    ...mountExample(slot, example),
  };
});

function filter(): void {
  const category = categorySelect.value;
  const terms = search.value.toLowerCase().trim().split(/\s+/);
  let count = 0;
  for (const { slot, example, keywords } of cards) {
    slot.hidden =
      (category !== 'All' && category !== example.category) ||
      !terms.every((term) => keywords.includes(term));
    if (!slot.hidden) count++;
  }
  for (const button of categories.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.value === category));
  }
  heading.textContent = category + ' charts';
  results.textContent = count === 1 ? '1 example' : count + ' examples';
  empty.hidden = count !== 0;
  window.scrollTo(0, 0);
}

function addCategory(category: Example['category'] | 'All', count: number): void {
  const title = category === 'All' ? 'All charts' : category;
  const button = document.createElement('button');
  button.value = category;
  button.innerHTML = `<svg aria-hidden="true"><use href="#${category}"/></svg>${title}<span>${count}</span>`;
  button.addEventListener('click', () => {
    categorySelect.value = category;
    filter();
  });
  categories.append(button);
  categorySelect.add(new Option(title, category));
}

addCategory('All', cards.length);
const groups = new Set(examples.map((example) => example.category));
for (const name of [...groups].sort()) {
  addCategory(name, examples.filter((example) => example.category === name).length);
}
search.addEventListener('input', filter);
categorySelect.addEventListener('change', filter);
empty.querySelector('button')!.addEventListener('click', () => {
  search.value = '';
  categorySelect.value = 'All';
  filter();
  search.focus();
});
filter();

const requested = new URLSearchParams(location.search).get('example');
if (requested && examples.some(({ slug }) => slug === requested)) {
  document
    .getElementById(requested)
    ?.querySelector<HTMLButtonElement>('[data-action="open"]')
    ?.click();
}

for (const button of modes) {
  button.addEventListener('click', () => {
    for (const item of modes) item.setAttribute('aria-pressed', String(item === button));
    for (const card of cards) card.setSvgMode(button.dataset['mode'] === 'svg');
  });
}

document.querySelector('#shortcuts')!.addEventListener('click', () => help.showModal());
help.querySelector('button')!.addEventListener('click', () => help.close());

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const target = event.target;
  for (const menu of document.querySelectorAll<HTMLDetailsElement>('.download[open]')) {
    if (!menu.contains(target)) menu.open = false;
  }
  if (target instanceof HTMLDialogElement && event.detail !== 0) {
    const rect = target.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) target.close();
  }
});

document.addEventListener('keydown', (event) => {
  const menu = document.querySelector<HTMLDetailsElement>('.download[open]');
  if (event.key === 'Escape' && menu) {
    event.preventDefault();
    menu.open = false;
    menu.querySelector('summary')!.focus();
  }
  if (
    shortcut.checked &&
    event.key === '/' &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    event.target !== search &&
    !document.querySelector('dialog[open]')
  ) {
    event.preventDefault();
    search.focus();
    search.select();
  }
});
