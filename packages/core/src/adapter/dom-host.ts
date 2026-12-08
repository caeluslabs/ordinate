import type { FrameRequestFn } from '../animate/reconciler.js';
import type { AriaDataTable, AriaHostState } from '../chart/a11y.js';
import { clampTooltipPosition, type TooltipState } from '../chart/tooltip.js';
import { OrdinateError } from '../diagnostics/errors.js';

export interface PointerHandlers {
  onClick(x: number, y: number, event?: Event): void;
  onMove(x: number, y: number, event?: Event): void;
  onLeave(event?: Event): void;
}

export interface KeyboardHandlers {
  onKey(key: string, event?: Event): void;
  onBlur(event?: Event): void;
}

interface FontFaceSetLike {
  readonly status?: string;
  readonly ready?: Promise<unknown>;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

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

/**
 * Isolates all browser DOM access (selector lookup, sizing, ResizeObserver, pointer/keyboard events,
 * ARIA overlays, font loading) inside `src/adapter/` so `Chart` and everything above it stay DOM-free.
 */
export interface HostEnvironment {
  readonly element: HTMLElement;
  readonly devicePixelRatio: number;
  measure(fallbackAspectRatio?: number, minHeight?: number): { width: number; height: number };
  observeResize(callback: () => void): () => void;
  observeDpr?(callback: () => void): () => void;
  bindPointer(handlers: PointerHandlers): () => void;
  bindKeyboard?(handlers: KeyboardHandlers): () => void;
  setTooltip?(state: TooltipState | null): void;
  setAria?(state: AriaHostState | null): void;
  setCursor?(cursor: string): void;
  onFontsReady?(callback: () => void): () => void;
  /** Optional animation frame scheduler; omitted in headless/SSR hosts for immediate rendering. */
  requestFrame?: FrameRequestFn;
  now?(): number;
  prefersReducedMotion?(): boolean;
  dispose?(): void;
}

export function createBrowserHost(container: string | HTMLElement): HostEnvironment {
  let element: HTMLElement | null;
  if (typeof container === 'string') {
    if (typeof document === 'undefined') {
      throw new OrdinateError('unsupported', 'CSS selector container requires a DOM document');
    }
    element = document.querySelector<HTMLElement>(container);
    if (!element) {
      throw new OrdinateError('invalid-option', `Container element '${container}' was not found`);
    }
  } else if (container && typeof container === 'object') {
    element = container;
  } else {
    throw new OrdinateError('invalid-option', 'Container must be a CSS selector or HTMLElement');
  }

  const el = element;
  let tipEl: HTMLDivElement | null = null;
  let guideEl: HTMLDivElement | null = null;
  let liveEl: HTMLDivElement | null = null;
  let tableEl: HTMLTableElement | null = null;
  let lastTableRef: AriaDataTable | undefined;
  let prevAriaAttrs: Map<string, string | null> | null = null;
  let prevPosition: string | null = null;
  let prevCursor: string | null = null;

  const ensureRelativePosition = (): void => {
    if (prevPosition === null && typeof window !== 'undefined') {
      if (window.getComputedStyle(el).position === 'static') {
        prevPosition = el.style.position;
        el.style.position = 'relative';
      }
    }
  };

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

  const ensureOverlay = (): { tip: HTMLDivElement; guide: HTMLDivElement } => {
    const doc = el.ownerDocument;
    ensureRelativePosition();
    if (!guideEl) {
      guideEl = doc.createElement('div');
      guideEl.setAttribute('aria-hidden', 'true');
      guideEl.style.cssText =
        'position:absolute;top:0;left:0;pointer-events:none;display:none;z-index:1;opacity:0.5;';
      el.appendChild(guideEl);
    }
    if (!tipEl) {
      tipEl = doc.createElement('div');
      tipEl.setAttribute('aria-hidden', 'true');
      tipEl.style.cssText =
        'position:absolute;top:0;left:0;pointer-events:none;display:none;z-index:10;' +
        'padding:7px 10px;border-radius:8px;border:1px solid transparent;' +
        'font:12px/1.4 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;' +
        'box-shadow:0 8px 20px rgba(15,23,42,0.22);max-width:260px;';
      el.appendChild(tipEl);
    }
    return { tip: tipEl, guide: guideEl };
  };

  const localPoint = (e: PointerEvent | MouseEvent): [number, number] => {
    const rect = el.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  return {
    element: el,
    get devicePixelRatio() {
      return typeof window !== 'undefined' && window.devicePixelRatio > 0
        ? window.devicePixelRatio
        : 1;
    },
    measure(aspectRatio = 16 / 9, minHeight = 0) {
      const rect = el.getBoundingClientRect();
      const width = rect.width || el.clientWidth || 0;
      let height = rect.height || el.clientHeight || 0;
      if (height <= 0 && width > 0 && aspectRatio > 0) {
        height = Math.max(minHeight, Math.round(width / aspectRatio));
      }
      return { width, height };
    },
    observeResize(callback) {
      if (typeof ResizeObserver === 'undefined') return () => {};
      const ro = new ResizeObserver(() => callback());
      ro.observe(el);
      return () => ro.disconnect();
    },
    observeDpr(callback) {
      if (typeof window === 'undefined') return () => {};
      const readDpr = (): number => (window.devicePixelRatio > 0 ? window.devicePixelRatio : 1);
      let current = readDpr();
      let mql: MediaQueryList | null = null;
      let dpRo: ResizeObserver | null = null;
      let active = true;
      const detachMql = (): void => {
        if (mql) {
          mql.removeEventListener?.('change', check);
          mql = null;
        }
      };
      const armMql = (): void => {
        detachMql();
        if (!active || typeof window.matchMedia !== 'function') return;
        mql = window.matchMedia(`(resolution: ${current}dppx)`);
        mql.addEventListener?.('change', check);
      };
      function check(): void {
        if (!active) return;
        const next = readDpr();
        if (next === current) return;
        current = next;
        armMql();
        callback();
      }
      armMql();
      window.addEventListener?.('resize', check);
      if (typeof ResizeObserver !== 'undefined') {
        try {
          dpRo = new ResizeObserver(check);
          dpRo.observe(el, { box: 'device-pixel-content-box' });
        } catch {
          dpRo?.disconnect();
          dpRo = null;
        }
      }
      return () => {
        active = false;
        detachMql();
        dpRo?.disconnect();
        dpRo = null;
        window.removeEventListener?.('resize', check);
      };
    },
    bindPointer(handlers) {
      const handleClick = (e: MouseEvent) => {
        const [x, y] = localPoint(e);
        handlers.onClick(x, y, e);
      };
      const handleMove = (e: PointerEvent) => {
        const [x, y] = localPoint(e);
        handlers.onMove(x, y, e);
      };
      const handleLeave = (e: PointerEvent) => handlers.onLeave(e);
      el.addEventListener('click', handleClick);
      el.addEventListener('pointermove', handleMove);
      el.addEventListener('pointerleave', handleLeave);
      return () => {
        el.removeEventListener('click', handleClick);
        el.removeEventListener('pointermove', handleMove);
        el.removeEventListener('pointerleave', handleLeave);
      };
    },
    bindKeyboard(handlers) {
      const handleKey = (e: KeyboardEvent) => handlers.onKey(e.key, e);
      const handleBlur = (e: FocusEvent) => handlers.onBlur(e);
      el.addEventListener('keydown', handleKey);
      el.addEventListener('blur', handleBlur);
      return () => {
        el.removeEventListener('keydown', handleKey);
        el.removeEventListener('blur', handleBlur);
      };
    },
    setAria(state) {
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
    onFontsReady(callback) {
      const docFonts = (el.ownerDocument as unknown as { fonts?: FontFaceSetLike } | undefined)
        ?.fonts;
      const globalFonts =
        typeof document !== 'undefined'
          ? (document as unknown as { fonts?: FontFaceSetLike }).fonts
          : undefined;
      const fonts = docFonts ?? globalFonts;
      if (!fonts) return () => {};
      let active = true;
      const fire = () => {
        if (active) callback();
      };
      if (fonts.status !== 'loaded' && fonts.ready) {
        void fonts.ready.then(fire, () => {});
      }
      fonts.addEventListener?.('loadingdone', fire);
      return () => {
        active = false;
        fonts.removeEventListener?.('loadingdone', fire);
      };
    },
    setTooltip(state) {
      if (!state) {
        if (tipEl) tipEl.style.display = 'none';
        if (guideEl) guideEl.style.display = 'none';
        return;
      }
      const { tip, guide } = ensureOverlay();
      const doc = el.ownerDocument;
      if (state.guide) {
        const g = state.guide;
        const vert = g.orientation === 'vertical';
        guide.style.display = 'block';
        guide.style.transform = `translate3d(${Math.round(g.x)}px,${Math.round(g.y)}px,0)`;
        guide.style.width = vert ? '0' : `${g.length}px`;
        guide.style.height = vert ? `${g.length}px` : '0';
        guide.style.borderLeft = vert ? `1px dashed ${state.theme.muted}` : 'none';
        guide.style.borderTop = vert ? 'none' : `1px dashed ${state.theme.muted}`;
      } else {
        guide.style.display = 'none';
      }

      tip.style.background = state.theme.background;
      tip.style.color = state.theme.text;
      tip.style.borderColor = state.theme.border;
      tip.replaceChildren();

      if (state.text !== undefined) {
        tip.style.whiteSpace = 'pre-line';
        tip.textContent = state.text;
      } else {
        tip.style.whiteSpace = 'nowrap';
        if (state.title !== undefined) {
          const head = doc.createElement('div');
          head.style.cssText = 'font-weight:600;margin-bottom:3px;';
          head.style.color = state.theme.text;
          head.textContent = state.title;
          tip.appendChild(head);
        }
        for (const r of state.rows ?? []) {
          const line = doc.createElement('div');
          line.style.cssText = 'display:flex;align-items:center;gap:6px;';
          const dot = doc.createElement('span');
          dot.style.cssText = 'width:8px;height:8px;border-radius:50%;flex:none;';
          dot.style.background = r.color;
          line.appendChild(dot);
          if (r.label) {
            const lbl = doc.createElement('span');
            lbl.style.color = state.theme.muted;
            lbl.textContent = r.label;
            line.appendChild(lbl);
          }
          const val = doc.createElement('span');
          val.style.cssText = 'margin-left:auto;font-weight:600;padding-left:8px;';
          val.textContent = r.value;
          line.appendChild(val);
          tip.appendChild(line);
        }
      }

      tip.style.display = 'block';
      const pos = clampTooltipPosition(
        state.x,
        state.y,
        tip.offsetWidth,
        tip.offsetHeight,
        state.width,
        state.height,
      );
      tip.style.transform = `translate3d(${pos.x}px,${pos.y}px,0)`;
    },
    setCursor(cursor) {
      if (cursor) {
        prevCursor ??= el.style.cursor;
        el.style.cursor = cursor;
      } else if (prevCursor !== null) {
        el.style.cursor = prevCursor;
        prevCursor = null;
      }
    },
    ...(typeof window !== 'undefined' &&
      typeof window.requestAnimationFrame === 'function' && {
        requestFrame(cb) {
          const id = window.requestAnimationFrame(cb);
          return () => window.cancelAnimationFrame(id);
        },
      }),
    now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    prefersReducedMotion: () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    dispose() {
      tipEl?.remove();
      guideEl?.remove();
      tipEl = null;
      guideEl = null;
      restoreAria();
      if (prevPosition !== null) {
        el.style.position = prevPosition;
        prevPosition = null;
      }
      if (prevCursor !== null) {
        el.style.cursor = prevCursor;
        prevCursor = null;
      }
    },
  };
}
