import { icon } from './icons.js';
import { searchIndex } from './pages.js';

const related: Record<string, string[]> = {
  '#charts/line': ['area', 'area chart', 'stacked area'],
  '#charts/pie': ['donut', 'doughnut'],
  '#charts/scatter': ['bubble', 'bubble chart'],
  '#charts/map': ['geo', 'choropleth'],
  '#server': ['ssr'],
  '#introduction': ['quickstart', 'getting started'],
};

function score(item: (typeof searchIndex)[number], query: string, words: string[]) {
  const title = item.title.toLowerCase();
  const section = item.section.toLowerCase();
  if (!query) return section ? 0 : 1;
  if (!section && (title === query || related[item.href]?.includes(query))) return 6;
  if (section === query) return 5;
  if (!section && title.includes(query)) return 4;
  if (section.includes(query)) return 3;
  const heading = title + ' ' + section;
  if (words.every((word) => heading.includes(word))) return 2;
  const text = heading + ' ' + item.text;
  return words.every((word) => text.includes(word)) ? 1 : 0;
}

export function enableSearch(dialog: HTMLDialogElement, trigger: HTMLButtonElement) {
  const matches = dialog.querySelector<HTMLElement>('#matches')!;
  const input = dialog.querySelector('input')!;
  const key = trigger.querySelector('kbd')!;
  if (!/Mac|iPhone|iPad/.test(navigator.platform)) key.textContent = 'Ctrl K';

  function select(index: number) {
    const links = matches.querySelectorAll('a');
    if (!links.length) return;
    const active = links[(index + links.length) % links.length]!;
    matches.querySelector('[aria-current]')?.removeAttribute('aria-current');
    active.setAttribute('aria-current', 'true');
    input.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  }

  function update() {
    const query = input.value.toLowerCase().trim();
    const words = query.split(/\s+/);
    const results = searchIndex
      .map((item) => ({ item, score: score(item, query, words) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score);
    matches.replaceChildren();
    input.removeAttribute('aria-activedescendant');
    const summary = document.createElement('p');
    summary.role = 'status';
    summary.textContent = results.length
      ? query
        ? results.length + ' results'
        : 'Browse documentation'
      : 'No matches. Try “bar”, “zoom” or “update”.';
    matches.append(summary);
    for (const [i, { item }] of results.entries()) {
      const link = document.createElement('a');
      link.href = item.href;
      link.id = 'match-' + i;
      link.innerHTML = icon(item.section ? 'list' : 'introduction');
      link.append(item.title);
      if (item.section) link.append(' / ' + item.section);
      link.onclick = () => dialog.close();
      matches.append(link);
    }
    select(0);
    matches.scrollTop = 0;
  }
  trigger.onclick = () => {
    input.value = '';
    dialog.showModal();
    input.focus();
    update();
  };
  input.oninput = update;
  input.onkeydown = (event) => {
    const active = matches.querySelector('a[aria-current]') as HTMLAnchorElement | null;
    if (!active) return;
    if (event.key === 'Enter') active.click();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      select(Number(active.id.slice(6)) + (event.key === 'ArrowDown' ? 1 : -1));
    }
  };
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (dialog.open) dialog.close();
      else if (!document.querySelector('dialog[open]')) trigger.click();
    }
  });
}
