import { builtin } from '../registry/builtin.js';
import type { Registration } from '../api/ordinate-api.js';
import { buildAriaModel, toAriaHostState } from '../chart/a11y.js';
import { buildTooltipIndex, resolveTooltip } from '../chart/tooltip.js';

export type { Registration } from '../api/ordinate-api.js';

/** Interactive tooltip component registration for `Chart.use(tooltip)`. */
export const tooltip: Registration = /* @__PURE__ */ builtin('component', 'tooltip', {
  buildTooltipIndex,
  resolveTooltip,
});

/** Accessible ARIA & keyboard navigation component registration for `Chart.use(a11y)`. */
export const a11y: Registration = /* @__PURE__ */ builtin('component', 'a11y', {
  buildAriaModel,
  toAriaHostState,
});

/** Interactive legend component registration for `Chart.use(legend)`. */
export const legend: Registration = /* @__PURE__ */ builtin('component', 'legend', {
  id: 'legend',
});

/** Cartesian axis component registration for `Chart.use(axis)`. */
export const axis: Registration = /* @__PURE__ */ builtin('component', 'axis', { id: 'axis' });

/** Title & subtitle component registration for `Chart.use(title)`. */
export const title: Registration = /* @__PURE__ */ builtin('component', 'title', { id: 'title' });

/** Reference-line annotations component registration for `Chart.use(annotations)`. */
export const annotations: Registration = /* @__PURE__ */ builtin('component', 'annotations', {
  id: 'annotations',
});
