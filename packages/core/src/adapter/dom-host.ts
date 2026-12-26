import type { bindInspection, Inspection } from './inspection.js';
import type { bindZoom } from './zoom.js';
import type { ViewGesture } from '../chart/viewport.js';
import type { NormalizedZoom } from '../normalize/types.js';
import type { FrameRequestFn } from '../animate/reconciler.js';
import type { AriaHostState } from '../chart/a11y.js';
import type { TooltipState } from '../chart/tooltip.js';
import type { Registry } from '../registry/registry.js';
import { fail } from '../diagnostics/errors.js';

export interface PointerHandlers {
  onDown?(x: number, y: number, event?: Event): boolean | void;
  onUp?(x: number, y: number, event?: Event): void;
  onClick(x: number, y: number, event?: Event, pointerType?: string): void;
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

export interface BrowserOverlay<State> {
  set(state: State | null): void;
  dispose(): void;
}

type OverlayComponent<State> = {
  createOverlay(el: HTMLElement, ensureRelativePosition: () => void): BrowserOverlay<State>;
};

/**
 * Isolates all browser DOM access (selector lookup, sizing, ResizeObserver, pointer/keyboard events,
 * ARIA overlays, font loading) inside `src/adapter/` so `Chart` and everything above it stay DOM-free.
 */
export interface ZoomBindingOptions {
  readonly brush?: boolean;
  readonly touchAction?: string;
  readonly getAxes?: () => ReadonlyMap<string, { readonly position: string }> | undefined;
  readonly onGestureStart?: () => void;
}

export interface HostEnvironment {
  readonly element: HTMLElement;
  readonly devicePixelRatio: number;
  measure(fallbackAspectRatio?: number, minHeight?: number): { width: number; height: number };
  observeResize(callback: () => void): () => void;
  observeDpr?(callback: () => void): () => void;
  bindInspection?(config: Inspection): ReturnType<typeof bindInspection>;
  bindZoom?(
    zoom: NormalizedZoom,
    inside: (x: number, y: number) => boolean,
    move: (gesture?: ViewGesture) => boolean,
    options?: ZoomBindingOptions,
  ): () => void;
  bindPointer(handlers: PointerHandlers): () => void;
  bindKeyboard?(handlers: KeyboardHandlers): () => void;
  setTooltip?(state: TooltipState | null): void;
  setOutsideDismiss?(callback: (() => void) | null): void;
  setAria?(state: AriaHostState | null): void;
  setCursor?(cursor: string): void;
  onFontsReady?(callback: () => void): () => void;
  /** Optional animation frame scheduler; omitted in headless/SSR hosts for immediate rendering. */
  requestFrame?: FrameRequestFn;
  now?(): number;
  prefersReducedMotion?(): boolean;
  dispose?(): void;
}

export function createBrowserHost(
  container: string | HTMLElement,
  registry: Registry,
): HostEnvironment {
  let element: HTMLElement | null;
  if (typeof container === 'string') {
    if (typeof document === 'undefined') {
      fail('unsupported', 'CSS selector container requires a DOM document');
    }
    element = document.querySelector<HTMLElement>(container);
    if (!element) {
      fail('invalid-option', `Container element '${container}' was not found`);
    }
  } else if (container && typeof container === 'object') {
    element = container;
  } else {
    fail('invalid-option', 'Container must be a CSS selector or HTMLElement');
  }

  const el = element;
  let tip: BrowserOverlay<TooltipState> | undefined;
  let aria: BrowserOverlay<AriaHostState> | undefined;
  let prevPosition: string | null = null;
  let prevCursor: string | null = null;
  let stopOutside: (() => void) | null = null;
  let zoomSuppress = false;

  const ensureRelativePosition = (): void => {
    if (prevPosition === null && typeof window !== 'undefined') {
      if (window.getComputedStyle(el).position === 'static') {
        prevPosition = el.style.position;
        el.style.position = 'relative';
      }
    }
  };

  const localPoint = (e: PointerEvent | MouseEvent): [number, number] => {
    const rect = el.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  const setCursor = (cursor: string): void => {
    if (cursor) {
      prevCursor ??= el.style.cursor;
      el.style.cursor = cursor;
    } else if (prevCursor !== null) {
      el.style.cursor = prevCursor;
      prevCursor = null;
    }
  };

  function listen<K extends keyof HTMLElementEventMap>(
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void,
  ) {
    el.addEventListener(type, handler);
    return () => el.removeEventListener(type, handler);
  }

  const readDpr = () => {
    const dpr = globalThis.window?.devicePixelRatio;
    return dpr > 0 ? dpr : 1;
  };

  return {
    element: el,
    get devicePixelRatio() {
      return readDpr();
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
      let current = readDpr();
      let mql: MediaQueryList | undefined;
      let dpRo: ResizeObserver | undefined;
      let active = true;
      const detachMql = () => mql?.removeEventListener?.('change', check);
      const armMql = (): void => {
        detachMql();
        mql = window.matchMedia?.(`(resolution: ${current}dppx)`);
        mql?.addEventListener?.('change', check);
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
          dpRo = undefined;
        }
      }
      return () => {
        active = false;
        detachMql();
        dpRo?.disconnect();
        window.removeEventListener?.('resize', check);
      };
    },
    bindInspection(config) {
      ensureRelativePosition();
      return registry
        .require<{ bindInspection: typeof bindInspection }>(
          'component',
          config.options.brush ? 'brush' : 'axisPointer',
        )
        .bindInspection(el, localPoint, config);
    },
    bindZoom(...args) {
      return registry
        .require<{ bindZoom: typeof bindZoom }>('component', 'zoom')
        .bindZoom(el, localPoint, setCursor, args[0], args[1], args[2], args[3], (blocked) => {
          zoomSuppress = blocked;
        });
    },
    bindPointer(handlers) {
      // WebKit can report a touch-generated click as a mouse event.
      let downType = '';
      let capturedId: number | null = null;
      const releaseCapture = (): void => {
        if (capturedId === null) return;
        const id = capturedId;
        capturedId = null;
        try {
          if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
        } catch {
          // Already released or detached.
        }
      };
      const stops = [
        listen('pointerdown', (e) => {
          if (e.isPrimary === false) return;
          downType = e.pointerType;
          if (handlers.onDown?.(...localPoint(e), e) === true && typeof e.pointerId === 'number') {
            try {
              el.setPointerCapture?.(e.pointerId);
              capturedId = e.pointerId;
            } catch {
              // Synthetic or detached pointers can reject capture.
            }
          }
        }),
        listen('pointerup', (e) => {
          if (e.isPrimary !== false) {
            releaseCapture();
            handlers.onUp?.(...localPoint(e), e);
          }
        }),
        listen('click', (e) => {
          const pt = downType || ('pointerType' in e ? (e as PointerEvent).pointerType : '');
          downType = '';
          if (zoomSuppress) {
            zoomSuppress = false;
            return;
          }
          handlers.onClick(...localPoint(e), e, pt);
        }),
        listen('pointermove', (e) => {
          if (e.isPrimary !== false) handlers.onMove(...localPoint(e), e);
        }),
        listen('pointerleave', (e) => handlers.onLeave(e)),
        listen('pointercancel', (e) => {
          downType = '';
          releaseCapture();
          handlers.onUp?.(0, 0, e);
          handlers.onLeave(e);
        }),
        listen('lostpointercapture', (e) => {
          if (capturedId !== null && e.pointerId === capturedId) {
            capturedId = null;
            handlers.onUp?.(0, 0, e);
          }
        }),
      ];
      return () => {
        releaseCapture();
        for (const s of stops) s();
      };
    },
    setOutsideDismiss(callback) {
      stopOutside?.();
      stopOutside = null;
      if (!callback) return;
      const doc = el.ownerDocument ?? (typeof document !== 'undefined' ? document : undefined);
      if (!doc?.addEventListener) return;
      const onDown = (e: Event) => {
        const target = e.target;
        if (target && typeof el.contains === 'function' && el.contains(target as Node)) return;
        callback();
      };
      doc.addEventListener('pointerdown', onDown, true);
      stopOutside = () => doc.removeEventListener('pointerdown', onDown, true);
    },
    bindKeyboard(handlers) {
      const key = listen('keydown', (e) => handlers.onKey(e.key, e));
      const blur = listen('blur', (e) => handlers.onBlur(e));
      return () => {
        key();
        blur();
      };
    },
    setAria(state) {
      if (state && !aria) {
        aria = registry
          .get<OverlayComponent<AriaHostState>>('component', 'a11y')
          ?.createOverlay(el, ensureRelativePosition);
      }
      aria?.set(state);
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
      if (state && !tip) {
        tip = registry
          .get<OverlayComponent<TooltipState>>('component', 'tooltip')
          ?.createOverlay(el, ensureRelativePosition);
      }
      tip?.set(state);
    },
    setCursor,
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
      stopOutside?.();
      stopOutside = null;
      tip?.dispose();
      aria?.dispose();
      tip = undefined;
      aria = undefined;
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
