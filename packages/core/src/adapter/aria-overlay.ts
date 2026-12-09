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
  let lastTableRef: AriaDataTable | undefined;
  let prevAriaAttrs: Map<string, string | null> | null = null;

  const restoreAria = (): void => {
    liveEl?.remove();
    tableEl?.remove();
    liveEl = null;
    tableEl = null;
    lastTableRef = undefined;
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
      el.setAttribute('role', state.role);
      el.setAttribute('aria-roledescription', state.roleDescription);
      el.setAttribute('aria-label', state.label);
      if (state.description) el.setAttribute('aria-description', state.description);
      else el.removeAttribute('aria-description');
      if (state.focusable) {
        el.setAttribute('tabindex', '0');
      } else {
        const origTab = prevAriaAttrs.get('tabindex');
        if (origTab === null || origTab === undefined) el.removeAttribute('tabindex');
        else el.setAttribute('tabindex', origTab);
      }

      const doc = el.ownerDocument;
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

      if (state.dataTable) {
        if (state.dataTable !== lastTableRef || !tableEl) {
          ensureRelativePosition();
          if (!tableEl) {
            tableEl = doc.createElement('table');
            tableEl.style.cssText = SR_ONLY_CSS;
            el.appendChild(tableEl);
          }
          tableEl.replaceChildren();
          const caption = doc.createElement('caption');
          caption.textContent = state.dataTable.caption;
          tableEl.appendChild(caption);

          const thead = doc.createElement('thead');
          const headRow = doc.createElement('tr');
          for (const header of state.dataTable.headers) {
            const th = doc.createElement('th');
            th.setAttribute('scope', 'col');
            th.textContent = header;
            headRow.appendChild(th);
          }
          thead.appendChild(headRow);
          tableEl.appendChild(thead);

          const tbody = doc.createElement('tbody');
          for (const cells of state.dataTable.rows) {
            const tr = doc.createElement('tr');
            for (const cell of cells) {
              const td = doc.createElement('td');
              td.textContent = cell;
              tr.appendChild(td);
            }
            tbody.appendChild(tr);
          }
          tableEl.appendChild(tbody);
          lastTableRef = state.dataTable;
        }
      } else if (tableEl) {
        tableEl.remove();
        tableEl = null;
        lastTableRef = undefined;
      }
    },
    dispose: restoreAria,
  };
}
