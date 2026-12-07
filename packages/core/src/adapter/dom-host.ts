import { OrdinateError } from '../diagnostics/errors.js';

export interface PointerHandlers {
  onClick(x: number, y: number, event?: Event): void;
  onMove(x: number, y: number, event?: Event): void;
  onLeave(event?: Event): void;
}

/**
 * Isolates all browser DOM access (selector lookup, sizing, ResizeObserver, pointer events)
 * inside `src/adapter/` so `Chart` and everything above it stay DOM-free and headless-testable.
 */
export interface HostEnvironment {
  readonly element: HTMLElement;
  readonly devicePixelRatio: number;
  measure(fallbackAspectRatio?: number, minHeight?: number): { width: number; height: number };
  observeResize(callback: () => void): () => void;
  bindPointer(handlers: PointerHandlers): () => void;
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
  };
}
