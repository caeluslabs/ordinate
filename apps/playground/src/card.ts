import { Chart } from '@caelushq/ordinate';
import type { Example, ExampleRow } from './examples.js';
import { renderSource } from './source.js';

const dialog = document.querySelector<HTMLDialogElement>('#inspect')!;
const template = document.querySelector<HTMLTemplateElement>('#example')!;

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function mountExample(slot: HTMLElement, example: Example) {
  const card = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
  slot.append(card);
  const action = (name: string) =>
    card.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;
  const host = card.querySelector<HTMLElement>('.stage-layer')!;
  const vector = card.querySelector<HTMLElement>('.stage-layer + .stage-layer')!;
  const menu = card.querySelector('details')!;
  const source = card.querySelector<HTMLElement>('.source')!;
  const code = source.querySelector('code')!;
  const copyLabel = action('copy').querySelector('span')!;
  const curves = card.querySelector<HTMLElement>('.curves')!;
  const curve = curves.querySelector('select')!;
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
  vector.setAttribute('aria-label', example.title + ' (static SVG)');

  const options = example.options();
  // Narrow the two public constructor overloads without erasing the example types.
  const chart = options.series
    ? new Chart<ExampleRow, string>(host, options)
    : new Chart<ExampleRow, string>(host, options);

  function report(err: unknown): void {
    error.textContent = err instanceof Error ? err.message : String(err);
  }

  async function syncSvg(): Promise<void> {
    if (vector.hidden || slot.hidden) return;
    try {
      vector.innerHTML = await chart.export('svg');
    } catch (err) {
      report(err);
    }
  }

  function setSvgMode(svg: boolean): void {
    // Keep the Canvas host measurable so the exported scene tracks resizing in SVG mode.
    host.style.visibility = svg ? 'hidden' : 'visible';
    vector.hidden = !svg;
    action('view').textContent = svg ? 'Show Canvas' : 'Show SVG';
    void syncSvg();
  }

  setSvgMode(false);
  chart.on('error', ({ error }) => report(error));
  chart.on('rendered', ({ revision }) => {
    card.dataset['renderedRevision'] = String(revision);
    void syncSvg();
  });
  chart.on('pointerenter', (event) => {
    card.dataset['hover'] = `${event.seriesId}:${event.dataIndex}`;
  });
  chart.on('pointerleave', () => {
    delete card.dataset['hover'];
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
      if (button === action('svg')) {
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

  function updateCode(): void {
    if (source.hidden) return;
    copyLabel.textContent = 'Copy code';
    renderSource(code, chart.getOption());
  }

  function showCode(show: boolean): void {
    source.hidden = !show;
    action('code').setAttribute('aria-pressed', String(show));
    if (show) updateCode();
    else code.replaceChildren();
  }

  function expand(trigger: HTMLButtonElement): void {
    const wasSvg = !vector.hidden;
    // Move the live instance, retaining legend state, selections and data edits.
    slot.style.height = card.getBoundingClientRect().height + 'px';
    action('open').disabled = true;
    dialog.append(card);
    dialog.setAttribute('aria-labelledby', title.id);
    showCode(trigger === action('code'));
    dialog.showModal();
    action('close').focus();
    chart.resize();
    dialog.addEventListener(
      'close',
      () => {
        showCode(false);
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
      else if (name === 'code') showCode(source.hidden);
    });
  }
  action('close').addEventListener('click', () => dialog.close());
  action('view').addEventListener('click', () => setSvgMode(vector.hidden));
  action('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      copyLabel.textContent = 'Copied';
    } catch {
      copyLabel.textContent = 'Copy failed';
      window.getSelection()?.selectAllChildren(code);
    }
  });

  action('randomize').addEventListener('click', () => {
    example.datasets.randomize(chart);
    updateCode();
  });
  action('add').addEventListener('click', () => {
    example.datasets.add(chart);
    updateCode();
  });

  let resetShape: (() => void) | undefined;
  if (options.type === 'pie' && options.id) {
    const id = options.id;
    const ringSize = options.innerRadius || '60%';
    const controls = card.querySelector<HTMLElement>('.slice-controls')!;
    const radius = controls.querySelector('input')!;
    const output = controls.querySelector('output')!;
    controls.hidden = false;
    action('add').title = 'Add a slice in the next palette color';

    function showShape(donut: boolean): void {
      const label = donut ? 'Donut' : 'Pie';
      action('open').textContent = label;
      vector.setAttribute('aria-label', label + ' (static SVG)');
      action('donut').setAttribute('aria-pressed', String(donut));
      action('pie').setAttribute('aria-pressed', String(!donut));
    }
    for (const shape of ['pie', 'donut']) {
      action(shape).addEventListener('click', () => {
        const donut = shape === 'donut';
        chart.update({ series: [{ id, innerRadius: donut ? ringSize : 0 }] });
        showShape(donut);
        updateCode();
      });
    }
    radius.addEventListener('input', () => {
      output.value = radius.value + ' px';
      chart.update({ series: [{ id, style: { borderRadius: radius.valueAsNumber } }] });
      updateCode();
    });
    resetShape = () => {
      showShape(Boolean(options.innerRadius));
      radius.value = String(options.style?.borderRadius ?? 0);
      output.value = radius.value + ' px';
    };
    resetShape();
  }

  if (options.type === 'line' && options.labels && options.id) {
    const { id } = options;
    curves.hidden = false;
    curve.value = options.step ? 'step' : options.smooth ? 'smooth' : 'linear';
    curve.addEventListener('change', () => {
      const settings =
        curve.value === 'step'
          ? { smooth: null, step: 'after' as const }
          : { smooth: curve.value === 'smooth', step: null };
      const ids = chart.getOption().series?.map((item) => item.id!) ?? [id];
      chart.update({ series: ids.map((id) => ({ id, ...settings })) });
      updateCode();
    });
  }
  const initialCurve = curve.value;
  action('reset').addEventListener('click', () => {
    chart.replace(options);
    curve.value = initialCurve;
    resetShape?.();
    updateCode();
  });
  return { setSvgMode };
}
