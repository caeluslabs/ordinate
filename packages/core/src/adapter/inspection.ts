import type { Rect } from '../layout/types.js';
import type { CanonicalOptions } from '../normalize/types.js';
import { containsPoint } from '../scene/bounds.js';
import { appendElement } from './append-element.js';

export interface Inspection {
  options: Pick<CanonicalOptions, 'axisPointer' | 'brush' | 'zoom'>;
  plot: () => Rect | undefined;
  commit: (box: Rect | null) => void;
  hideTooltip: () => void;
}

export function bindInspection(
  el: HTMLElement,
  local: (event: MouseEvent) => [number, number],
  { options, plot, commit, hideTooltip }: Inspection,
) {
  const { brush, axisPointer, zoom } = options;
  const ctrl = new AbortController();
  const { signal } = ctrl;
  const layer = (name: string, css: string) => {
    const node = appendElement(el, 'div');
    node.setAttribute('aria-hidden', 'true');
    node.dataset['ordinate'] = name;
    node.style.cssText =
      'display:none;position:absolute;pointer-events:none;box-sizing:border-box;z-index:2;' + css;
    return node;
  };
  const vertical =
    axisPointer && axisPointer !== 'y' ? layer('x', 'border-left:1px dashed #64748b') : null;
  const horizontal =
    axisPointer && axisPointer !== 'x' ? layer('y', 'border-top:1px dashed #64748b') : null;
  const region = brush
    ? layer('brush', 'background:rgba(37,99,235,.13);border:1px solid #2563eb')
    : null;
  const hide = () => {
    if (horizontal) horizontal.style.display = 'none';
    if (vertical) vertical.style.display = 'none';
  };
  const show = (node: HTMLElement | null, x: number, y: number, width: number, height: number) => {
    if (node)
      Object.assign(node.style, {
        display: 'block',
        left: x + 'px',
        top: y + 'px',
        width: width + 'px',
        height: height + 'px',
      });
  };
  const display = (r?: Rect) => {
    if (r) show(region, r.x, r.y, r.width, r.height);
    else if (region) region.style.display = 'none';
  };
  let start: { x: number; y: number; id: number } | undefined;
  let selection: Rect | undefined;
  let suppress = false;
  const previous = el.style.touchAction;
  const pan = zoom.enabled && zoom.pan;
  const cancel = () => {
    const active = start;
    start = undefined;
    if (active && el.hasPointerCapture?.(active.id)) el.releasePointerCapture(active.id);
    display(selection);
    hide();
  };
  const box = (e: PointerEvent) => {
    const p = plot();
    if (!p || !start) return;
    const [px, py] = local(e);
    const x = Math.max(p.x, Math.min(p.x + p.width, px)),
      y = Math.max(p.y, Math.min(p.y + p.height, py));
    const w = Math.abs(x - start.x),
      h = Math.abs(y - start.y);
    if ((brush !== 'y' && w < 4) || (brush !== 'x' && h < 4)) return;
    return {
      x: brush === 'y' ? p.x : Math.min(x, start.x),
      y: brush === 'x' ? p.y : Math.min(y, start.y),
      width: brush === 'y' ? p.width : w,
      height: brush === 'x' ? p.height : h,
    };
  };
  el.addEventListener(
    'pointermove',
    (e) => {
      if (start) {
        if (start.id !== e.pointerId) return;
        display(box(e));
        e.stopImmediatePropagation();
        return;
      }
      if (!axisPointer) return;
      if (e.buttons || e.pointerType === 'touch') return hide();
      const p = plot(),
        [x, y] = local(e);
      if (!p || !containsPoint(p, x, y)) return hide();
      show(vertical, x, p.y, 0, p.height);
      show(horizontal, p.x, y, p.width, 0);
    },
    { signal, capture: true },
  );
  if (axisPointer) el.addEventListener('pointerleave', hide, { signal });
  // Only the chart that owns this gesture should consume Escape. A chart
  // without a keyboard overlay still needs to accept programmatic focus.
  let addFocus = false;
  if (brush) {
    if (!pan) el.style.touchAction = brush === 'x' ? 'pan-y' : brush === 'y' ? 'pan-x' : 'none';
    el.addEventListener(
      'pointerdown',
      (e) => {
        suppress = false;
        if (start) {
          // Zoom's pinch handler needs both captures when a second finger arrives.
          if (zoom.enabled && !pan && e.pointerType === 'touch') start = undefined;
          cancel();
          return;
        }
        if (
          !e.isPrimary ||
          e.button !== 0 ||
          (pan && !e.shiftKey) ||
          (e.target instanceof Element &&
            e.target.closest('button,input,details,a,select,textarea'))
        )
          return;
        const p = plot(),
          [x, y] = local(e);
        if (!p || !containsPoint(p, x, y)) return;
        start = { x, y, id: e.pointerId };
        // Synthetic pointers cannot be captured, but still have a full event path.
        try {
          el.setPointerCapture?.(e.pointerId);
        } catch {
          /* already released */
        }
        if (!el.hasAttribute('tabindex')) {
          el.tabIndex = -1;
          addFocus = true;
        }
        // Firefox can move focus back to the surface during the default mouse action.
        e.preventDefault();
        el.focus({ preventScroll: true });
        hideTooltip();
        hide();
      },
      { signal, capture: true },
    );
    el.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== start?.id) return;
        const next = box(e);
        if (next) selection = next;
        cancel();
        if (next) {
          suppress = true;
          commit(next);
        }
      },
      { signal },
    );
    el.addEventListener(
      'click',
      (e) => {
        if (suppress && e.detail) {
          suppress = false;
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      { capture: true, signal },
    );
    for (const name of ['pointercancel', 'lostpointercapture'] as const)
      el.addEventListener(
        name,
        (e) => {
          if (e.pointerId === start?.id) cancel();
        },
        { signal },
      );
  }
  el.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape') return;
      if (start || selection) e.preventDefault();
      const selected = selection;
      selection = undefined;
      cancel();
      if (selected) commit(null);
    },
    { signal },
  );
  return {
    reset() {
      selection = undefined;
      cancel();
    },
    dispose() {
      ctrl.abort();
      cancel();
      if (addFocus && el.tabIndex === -1) el.removeAttribute('tabindex');
      if (brush && !pan) el.style.touchAction = previous;
      for (const node of [vertical, horizontal, region]) node?.remove();
    },
  };
}
