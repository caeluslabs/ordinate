import { Chart } from '@caelushq/ordinate/internal';
import { previewAdapter } from './preview-adapter.js';
import type { Example, ExampleRow } from './examples.js';
import { createEditor } from './editor.js';

const dialog = document.querySelector<HTMLDialogElement>('#inspect')!;
const template = document.querySelector<HTMLTemplateElement>('#example')!;

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function mountExample(slot: HTMLElement, example: Example) {
  const card = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
  slot.append(card);
  const action = (name: string) =>
    card.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;
  const host = card.querySelector<HTMLElement>('.stage-layer')!;
  const menu = card.querySelector('details')!;
  const error = card.querySelector<HTMLElement>('.error')!;

  card.id = example.slug;
  const title = card.querySelector('h2')!;
  title.id = example.slug + '-title';
  card.setAttribute('aria-labelledby', title.id);
  action('open').textContent = example.title;
  const description = card.querySelector('.description')!;
  description.id = example.slug + '-description';
  description.textContent = example.description;
  host.setAttribute('aria-describedby', description.id);

  const preview = previewAdapter(host);
  const options = example.options();
  // Narrow the two public constructor overloads without erasing the example types.
  const chart = options.series
    ? new Chart<ExampleRow, string>(host, options, undefined, preview)
    : new Chart<ExampleRow, string>(host, options, undefined, preview);

  function report(err: unknown): void {
    error.textContent = err instanceof Error ? err.message : String(err);
  }

  let svgMode = false;
  function setSvgMode(svg: boolean): void {
    try {
      preview.show(svg ? 'svg' : 'canvas');
      svgMode = svg;
      action('view').textContent = svg ? 'Show Canvas' : 'Show SVG';
    } catch (err) {
      report(err);
    }
  }

  setSvgMode(false);
  chart.on('error', ({ error }) => report(error));
  const selection = card.querySelector<HTMLElement>('.brush-reading')!;
  chart.on('rendered', ({ revision }) => {
    if (
      !selection.hidden &&
      host.querySelector<HTMLElement>('[data-ordinate="brush"]')?.style.display !== 'block'
    ) {
      selection.hidden = true;
      delete card.dataset['brushed'];
    }
    card.dataset['renderedRevision'] = String(revision);
  });
  chart.on('pointerenter', (event) => {
    card.dataset['hover'] = `${event.seriesId}:${event.dataIndex}`;
  });
  chart.on('pointerleave', () => {
    delete card.dataset['hover'];
  });
  chart.on('brush', ({ bounds, items }) => {
    card.dataset['brushed'] = String(items.length);
    selection.hidden = !bounds;
    selection.textContent = bounds ? items.length.toLocaleString() + ' selected' : '';
  });
  chart.on('click', (event) => {
    card.dataset['click'] = `${event.seriesId}:${event.key}`;
  });

  function showDimensions({ width, height }: { width: number; height: number }): void {
    for (const button of menu.querySelectorAll<HTMLButtonElement>('[data-scale]')) {
      const scale = Number(button.dataset['scale']);
      button.querySelector('span')!.textContent =
        `${Math.round(width * scale)} × ${Math.round(height * scale)}`;
    }
  }
  showDimensions(host.getBoundingClientRect());
  chart.on('resize', showDimensions);
  menu.addEventListener('click', async (event) => {
    const button = event.target instanceof Element && event.target.closest('button');
    if (!button) return;
    menu.open = false;
    menu.querySelector('summary')!.focus();
    error.textContent = '';
    try {
      const format = button.dataset['action'];
      if (format === 'csv' || format === 'json') {
        const data = await chart.export(format);
        const mime = format === 'csv' ? 'text/csv' : 'application/json';
        download(new Blob([data], { type: mime + ';charset=utf-8' }), example.slug + '.' + format);
      } else if (button === action('svg')) {
        const svg = await chart.export('svg');
        download(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), example.slug + '.svg');
      } else {
        const scale = Number(button.dataset['scale']);
        download(await chart.export('png', { scale }), `${example.slug}-${scale}x.png`);
      }
    } catch (err) {
      report(err);
    }
  });

  const editor = createEditor(card, example, chart, options);

  function expand(trigger: HTMLButtonElement): void {
    const wasSvg = svgMode;
    // Move the live instance, retaining legend state, selections and data edits.
    slot.style.height = card.getBoundingClientRect().height + 'px';
    action('open').disabled = true;
    dialog.append(card);
    dialog.setAttribute('aria-labelledby', title.id);
    editor.open(trigger === action('code'));
    const onCancel = (event: Event) => {
      const openMenu = card.querySelector<HTMLDetailsElement>('details.download[open]');
      if (!openMenu) return;
      event.preventDefault();
      openMenu.open = false;
      openMenu.querySelector('summary')!.focus();
    };
    dialog.addEventListener('cancel', onCancel);
    dialog.showModal();
    action('close').focus();
    chart.resize();
    dialog.addEventListener(
      'close',
      () => {
        dialog.removeEventListener('cancel', onCancel);
        editor.close();
        action('open').disabled = false;
        slot.append(card);
        slot.style.height = '';
        chart.resize();
        setSvgMode(wasSvg);
        trigger.focus({ preventScroll: true });
      },
      { once: true },
    );
  }

  for (const name of ['open', 'expand', 'code']) {
    const trigger = action(name);
    trigger.addEventListener('click', () => {
      if (!dialog.open) expand(trigger);
      else if (name === 'code') editor.toggle();
    });
  }
  action('close').addEventListener('click', () => dialog.close());
  action('view').addEventListener('click', () => setSvgMode(!svgMode));
  return { setSvgMode };
}
