import { clampTooltipPosition, type TooltipState } from '../chart/tooltip.js';
import type { BrowserOverlay } from './dom-host.js';
import { appendElement } from './append-element.js';

export function createTooltipOverlay(
  el: HTMLElement,
  ensureRelativePosition: () => void,
): BrowserOverlay<TooltipState> {
  let tipEl: HTMLDivElement | null = null;
  let guideEl: HTMLDivElement | null = null;

  // A pointer tooltip must be dismissible even if focus is outside the chart.
  const hide = () => {
    if (tipEl) tipEl.style.display = 'none';
    if (guideEl) guideEl.style.display = 'none';
    el.ownerDocument.removeEventListener?.('keydown', dismiss);
  };
  const dismiss = (event: KeyboardEvent) => {
    if (event.key === 'Escape') hide();
  };

  const createOverlay = (css: string): HTMLDivElement => {
    const node = appendElement(el, 'div');
    node.setAttribute('aria-hidden', 'true');
    node.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;display:none;' + css;
    return node;
  };

  return {
    set(state) {
      if (!state) return hide();
      if (!tipEl || tipEl.style.display === 'none')
        el.ownerDocument.addEventListener?.('keydown', dismiss);
      ensureRelativePosition();
      const guide = (guideEl ??= createOverlay('z-index:1;opacity:0.5;'));
      const tip = (tipEl ??= createOverlay(
        'z-index:10;padding:7px 10px;border-radius:8px;border:1px solid transparent;' +
          'font:12px/1.4 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;' +
          'box-shadow:0 8px 20px rgba(15,23,42,0.22);max-width:min(260px,calc(100% - 12px));overflow-wrap:anywhere;',
      ));
      // Pointer movement over the tooltip must not retarget the plot underneath.
      tip.style.pointerEvents = state.preferAbove ? 'none' : 'auto';
      tip.onpointermove = (event) => event.stopPropagation();
      if (state.guide) {
        const g = state.guide;
        const vert = g.orientation === 'vertical';
        guide.style.display = 'block';
        guide.style.transform = `translate3d(${Math.round(g.x)}px,${Math.round(g.y)}px,0)`;
        const length = `${g.length}px`;
        const border = `1px dashed ${state.theme.muted}`;
        guide.style.width = vert ? '0' : length;
        guide.style.height = vert ? length : '0';
        guide.style.borderLeft = vert ? border : 'none';
        guide.style.borderTop = vert ? 'none' : border;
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
        tip.style.whiteSpace = 'normal';
        tip.style.overflowWrap = 'anywhere';
        if (state.title !== undefined) {
          const head = appendElement(tip, 'div');
          head.style.cssText = 'font-weight:600;margin-bottom:3px;';
          head.style.color = state.theme.text;
          head.textContent = state.title;
        }
        for (const r of state.rows ?? []) {
          const line = appendElement(tip, 'div');
          line.style.cssText = 'display:flex;align-items:center;gap:6px;';
          const dot = appendElement(line, 'span');
          dot.style.cssText = 'width:8px;height:8px;border-radius:50%;flex:none;';
          dot.style.background = r.color;
          if (r.label) {
            const lbl = appendElement(line, 'span');
            lbl.style.color = state.theme.muted;
            lbl.textContent = r.label;
          }
          const val = appendElement(line, 'span');
          val.style.cssText =
            'margin-left:auto;font-weight:600;padding-left:8px;white-space:nowrap;';
          val.textContent = r.value;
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
        12,
        6,
        state.preferAbove,
      );
      // Extend the hover target across the gap so slow pointer travel also works.
      if (!state.preferAbove) {
        const side = pos.x > state.x ? 'right' : 'left';
        appendElement(tip, 'span').style.cssText =
          `position:absolute;top:0;bottom:0;width:13px;${side}:100%`;
      }
      tip.style.transform = `translate3d(${pos.x}px,${pos.y}px,0)`;
    },
    dispose() {
      hide();
      tipEl?.remove();
      guideEl?.remove();
      tipEl = null;
      guideEl = null;
    },
  };
}
