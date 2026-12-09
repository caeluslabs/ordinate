import { clampTooltipPosition, type TooltipState } from '../chart/tooltip.js';
import type { BrowserOverlay } from './dom-host.js';

export function createTooltipOverlay(
  el: HTMLElement,
  ensureRelativePosition: () => void,
): BrowserOverlay<TooltipState> {
  let tipEl: HTMLDivElement | null = null;
  let guideEl: HTMLDivElement | null = null;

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

  return {
    set(state) {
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
    dispose() {
      tipEl?.remove();
      guideEl?.remove();
      tipEl = null;
      guideEl = null;
    },
  };
}
