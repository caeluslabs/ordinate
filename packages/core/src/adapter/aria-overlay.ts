import { TABLE_DISCLOSURE_LIMIT, type AriaDataTable, type AriaHostState } from '../chart/a11y.js';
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
  const removeTable = (): void => {
    tableEl?.remove();
    tableEl = null;
    rendered = undefined;
    cells = [];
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
    const rows = data.rows;
    // Retain the native table and accessibility tree when only cell values change.
    const old = rendered?.rows;
    if (
      disclosure &&
      old &&
      rendered &&
      rendered.caption === data.caption &&
      rendered.headers.length === data.headers.length &&
      rendered.headers.every((h, i) => h === data.headers[i]) &&
      old.length === rows.length &&
      rows.every((r, i) => r.length === old[i]!.length)
    ) {
      let k = 0;

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!;
        for (let j = 0; j < row.length; j++, k++) {
          if (row[j] !== old[i]![j]) cells[k]!.data = row[j]!;
        }
      }
      rendered = data;
      return;
    }
    rendered = data;
    cells = [];
    tableEl.replaceChildren();
    append(tableEl, 'caption').textContent = data.caption;
    const headRow = append(append(tableEl, 'thead'), 'tr');
    for (const header of data.headers) {
      const th = append(headRow, 'th');
      th.setAttribute('scope', 'col');
      th.textContent = header;
    }
    const tbody = append(tableEl, 'tbody');
    for (const row of rows) {
      const tr = append(tbody, 'tr');
      for (const cell of row) {
        const td = append(tr, 'td');
        if (disclosure) cells.push(td.appendChild(doc.createTextNode(cell)));
        else td.textContent = cell;
      }
    }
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
  const setAttrs = (values: readonly (string | null | undefined)[]): void => {
    ARIA_ATTRS.forEach((attr, i) => {
      const value = values[i];
      if (value == null) el.removeAttribute(attr);
      else el.setAttribute(attr, value);
    });
  };

  const restoreAria = (): void => {
    liveEl?.remove();
    liveEl = null;
    syncTable(undefined);
    if (prevAriaAttrs) setAttrs(prevAriaAttrs);
    prevAriaAttrs = undefined;
  };

  return {
    set(state) {
      if (!state) {
        restoreAria();
        return;
      }
      prevAriaAttrs ??= ARIA_ATTRS.map((attr) => el.getAttribute(attr));
      setAttrs([
        state.role,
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
        }
        liveEl.textContent = state.announcement;
      } else if (liveEl) {
        liveEl.remove();
        liveEl = null;
      }

      syncTable(state.dataTable);
    },
    dispose: restoreAria,
  };
}
