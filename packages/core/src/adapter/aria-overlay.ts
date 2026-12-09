import type { AriaDataTable, AriaHostState } from '../chart/a11y.js';
import type { BrowserOverlay } from './dom-host.js';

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
  const append = <K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K) => {
    const child = doc.createElement(tag);
    parent.appendChild(child);
    return child;
  };

  const removeTable = (): void => {
    tableEl?.remove();
    tableEl = null;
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
      tableEl.style.cssText = SR_ONLY_CSS;
    }
    tableEl.replaceChildren();
    append(tableEl, 'caption').textContent = data.caption;
    const headRow = append(append(tableEl, 'thead'), 'tr');
    for (const header of data.headers) {
      const th = append(headRow, 'th');
      th.setAttribute('scope', 'col');
      th.textContent = header;
    }
    const tbody = append(tableEl, 'tbody');
    for (const cells of data.rows) {
      const tr = append(tbody, 'tr');
      for (const cell of cells) append(tr, 'td').textContent = cell;
    }
  };

  // Native disclosure preserves complete table semantics on demand, without eager DOM allocation.
  const syncTable = (data: AriaDataTable | undefined): void => {
    if (data === currentTable) return;
    currentTable = data;
    if (data && data.rows.length > 1000) {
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
      disclosure.firstElementChild!.textContent = `Data table (${data.rows.length} rows)`;
    } else if (disclosure) {
      if (disclosure.contains(doc.activeElement)) el.focus();
      disclosure.ontoggle = null;
      disclosure.remove();
      disclosure = undefined;
      removeTable();
    }
    renderTable();
  };

  let prevAriaAttrs: Map<string, string | null> | null = null;

  const restoreAria = (): void => {
    liveEl?.remove();
    liveEl = null;
    syncTable(undefined);
    if (prevAriaAttrs) {
      for (const [attr, prev] of prevAriaAttrs) {
        if (prev === null) el.removeAttribute(attr);
        else el.setAttribute(attr, prev);
      }
      prevAriaAttrs = null;
    }
  };

  return {
    set(state) {
      if (!state) {
        restoreAria();
        return;
      }
      if (!prevAriaAttrs) {
        prevAriaAttrs = new Map();
        for (const attr of ARIA_ATTRS) prevAriaAttrs.set(attr, el.getAttribute(attr));
      }
      const values = [
        state.role,
        state.roleDescription,
        state.label,
        state.description || null,
        state.focusable ? '0' : prevAriaAttrs.get('tabindex'),
      ];
      ARIA_ATTRS.forEach((attr, i) => {
        const value = values[i];
        if (value == null) el.removeAttribute(attr);
        else el.setAttribute(attr, value);
      });

      if (state.focusable || state.announcement.length > 0) {
        ensureRelativePosition();
        if (!liveEl) {
          liveEl = doc.createElement('div');
          liveEl.setAttribute('aria-live', 'polite');
          liveEl.setAttribute('aria-atomic', 'true');
          liveEl.style.cssText = SR_ONLY_CSS;
          el.appendChild(liveEl);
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
