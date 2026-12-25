import { resolveTheme, normalizeOptions } from '@caelushq/ordinate/internal';
import { dataGrid, randomValues, pointStore, type Options, type Preview } from './datasets.js';
import { areaSettings, createDisplay, type DisplayState } from './display.js';
import type { Example } from './examples.js';
import { renderTable, renderPalette, type FieldEdits } from './fields.js';
import { applySource, CodeError } from './parse.js';
import { highlight, sourceFor, type ElidedArray } from './source.js';

type Tab = 'data' | 'display' | 'palette' | 'code';
interface Snapshot extends DisplayState {
  source?: string;
  elided?: readonly ElidedArray[];
}

function elidedKey(omitted: number, before: unknown, after: unknown): string {
  return `${omitted}|${JSON.stringify(before)}|${JSON.stringify(after)}`;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return false;
}

function sameArray(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a === b || (a.length === b.length && a.every((v, i) => sameValue(v, b[i])));
}

function elidedDiffer(a?: readonly ElidedArray[], b?: readonly ElidedArray[]): boolean {
  if (a === b) return false;
  if (!a || !b || a.length !== b.length) return true;
  return a.some((entry, i) => entry.path !== b[i]!.path || !sameArray(entry.middle, b[i]!.middle));
}

export function createEditor(
  card: HTMLElement,
  example: Example,
  chart: Preview,
  initial: Options,
) {
  const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
    card.querySelector<T>(selector)!;
  const action = (name: string) => get<HTMLButtonElement>(`[data-action="${name}"]`);
  const host = get('.stage-layer');
  const error = get('.error');
  const tabs = [...card.querySelectorAll<HTMLButtonElement>('[data-tab]')];
  const panel = (name: Tab) => get(`[data-panel="${name}"]`);
  const code = get('code');
  const textarea = get<HTMLTextAreaElement>('textarea');
  const numbers = get('.numbers');
  const status = get('.code-status');
  const copyLabel = get('[data-action="copy"] span');
  const radius = get<HTMLInputElement>('.slice-controls input');
  const undo: Snapshot[] = [];
  const redo: Snapshot[] = [];
  const elidedCache = new Map<string, readonly unknown[]>();
  let tab: Tab = 'data';

  function rememberElided(entries: readonly ElidedArray[]) {
    for (const entry of entries) {
      elidedCache.set(
        elidedKey(entry.middle.length, entry.head.at(-1), entry.tail[0]),
        entry.middle,
      );
      if (elidedCache.size > 32) {
        const oldest = elidedCache.keys().next().value;
        if (oldest !== undefined) elidedCache.delete(oldest);
      }
    }
  }

  function formatSnapshot(snapshot: Snapshot): string {
    if (snapshot.source !== undefined) return snapshot.source;
    const entries: ElidedArray[] = [];
    snapshot.source = sourceFor(snapshot.options, (entry) => entries.push(entry));
    snapshot.elided = entries;
    rememberElided(entries);
    return snapshot.source;
  }

  let lastResolvedElided: ElidedArray[] = [];
  function resolveElided(
    path: string,
    head: readonly unknown[],
    tail: readonly unknown[],
    omitted: number,
  ): readonly unknown[] | undefined {
    const cached = elidedCache.get(elidedKey(omitted, head.at(-1), tail[0]));
    if (cached) {
      lastResolvedElided.push({ path, head, middle: cached, tail });
      return cached;
    }
    if (current.elided === undefined) formatSnapshot(current);
    const found = current.elided?.find(
      (entry) => entry.path === path && entry.middle.length === omitted,
    )?.middle;
    if (found) lastResolvedElided.push({ path, head, middle: found, tail });
    return found;
  }
  let current: Snapshot = {
    options: initial,
    areas: areaSettings(initial),
    points: pointStore(initial, undefined, example),
  };
  const display = createDisplay(card, chart, example, () => current, perform);
  let group: HTMLElement | undefined;
  let timer: number | undefined;
  let invalid = false;
  let codeTime = 0;
  let ring: number | `${number}%` = '60%';

  const DEFAULT_CALENDAR_SCALE = ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'];
  const DEFAULT_HEXBIN_RAMP = ['#fef3c7', '#86efac', '#2dd4bf', '#38bdf8', '#3b82f6', '#4338ca'];
  const DEFAULT_CONTOUR_RAMP = [
    '#fef3c7',
    '#fde68a',
    '#fdba74',
    '#fb923c',
    '#f43f5e',
    '#c026d3',
    '#6d28d9',
    '#3b0764',
  ];
  const DEFAULT_CANDLE_COLORS = ['#16a34a', '#dc2626'];

  function paletteMode(o: Options) {
    const first = (o.series ?? [o])[0];
    if (first?.type === 'hexbin') {
      const custom = first.style?.colorRange;
      return {
        kind: 'colorRange' as const,
        series: first,
        custom,
        defaults: DEFAULT_HEXBIN_RAMP,
      };
    }
    if (first?.type === 'contour') {
      const custom = first.style?.colorRange;
      return {
        kind: 'colorRange' as const,
        series: first,
        custom,
        defaults: DEFAULT_CONTOUR_RAMP,
      };
    }
    if (first?.type === 'candlestick' || first?.type === 'ohlc') {
      const style = first.style;
      return {
        kind: 'candle' as const,
        series: first,
        custom: Boolean(style?.risingColor || style?.fallingColor),
        colors: [
          style?.risingColor ?? DEFAULT_CANDLE_COLORS[0]!,
          style?.fallingColor ?? DEFAULT_CANDLE_COLORS[1]!,
        ],
      };
    }
    return { kind: 'palette' as const };
  }

  function singlePie(o: Options) {
    if (o.series)
      return o.series.length === 1 && o.series[0]?.type === 'pie' ? o.series[0] : undefined;
    return o.type === 'pie' ? o : undefined;
  }

  function colors() {
    const o = current.options;
    const mode = paletteMode(o);
    if (mode.kind === 'colorRange') return mode.custom ?? mode.defaults;
    if (mode.kind === 'candle') return mode.colors;
    const firstType = (o.series ?? [o])[0]?.type;
    if (firstType === 'heatmap' && !o.palette)
      return resolveTheme(o.theme ?? 'light', normalizeOptions(o).palette).palette;
    if (firstType === 'calendar' && !o.palette) return DEFAULT_CALENDAR_SCALE;
    return resolveTheme(o.theme ?? 'light', o.palette).palette;
  }

  function buttons() {
    action('undo').disabled = !undo.length && !invalid;
    action('redo').disabled = !redo.length || invalid;
    action('revert').hidden = !invalid;
    textarea.setAttribute('aria-invalid', String(invalid));
  }

  function paint(pos?: number, message?: string) {
    const source = textarea.value;
    const line = pos === undefined ? undefined : source.slice(0, pos).split('\n').length;
    highlight(code, source, line);
    const count = source.split('\n').length;
    numbers.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
    invalid = pos !== undefined;
    status.textContent =
      pos === undefined
        ? 'Live preview · Edit chart options'
        : `Line ${line}, column ${pos - source.lastIndexOf('\n', pos - 1)} · ${message}`;
    status.onclick =
      pos === undefined
        ? null
        : () => {
            textarea.focus();
            textarea.setSelectionRange(pos, pos);
            textarea.scrollTop = Math.max(
              0,
              (line! - 3) * parseFloat(getComputedStyle(textarea).lineHeight),
            );
          };
    copyLabel.textContent = 'Copy code';
    syncScroll();
    buttons();
  }

  function updateCode() {
    window.clearTimeout(timer);
    timer = undefined;
    textarea.value = formatSnapshot(current);
    paint();
  }

  function syncControls(reseed = false) {
    const options = current.options;
    const grid = dataGrid(options);
    const mode = paletteMode(options);
    action('randomize').disabled = !grid || !grid.labels.length;
    action('add').disabled = !grid || grid.canAdd === false;
    action('remove').disabled = !grid || grid.count <= (grid.minCount ?? 1);
    const itemLabel = grid?.itemLabel;
    action('remove').title = grid?.slices
      ? `Remove the last ${itemLabel ?? 'slice'}`
      : itemLabel
        ? `Remove the last ${itemLabel}`
        : 'Remove the last dataset';
    action('add').title = grid?.heatmap
      ? 'Add a row using the shared color scale'
      : grid?.slices
        ? `Add a ${itemLabel ?? 'slice'} in the next palette color`
        : itemLabel
          ? `Add a ${itemLabel}`
          : 'Add a dataset in the next palette color';
    if (grid?.structure) {
      const item = itemLabel ?? (grid.structure.kind === 'branch' ? 'top-level branch' : 'flow');
      action('add').title = 'Add a ' + item;
      action('remove').title = 'Remove the last ' + item;
    }
    // A categorical palette cannot represent ordered color scales or candle directions.
    action('contrast-colors').hidden = Boolean(
      grid?.heatmap || grid?.colorScale || mode.kind !== 'palette',
    );
    action('default-colors').disabled =
      mode.kind === 'colorRange'
        ? !mode.custom
        : mode.kind === 'candle'
          ? !mode.custom
          : !options.palette;
    const pie = singlePie(options);
    get('.slice-controls').hidden = !pie;
    let title = example.title;
    if (pie) {
      const donut = parseFloat(String(pie.innerRadius ?? 0)) > 0;
      if (donut) ring = pie.innerRadius!;
      title = donut ? 'Donut' : 'Pie';
      action('pie').setAttribute('aria-pressed', String(!donut));
      action('donut').setAttribute('aria-pressed', String(donut));
      const size = pie.style?.borderRadius ?? 0;
      radius.max = String(Math.max(32, size));
      radius.value = String(size);
      get<HTMLOutputElement>('.slice-controls output').value = size + ' px';
    }
    action('open').textContent = title;
    display.sync(reseed);
    buttons();
  }

  function renderPanel() {
    if (tab === 'code') updateCode();
    else if (tab !== 'display') {
      const grid = dataGrid(current.options);
      if (tab === 'palette') {
        const mode = paletteMode(current.options);
        renderPalette(
          panel(tab),
          grid,
          colors(),
          fields,
          mode.kind === 'colorRange'
            ? { isColorScale: true }
            : mode.kind === 'candle'
              ? { labels: ['Rising', 'Falling'] }
              : undefined,
        );
      } else renderTable(panel(tab), grid, colors(), fields);
    }
  }

  // All controls share one transaction boundary. Only validated snapshots enter
  // history. Consecutive input events from a focused field share one undo step.
  function edit(change: () => void, field?: HTMLElement, reset = false, reseed = false) {
    display.stopStream();
    error.textContent = '';
    const previous = current;
    change();
    const options = chart.getOption();
    const prevSource = formatSnapshot(previous);
    let source: string;
    let elided: ElidedArray[] | undefined;
    if (field === textarea) {
      source = textarea.value;
      if (lastResolvedElided.length) {
        elided = lastResolvedElided;
        rememberElided(elided);
      }
    } else {
      elided = [];
      source = sourceFor(options, (entry) => elided!.push(entry));
      rememberElided(elided);
    }
    if (source !== prevSource || (elided && elidedDiffer(previous.elided, elided))) {
      if (!field || group !== field) {
        undo.push(previous);
        if (undo.length > 50) undo.shift();
      }
      redo.length = 0;
    }
    const points = reset
      ? pointStore(options, undefined, example)
      : pointStore(options, previous.points);
    const areas = areaSettings(options, reset ? undefined : previous.areas);
    current = {
      options,
      areas,
      source,
      ...(elided !== undefined && { elided }),
      points,
    };
    group = field;
    invalid = false;
    syncControls(reset || reseed || field === textarea);
    if (!field || (field instanceof HTMLInputElement && field.type === 'range')) renderPanel();
    else if (field === textarea) paint();
  }

  function applyDraft() {
    if (timer === undefined) return;
    window.clearTimeout(timer);
    timer = undefined;
    if (textarea.value === formatSnapshot(current)) {
      paint();
      return;
    }
    if (performance.now() - codeTime > 1200) group = undefined;
    codeTime = performance.now();
    lastResolvedElided = [];
    try {
      applySource(
        textarea.value,
        host,
        (options) => edit(() => chart.replace(options), textarea),
        resolveElided,
      );
    } catch (e) {
      paint(e instanceof CodeError ? e.pos : 0, e instanceof Error ? e.message : String(e));
    }
  }

  function restore(stack: Snapshot[], opposite: Snapshot[]) {
    display.stopStream();
    applyDraft();
    if (invalid) {
      updateCode();
      return;
    }
    const next = stack.pop();
    if (!next) return;
    const focused = document.activeElement;
    const fields = [...panel(tab).querySelectorAll('input')];
    const index = fields.findIndex((item) => item === focused);
    opposite.push(current);
    chart.replace(next.options);
    error.textContent = '';
    current = next;
    group = undefined;
    syncControls(true);
    renderPanel();
    if (index >= 0) panel(tab).querySelectorAll('input')[index]?.focus({ preventScroll: true });
  }

  function perform(change: () => void, field?: HTMLElement, reset = false, reseed = false) {
    applyDraft();
    if (invalid) {
      updateCode();
    }
    try {
      edit(change, field, reset, reseed);
    } catch (e) {
      syncControls();
      error.textContent = e instanceof Error ? e.message : String(e);
    }
  }

  const fields: FieldEdits = {
    grid: () => dataGrid(current.options),
    cell(input, row, col, value) {
      const grid = dataGrid(current.options)!;
      let keys = grid.labels;
      const values = grid.columns.map((c) => c.values);
      if (col < 0) keys = keys.map((key, i) => (i === row ? value! : key));
      else values[col] = values[col]!.map((v, i) => (i === row ? (value as number | null) : v));
      edit(() => grid.save(chart, keys, values), input, false, true);
    },
    remove(index) {
      const grid = dataGrid(current.options);
      if (grid && grid.count > (grid.minCount ?? 1)) {
        const active = document.activeElement;
        const fromTable = panel('data').querySelector('.table-scroll')?.contains(active) ?? false;
        const fromRemoveBtn = active === action('remove');
        perform(() => grid.remove(chart, index), undefined, false, true);
        if (fromTable) {
          const table = panel('data').querySelector('.table-scroll')!;
          const deletes = table.querySelectorAll<HTMLButtonElement>('button.delete');
          const target =
            deletes[Math.min(index, deletes.length - 1)] ??
            table.querySelector<HTMLInputElement>('input') ??
            action('add');
          target.focus({ preventScroll: true });
        } else if (fromRemoveBtn && action('remove').disabled) {
          action('add').focus({ preventScroll: true });
        }
      }
    },
    color(input, index, value) {
      const o = current.options;
      const mode = paletteMode(o);
      if (mode.kind === 'colorRange') {
        const colorRange = [...(mode.custom ?? mode.defaults)];
        colorRange[index] = value;
        const first = mode.series;
        const style = { ...first.style, colorRange };
        if (o.series && first.id) {
          edit(() => chart.update({ series: [{ id: first.id!, style }] }), input);
        } else if (o.series) {
          edit(
            () => chart.replace({ ...o, series: [{ ...first, style }, ...o.series!.slice(1)] }),
            input,
          );
        } else {
          edit(() => chart.replace({ ...o, style } as Options), input);
        }
        return;
      }
      if (mode.kind === 'candle') {
        const key = index === 0 ? 'risingColor' : 'fallingColor';
        const first = mode.series;
        const style = { ...first.style, [key]: value };
        if (o.series && first.id) {
          edit(() => chart.update({ series: [{ id: first.id!, style }] }), input);
        } else if (o.series) {
          edit(
            () => chart.replace({ ...o, series: [{ ...first, style }, ...o.series!.slice(1)] }),
            input,
          );
        } else {
          edit(() => chart.replace({ ...o, style } as Options), input);
        }
        return;
      }
      const palette = [...colors()];
      palette[index] = value;
      edit(() => chart.update({ palette }), input);
    },
  };

  function select(name: Tab) {
    applyDraft();
    if (name !== 'code' && invalid) updateCode();
    tab = name;
    for (const item of tabs) {
      const key = item.dataset['tab'] as Tab;
      const selected = key === name;
      item.tabIndex = selected ? 0 : -1;
      item.setAttribute('aria-selected', String(selected));
      panel(key).hidden = !selected;
    }
    action('code').setAttribute('aria-pressed', String(name === 'code'));
    for (const box of card.querySelectorAll('.field-error')) box.textContent = '';
    if (name !== 'data') get('.table-scroll').replaceChildren();
    if (name === 'code' && invalid) return;
    renderPanel();
  }

  tabs.forEach((item, i) => {
    const key = item.dataset['tab'] as Tab;
    item.id = example.slug + '-tab-' + key;
    panel(key).id = example.slug + '-panel-' + key;
    item.setAttribute('aria-controls', panel(key).id);
    panel(key).setAttribute('aria-labelledby', item.id);
    if (key === 'code') {
      status.id = item.id + '-status';
      textarea.setAttribute('aria-describedby', status.id);
    }
    item.onclick = () => select(key);
    item.onkeydown = (event) => {
      const index = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[
        event.key
      ];
      if (index === undefined) return;
      event.preventDefault();
      const next = tabs[(index + tabs.length) % tabs.length]!;
      next.focus();
      next.click();
    };
  });

  textarea.oninput = () => {
    window.clearTimeout(timer);
    paint();
    status.textContent = 'Checking options…';
    timer = window.setTimeout(applyDraft, 250);
  };
  function syncScroll() {
    const pre = code.parentElement!;
    pre.scrollTop = textarea.scrollTop;
    pre.scrollLeft = textarea.scrollLeft;
    numbers.scrollTop = textarea.scrollTop;
  }
  textarea.onscroll = syncScroll;
  textarea.onblur = applyDraft;
  textarea.onkeydown = (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      applyDraft();
    }
  };
  action('revert').onclick = () => {
    updateCode();
    textarea.focus();
  };
  action('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(textarea.value);
      copyLabel.textContent = 'Copied';
    } catch {
      textarea.select();
      copyLabel.textContent = 'Copy failed';
    }
  };
  card.addEventListener('focusout', () => {
    group = undefined;
  });
  card.addEventListener('change', () => {
    group = undefined;
  });
  card.addEventListener('keydown', (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    if (event.target === textarea && (invalid || timer !== undefined)) return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) restore(redo, undo);
    else restore(undo, redo);
  });
  action('undo').onclick = () => restore(undo, redo);
  action('redo').onclick = () => restore(redo, undo);
  action('reset').onclick = () => perform(() => chart.replace(initial), undefined, true);
  action('contrast-colors').onclick = () =>
    perform(() =>
      chart.update({
        // Alternate luminance so successive opaque marks also contrast with each other.
        palette: [
          '#08153a',
          '#cf2434',
          '#002018',
          '#996000',
          '#240d35',
          '#0e7490',
          '#350618',
          '#64748b',
          '#101633',
          '#b74a10',
        ],
      }),
    );
  action('default-colors').onclick = () =>
    perform(() => {
      const o = current.options;
      const mode = paletteMode(o);
      if (mode.kind === 'colorRange') {
        const first = mode.series;
        const { colorRange: _unused, ...rest } = first.style ?? {};
        void _unused;
        if (o.series && first.id) {
          chart.update({
            series: [
              { id: first.id, style: { ...(first.style ?? {}), colorRange: null } } as never,
            ],
          });
        } else if (o.series) {
          chart.replace({
            ...o,
            series: [{ ...first, style: rest }, ...o.series.slice(1)],
          });
        } else {
          chart.replace({ ...o, style: rest } as Options);
        }
        return;
      }
      if (mode.kind === 'candle') {
        const first = mode.series;
        const { risingColor: _r, fallingColor: _f, ...rest } = first.style ?? {};
        void _r;
        void _f;
        if (o.series && first.id) {
          chart.update({
            series: [{ id: first.id, style: { risingColor: null, fallingColor: null } } as never],
          });
        } else if (o.series) {
          chart.replace({
            ...o,
            series: [{ ...first, style: rest }, ...o.series.slice(1)],
          });
        } else {
          chart.replace({ ...o, style: rest } as Options);
        }
        return;
      }
      chart.update({ palette: null });
    });
  action('randomize').onclick = () =>
    perform(
      () => {
        const grid = dataGrid(current.options)!;
        grid.save(
          chart,
          grid.labels,
          grid.columns.map((_, i) => randomValues(grid, example.range, i)),
        );
      },
      undefined,
      false,
      true,
    );
  action('add').onclick = () =>
    perform(
      () => {
        const grid = dataGrid(current.options)!;
        grid.add(chart, randomValues(grid, example.range));
      },
      undefined,
      false,
      true,
    );
  action('remove').onclick = () => {
    const grid = dataGrid(current.options)!;
    const idx =
      grid.slices || grid.structure || grid.pointList
        ? grid.count - 1
        : (grid.columns.at(-1)?.dataset ?? grid.count - 1);
    fields.remove(idx);
  };

  for (const shape of ['pie', 'donut']) {
    action(shape).onclick = () =>
      perform(() => {
        const options = current.options;
        const pie = singlePie(options);
        if (!pie) return;
        const innerRadius = shape === 'pie' ? 0 : ring;
        if (options.series && pie.id) {
          chart.update({ series: [{ id: pie.id, innerRadius }] });
        } else if (options.series) {
          chart.replace({ ...options, series: [{ ...pie, innerRadius }] });
        } else if (options.type === 'pie') {
          if (options.id) chart.update({ series: [{ id: options.id, innerRadius }] });
          else chart.replace({ ...options, innerRadius });
        }
      });
  }
  radius.oninput = () =>
    perform(() => {
      const options = current.options;
      const pie = singlePie(options);
      if (!pie) return;
      const style = { ...pie.style, borderRadius: radius.valueAsNumber };
      if (options.series && pie.id) {
        chart.update({ series: [{ id: pie.id, style }] });
      } else if (options.series) {
        chart.replace({ ...options, series: [{ ...pie, style }] });
      } else if (options.type === 'pie') {
        if (options.id) chart.update({ series: [{ id: options.id, style }] });
        else chart.replace({ ...options, style });
      }
    }, radius);
  syncControls();
  return {
    open: (code: boolean) => select(code ? 'code' : 'data'),
    toggle: () => select(tab === 'code' ? 'data' : 'code'),
    close: () => {
      display.stopStream();
      applyDraft();
      group = undefined;
      get('.table-scroll').replaceChildren();
    },
  };
}
