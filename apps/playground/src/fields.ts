import type { Grid, Label } from './datasets.js';

export interface FieldEdits {
  grid(): Grid | undefined;
  cell(input: HTMLInputElement, row: number, column: number, value: Label | null): void;
  remove(index: number): void;
  color(input: HTMLInputElement, index: number, value: string): void;
}

function dot(color: string): HTMLElement {
  const marker = document.createElement('i');
  marker.className = 'swatch';
  marker.style.backgroundColor = color;
  return marker;
}

function removal(name: string, index: number, edits: FieldEdits): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'delete';
  button.title = 'Remove ' + name;
  button.setAttribute('aria-label', button.title);
  button.innerHTML = '<svg aria-hidden="true"><use href="#close" /></svg>';
  button.onclick = () => edits.remove(index);
  return button;
}

function inputField(label: string, value: string, apply: (input: HTMLInputElement) => void) {
  const input = document.createElement('input');
  input.setAttribute('aria-label', label);
  input.value = value;
  input.autocomplete = 'off';
  input.defaultValue = value;
  function validationMessage(message: string) {
    const box = input.closest('[role=tabpanel]')?.querySelector('.field-error');
    if (box) {
      box.id = input.closest('[role=tabpanel]')!.id + '-error';
      box.textContent = message;
      if (message) input.setAttribute('aria-describedby', box.id);
      else input.removeAttribute('aria-describedby');
    }
  }
  function clear() {
    input.removeAttribute('aria-invalid');
    input.setCustomValidity('');
    input.title = '';
    validationMessage('');
  }
  input.oninput = () => {
    clear();
    try {
      apply(input);
      input.defaultValue = input.value;
    } catch (e) {
      input.setAttribute('aria-invalid', 'true');
      input.title = e instanceof Error ? e.message : String(e);
      input.setCustomValidity(input.title);
      validationMessage(input.title);
    }
  };
  input.onkeydown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (input.reportValidity()) input.blur();
    }
  };
  input.onblur = () => {
    if (!input.validity.valid) input.value = input.defaultValue;
    clear();
  };
  return input;
}

function numberValue(text: string): number {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(Number(text))) {
    throw new Error('Enter a finite number.');
  }
  return Number(text);
}

export function renderTable(
  panel: HTMLElement,
  grid: Grid | undefined,
  palette: readonly string[],
  edits: FieldEdits,
) {
  const viewport = panel.querySelector<HTMLElement>('.table-scroll')!;
  const note = panel.querySelector<HTMLElement>('.data-note')!;
  viewport.replaceChildren();
  if (!grid) {
    note.textContent = 'Edit this data layout directly in Code.';
    return;
  }
  const scatter =
    Boolean(grid.columns[0]?.coordinate) &&
    !grid.range &&
    !grid.dumbbell &&
    !grid.candlestick &&
    !grid.boxplot;
  const hideLabels = scatter || Boolean(grid.histogram);
  note.textContent =
    grid.note ??
    (grid.heatmap
      ? 'Each dataset is a row on the chart. Leave a cell blank for missing data.'
      : grid.histogram
        ? 'Edit raw observations. Bins and counts update automatically.'
        : grid.candlestick
          ? 'Edit Open, High, Low, and Close values (Low ≤ Open/Close ≤ High).'
          : grid.boxplot
            ? 'Edit 5-number summaries (Min ≤ Q1 ≤ Median ≤ Q3 ≤ Max).'
            : grid.gauge
              ? 'Edit metric name and KPI value.'
              : grid.waterfall
                ? 'Edit positive/negative deltas. Blank total rows aggregate prior steps.'
                : grid.dumbbell
                  ? 'Edit Start and End values for each category.'
                  : grid.range
                    ? 'Edit Low and High bounds for each label (Low must be ≤ High).'
                    : grid.radar
                      ? grid.radarMax === undefined
                        ? 'Edit the axis labels and scores. All axes share an automatic scale.'
                        : `Edit axis labels and scores from 0 to ${grid.radarMax}.`
                      : scatter
                        ? grid.columns.some((c) => c.coordinate === 'Size')
                          ? 'Edit X and Y to move a bubble. Size controls its area.'
                          : 'Edit X or Y to move a point in its dataset.'
                        : grid.slices
                          ? `Edit ${grid.itemLabel ?? 'slice'} names and values. Values must be zero or greater.`
                          : grid.columns.some((c) => c.percent)
                            ? 'Enter margins as percentages. Leave a value blank for a gap.'
                            : grid.columns.every((c) => c.percentStack)
                              ? 'Enter counts. Each nonzero total scales to 100% across visible datasets.'
                              : 'Edit a cell to update the chart. Leave a value blank for a gap.');
  if (grid.structure && !grid.note)
    note.textContent =
      grid.structure.kind === 'flow'
        ? 'Edit positive link weights. Add or remove one flow at a time.'
        : 'Edit leaf values. Add or remove one top-level branch at a time.';
  const table = document.createElement('table');
  table.setAttribute('aria-label', 'Edit chart data');
  const header = table.createTHead().insertRow();
  function heading(label: string) {
    const th = document.createElement('th');
    th.scope = 'col';
    const inner = document.createElement('div');
    inner.textContent = label;
    th.append(inner);
    header.append(th);
    return inner;
  }
  if (!hideLabels) heading(grid.labelTitle);
  grid.columns.forEach((column, i) => {
    const h = heading(
      column.coordinate
        ? column.field && grid.count === 1
          ? column.field.charAt(0).toUpperCase() + column.field.slice(1) + ' · ' + column.coordinate
          : column.name + ' · ' + column.coordinate
        : column.name + (column.percent ? ' (%)' : ''),
    );
    if (!grid.slices && !grid.structure && !grid.pointList) {
      const index = column.dataset ?? i;
      if (!grid.heatmap && !grid.colorScale) h.prepend(dot(palette[index % palette.length]!));
      if (
        grid.count > (grid.minCount ?? 1) &&
        !(grid.pinnedFirst && index === 0) &&
        ((!scatter && !grid.range && !grid.dumbbell && !grid.candlestick && !grid.boxplot) ||
          grid.columns[i + 1]?.dataset !== index)
      )
        h.append(removal(column.name, index, edits));
    }
  });
  if (grid.slices && grid.count > 1) heading('');
  const body = table.createTBody();
  const pageSize = 40;
  let start = 0;
  function showRows() {
    const grid = edits.grid();
    if (!grid) return;
    body.replaceChildren();
    for (let i = start; i < Math.min(start + pageSize, grid.labels.length); i++) {
      const row = body.insertRow();
      const original = grid.labels[i]!;
      const label =
        original instanceof Date ? original.toISOString().slice(0, 19) : String(original);
      if (grid.structure) {
        const cell = row.insertCell();
        cell.className = 'structure-label';
        if (grid.colorScale) cell.textContent = label;
        else cell.append(dot(palette[grid.structure.indices[i]! % palette.length]!), label);
      } else if (!hideLabels) {
        const field = inputField(grid.labelTitle + ' ' + (i + 1), label, (input) => {
          const text = input.value.trim();
          if (!text) throw new Error('Enter a label.');
          const next =
            original instanceof Date
              ? new Date(text + 'Z')
              : typeof original === 'number'
                ? numberValue(text)
                : text;
          if (next instanceof Date && !Number.isFinite(next.getTime()))
            throw new Error('Enter a valid date.');
          edits.cell(input, i, -1, next);
          row
            .querySelectorAll('input.numeric')
            .forEach((item, j) =>
              item.setAttribute('aria-label', grid.columns[j]!.name + ', ' + text),
            );
          const remove = row.querySelector<HTMLButtonElement>('.delete');
          if (remove) {
            remove.title = 'Remove ' + text;
            remove.setAttribute('aria-label', remove.title);
          }
        });
        if (original instanceof Date) {
          field.type = 'datetime-local';
          field.step = '1';
        }
        const labelCell = row.insertCell();
        if (grid.slices) labelCell.append(dot(palette[i % palette.length]!));
        labelCell.append(field);
      }
      grid.columns.forEach((column, j) => {
        if (i >= column.values.length) {
          row.insertCell();
          return;
        }
        const number = column.values[i];
        const value =
          number == null
            ? ''
            : String(column.percent ? Number((number * 100).toPrecision(12)) : number);
        const cell = inputField(
          column.coordinate
            ? `${column.name}, ${column.coordinate} ${label}`
            : `${column.name}, ${label}`,
          value,
          (input) => {
            const raw = input.value.trim();
            const number =
              raw ||
              grid.slices ||
              grid.radar ||
              grid.range ||
              grid.dumbbell ||
              grid.candlestick ||
              grid.boxplot ||
              grid.gauge ||
              (grid.structure && !grid.colorScale && !grid.note?.includes('milestone')) ||
              hideLabels
                ? numberValue(raw)
                : null;
            if (
              (grid.slices ||
                grid.structure?.kind === 'branch' ||
                grid.radar ||
                column.percentStack ||
                column.coordinate === 'Size') &&
              number !== null &&
              number < 0
            )
              throw new Error('Enter a positive value or zero.');
            if (grid.structure?.kind === 'flow' && number !== null && number <= 0)
              throw new Error('Enter a positive link weight.');
            edits.cell(input, i, j, number !== null && column.percent ? number / 100 : number);
          },
        );
        cell.inputMode = 'decimal';
        cell.placeholder = '—';
        cell.className = 'numeric';
        row.insertCell().append(cell);
      });
      if (grid.slices && grid.count > 1) row.insertCell().append(removal(label, i, edits));
    }
    viewport.scrollTop = 0;
  }
  viewport.append(table);
  if (grid.labels.length > pageSize) {
    const back = document.createElement('button');
    const next = document.createElement('button');
    const range = document.createElement('span');
    back.textContent = 'Previous';
    next.textContent = 'Next';
    const page = (change: number) => {
      start += change * pageSize;
      range.textContent = `${start + 1}–${Math.min(grid.labels.length, start + pageSize)} of ${grid.labels.length}`;
      back.disabled = start === 0;
      next.disabled = start + pageSize >= grid.labels.length;
      showRows();
    };
    back.onclick = () => page(-1);
    next.onclick = () => page(1);
    note.replaceChildren(back, range, next);
    page(0);
  } else showRows();
}

export function renderPalette(
  panel: HTMLElement,
  grid: Grid | undefined,
  colors: readonly string[],
  edits: FieldEdits,
  opts?: { isColorScale?: boolean; labels?: readonly string[] },
) {
  const list = panel.querySelector<HTMLElement>('.colors')!;
  list.replaceChildren();
  const ctx = document.createElement('canvas').getContext('2d')!;
  const isScale = Boolean(grid?.heatmap || grid?.colorScale || opts?.isColorScale);
  panel.querySelector('header span')!.textContent = isScale
    ? 'Color scale'
    : opts?.labels
      ? 'Candle colors'
      : 'Series colors';
  panel.querySelector('footer')!.textContent = isScale
    ? 'Colors run from the lowest to the highest value across all entries.'
    : 'Colors repeat in order. Pick a swatch or enter a hex value.';
  const datasets = grid?.columns.filter(
    (c) =>
      !c.coordinate ||
      c.coordinate === 'X' ||
      c.coordinate === 'Low' ||
      c.coordinate === 'Start' ||
      c.coordinate === 'Open' ||
      c.coordinate === 'Min',
  );
  colors.forEach((color, i) => {
    const row = document.createElement('div');
    const picker = document.createElement('input');
    picker.type = 'color';
    const index = i + 1;
    picker.setAttribute('aria-label', 'Pick color ' + index);
    // A canvas normalizes valid CSS named and rgb() colors to a hex value.
    ctx.fillStyle = color;
    if (/^#[0-9a-f]{6}$/i.test(ctx.fillStyle)) picker.value = ctx.fillStyle;
    const text = inputField('Hex color ' + index, color, (input) => {
      if (!/^#?[a-f\d]{6}$/i.test(input.value))
        throw new Error('Use six hex digits, for example #5AA5FF.');
      const hex = '#' + input.value.replace('#', '').toUpperCase();
      edits.color(input, i, hex);
      picker.value = hex;
      const caret =
        (input.selectionStart ?? input.value.length) + (hex.length - input.value.length);
      input.value = hex;
      input.setSelectionRange(caret, caret);
    });
    text.spellcheck = false;
    picker.oninput = () => {
      const hex = picker.value.toUpperCase();
      edits.color(picker, i, hex);
      text.value = text.defaultValue = hex;
    };
    const label = document.createElement('span');
    label.textContent = isScale
      ? i === 0
        ? 'Lowest'
        : i === colors.length - 1
          ? 'Highest'
          : 'Band ' + index
      : String(
          opts?.labels?.[i] ??
            (grid?.structure
              ? grid.structure.names[i]
              : grid?.slices
                ? grid.labels[i]
                : datasets?.[i]?.name) ??
            'Color ' + index,
        );
    row.append(picker, label, text);
    list.append(row);
  });
}
