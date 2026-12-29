import { TABLE_DISCLOSURE_LIMIT, type AriaDataTable, type AriaHostState } from '../chart/a11y.js';
import type { LegendLayout } from '../layout/types.js';
import type { BrowserOverlay } from './dom-host.js';
import { appendElement as append } from './append-element.js';

const ARIA_ATTRS = [
  'role',
  'aria-roledescription',
  'aria-label',
  'aria-description',
  'tabindex',
] as const;

const SR_ONLY_CSS =
  'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;' +
  'clip:rect(0,0,0,0);white-space:nowrap;border:0;';

export function createAriaOverlay(
  el: HTMLElement,
  ensureRelativePosition: () => void,
): BrowserOverlay<AriaHostState> {
  let liveEl: HTMLDivElement | null = null;
  let tableEl: HTMLTableElement | null = null;
  let currentTable: AriaDataTable | undefined;
  let disclosure: HTMLDetailsElement | undefined;
  const doc = el.ownerDocument;
  let rendered: AriaDataTable | undefined;
  let cells: Text[] = [];
  let texts: string[] = [];
  const removeTable = (): void => {
    tableEl?.remove();
    tableEl = null;
    rendered = undefined;
    cells = [];
    texts = [];
  };

  const renderTable = (): void => {
    const data = currentTable;
    if (!data || (disclosure && !disclosure.open)) {
      removeTable();
      return;
    }
    ensureRelativePosition();
    if (!tableEl) {
      tableEl = append(disclosure ?? el, 'table');
      tableEl.style.cssText = SR_ONLY_CSS + 'table-layout:fixed;';
    }
    if (rendered === data) return;
    const count = data.rowCount ?? data.rows.length;
    const rows = data.rowAt ? undefined : data.rows;
    const rowAt = data.rowAt ?? ((i: number) => rows![i]!);
    // Pie rows can have an extra column in a mixed table.
    if (
      disclosure &&
      rendered &&
      rendered.rowCount === count &&
      ((data.rowAt && rendered.rowAt) ||
        (rows &&
          !rendered.rowAt &&
          rows.every((row, i) => row.length === rendered!.rows[i]!.length))) &&
      rendered.caption === data.caption &&
      rendered.headers.length === data.headers.length &&
      rendered.headers.every((h, i) => h === data.headers[i])
    ) {
      let k = 0;
      for (let i = 0; i < count; i++) {
        const row = rowAt(i);
        for (const text of row) {
          if (texts[k] !== text) cells[k]!.data = texts[k] = text;
          k++;
        }
      }
      rendered = data;
      return;
    }
    rendered = data;
    cells = [];
    texts = [];
    tableEl.replaceChildren();
    append(tableEl, 'caption').textContent = data.caption;
    const headRow = append(append(tableEl, 'thead'), 'tr');
    for (const header of data.headers) {
      const th = append(headRow, 'th');
      th.setAttribute('scope', 'col');
      th.textContent = header;
    }
    const tbody = doc.createElement('tbody');
    let k = 0;
    if (disclosure) {
      cells.length = texts.length = count * data.headers.length;
    }
    if (data.rowAt) {
      const template = doc.createElement('tr');
      for (let j = 0; j < data.headers.length; j++)
        append(template, 'td').appendChild(doc.createTextNode(''));
      for (let i = 0; i < count; i++) tbody.appendChild(template.cloneNode(true));
      // Visit text nodes directly. No cell wrappers or HTML parsing.
      const walker = doc.createTreeWalker(tbody, 4 /* SHOW_TEXT */);
      for (let i = 0; i < count; i++) {
        for (const text of rowAt(i)) {
          const node = walker.nextNode() as Text;
          node.data = texts[k] = text;
          cells[k++] = node;
        }
      }
    } else {
      for (const row of data.rows) {
        const tr = append(tbody, 'tr');
        for (const text of row) {
          const td = append(tr, 'td');
          if (disclosure) {
            texts[k] = text;
            cells[k++] = td.appendChild(doc.createTextNode(text));
          } else td.textContent = text;
        }
      }
    }
    tableEl.appendChild(tbody);
    cells.length = texts.length = k;
  };

  // Native disclosure preserves complete table semantics on demand, without eager DOM allocation.
  const syncTable = (data: AriaDataTable | undefined): void => {
    if (data === currentTable) return;
    currentTable = data;
    const count = data?.rowCount ?? data?.rows.length ?? 0;
    if (data && count > TABLE_DISCLOSURE_LIMIT) {
      if (!disclosure) {
        removeTable();
        ensureRelativePosition();
        disclosure = append(el, 'details');
        disclosure.style.cssText =
          'position:absolute;right:0;bottom:0;z-index:2;background:Canvas;color:CanvasText;' +
          'font:12px system-ui;padding:2px 4px;';
        append(disclosure, 'summary');
        disclosure.ontoggle = renderTable;
        const stop = (event: Event) => event.stopPropagation();
        disclosure.onclick = disclosure.onkeydown = disclosure.onpointermove = stop;
      }
      disclosure.firstElementChild!.textContent = `Data table (${count} rows)`;
    } else if (disclosure) {
      if (disclosure.contains(doc.activeElement)) el.focus();
      disclosure.ontoggle = null;
      disclosure.remove();
      disclosure = undefined;
      removeTable();
    }
    renderTable();
  };

  let prevAriaAttrs: (string | null)[] | undefined;
  let lastApplied: (string | null | undefined)[] | undefined;
  let lastAnnouncement: string | undefined;
  const setAttrs = (values: readonly (string | null | undefined)[]): void => {
    ARIA_ATTRS.forEach((attr, i) => {
      const value = values[i];
      if (lastApplied && lastApplied[i] === value) return;
      if (value == null) el.removeAttribute(attr);
      else el.setAttribute(attr, value);
    });
    lastApplied = [...values];
  };

  // Keep the same native controls through redraws, including the all-hidden state.
  const buttons: HTMLButtonElement[] = [];
  let previousItems: LegendLayout['items'] | undefined;
  const syncLegend = (state?: AriaHostState) => {
    const legend = state?.legend;
    // Buttons follow visual tab order. Track the focused series or slice across slot changes.
    const focused =
      previousItems === legend?.items ? -1 : buttons.findIndex((b) => b.matches(':focus'));
    const previous = previousItems?.[focused];
    previousItems = legend?.items;
    while (buttons.length > (legend?.items.length ?? 0)) buttons.pop()!.remove();
    if (!legend) {
      if (previous && state?.focusable) el.focus();
      return;
    }
    ensureRelativePosition();
    legend.items.forEach(({ x, y, width, height, id, label }, i) => {
      const button = (buttons[i] ??= append(el, 'button'));
      button.type = 'button';
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(!legend.hidden.has(id ?? label)));
      button.style.cssText = `position:absolute;pointer-events:none;background:transparent;border:0;padding:0;left:${x}px;top:${y}px;width:${width}px;height:${height}px`;
      button.onkeydown = (e) => {
        if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation();
      };
      button.onclick = (e) => {
        e.stopPropagation();
        legend.activate(x + width / 2, y + height / 2);
      };
    });
    if (previous) {
      const key = previous.id ?? previous.label;
      const next = legend.items.findIndex((item) => (item.id ?? item.label) === key);
      const index = next < 0 ? Math.min(focused, buttons.length - 1) : next;
      if (index !== focused) buttons[index]?.focus();
    }
  };
  const restoreAria = (): void => {
    syncLegend();
    liveEl?.remove();
    liveEl = null;
    lastAnnouncement = undefined;
    syncTable(undefined);
    if (prevAriaAttrs) setAttrs(prevAriaAttrs);
    prevAriaAttrs = undefined;
    lastApplied = undefined;
  };

  return {
    set(state) {
      if (!state) {
        restoreAria();
        return;
      }
      prevAriaAttrs ??= ARIA_ATTRS.map((attr) => el.getAttribute(attr));
      setAttrs([
        state.legend && state.role === 'img' ? 'group' : state.role,
        state.roleDescription,
        state.label,
        state.description || null,
        state.focusable ? '0' : prevAriaAttrs[4],
      ]);

      if (state.focusable || state.announcement.length > 0) {
        ensureRelativePosition();
        if (!liveEl) {
          liveEl = append(el, 'div');
          liveEl.setAttribute('aria-live', 'polite');
          liveEl.setAttribute('aria-atomic', 'true');
          liveEl.style.cssText = SR_ONLY_CSS;
          lastAnnouncement = undefined;
        }
        if (lastAnnouncement !== state.announcement) {
          liveEl.textContent = state.announcement;
          lastAnnouncement = state.announcement;
        }
      } else if (liveEl) {
        liveEl.remove();
        liveEl = null;
        lastAnnouncement = undefined;
      }

      syncLegend(state);
      syncTable(state.dataTable);
    },
    dispose: restoreAria,
  };
}
