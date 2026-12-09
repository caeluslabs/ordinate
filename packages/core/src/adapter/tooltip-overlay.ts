import { clampTooltipPosition, type TooltipState } from '../chart/tooltip.js';
import type { BrowserOverlay } from './dom-host.js';
import { appendElement } from './append-element.js';

export function createTooltipOverlay(
  el: HTMLElement,
  ensureRelativePosition: () => void,
): BrowserOverlay<TooltipState> {
  let tipEl: HTMLDivElement | null = null;
  let guideEl: HTMLDivElement | null = null;

  const ensureOverlay = (): { tip: HTMLDivElement; guide: HTMLDivElement } => {
    ensureRelativePosition();
    if (!guideEl) {
      guideEl = appendElement(el, 'div');
      guideEl.setAttribute('aria-hidden', 'true');
      guideEl.style.cssText =
        'position:absolute;top:0;left:0;pointer-events:none;display:none;z-index:1;opacity:0.5;';
    }
    if (!tipEl) {
      tipEl = appendElement(el, 'div');
      tipEl.setAttribute('aria-hidden', 'true');
      tipEl.style.cssText =
        'position:absolute;top:0;left:0;pointer-events:none;display:none;z-index:10;' +
        'padding:7px 10px;border-radius:8px;border:1px solid transparent;' +
        'font:12px/1.4 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;' +
        'box-shadow:0 8px 20px rgba(15,23,42,0.22);max-width:260px;';
    }
    return { tip: tipEl, guide: guideEl };
  };

  return {
    set(state) {
      if (!state) {
        for (const node of [tipEl, guideEl]) {
          if (node) node.style.display = 'none';
        }
        return;
      }
      const { tip, guide } = ensureOverlay();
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
          val.style.cssText = 'margin-left:auto;font-weight:600;padding-left:8px;';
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
      );
      tip.style.transform = `translate3d(${pos.x}px,${pos.y}px,0)`;
    },
    dispose() {
      tipEl?.remove();
      guideEl?.remove();
      tipEl = null;
      guideEl = null;
    },
  };
}
