import { createAnimator, shouldAnimate } from '../animate/reconciler.js';
import { bindInspection } from '../adapter/inspection.js';
import { bindZoom } from '../adapter/zoom.js';
import { applyZoomRanges, changeView, viewRanges } from '../chart/viewport.js';
import {
  buildSliderNodes,
  hitTestSlider,
  resolveSliderState,
  sliderDragRange,
} from '../chart/zoom-slider.js';
import { createStreamStore } from '../data/stream.js';
import { builtin } from '../registry/builtin.js';
import { createAriaOverlay } from '../adapter/aria-overlay.js';
import { createTooltipOverlay } from '../adapter/tooltip-overlay.js';
import type { Registration } from '../api/ordinate-api.js';
import { indexAria, nextFocus, toAriaHostState } from '../chart/a11y.js';
import { indexTooltip, resolveTooltip } from '../chart/tooltip.js';

export type { Registration } from '../api/ordinate-api.js';

export const axisPointer: Registration = /* @__PURE__ */ builtin('component', 'axisPointer', {
  bindInspection,
});
export const brush: Registration = /* @__PURE__ */ builtin('component', 'brush', {
  bindInspection,
});
export const animate: Registration = /* @__PURE__ */ builtin('component', 'animate', {
  createAnimator,
  shouldAnimate,
});

export const zoom: Registration = /* @__PURE__ */ builtin('component', 'zoom', {
  bindZoom,
  changeView,
  applyZoomRanges,
  viewRanges,
  resolveSliderState,
  buildSliderNodes,
  hitTestSlider,
  sliderDragRange,
});

export const stream: Registration = /* @__PURE__ */ builtin('component', 'stream', {
  createStreamStore,
});

/** Interactive tooltip component registration for `Chart.use(tooltip)`. */
export const tooltip: Registration = /* @__PURE__ */ builtin('component', 'tooltip', {
  indexTooltip,
  resolveTooltip,
  createOverlay: createTooltipOverlay,
});

/** Accessible ARIA & keyboard navigation component registration for `Chart.use(a11y)`. */
export const a11y: Registration = /* @__PURE__ */ builtin('component', 'a11y', {
  indexAria,
  nextFocus,
  toAriaHostState,
  createOverlay: createAriaOverlay,
});

/** Compatibility registration; legend behavior is always provided by core. */
export const legend: Registration = /* @__PURE__ */ builtin('component', 'legend', {
  id: 'legend',
});

/** Compatibility registration; axis behavior is always provided by core. */
export const axis: Registration = /* @__PURE__ */ builtin('component', 'axis', { id: 'axis' });

/** Compatibility registration; title behavior is always provided by core. */
export const title: Registration = /* @__PURE__ */ builtin('component', 'title', { id: 'title' });

/** Compatibility registration; annotations behavior is always provided by core. */
export const annotations: Registration = /* @__PURE__ */ builtin('component', 'annotations', {
  id: 'annotations',
});
