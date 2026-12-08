import type { Registration } from '../api/ordinate-api.js';
import { buildAriaModel, toAriaHostState } from '../chart/a11y.js';
import { buildTooltipIndex, findNearestPointHit, resolveTooltip } from '../chart/tooltip.js';

export type { Registration } from '../api/ordinate-api.js';

/** Interactive tooltip component registration for `Chart.use(tooltip)`. */
export const tooltip: Registration = {
  kind: 'component',
  id: 'tooltip',
  definition: { buildTooltipIndex, findNearestPointHit, resolveTooltip },
};

/** Accessible ARIA & keyboard navigation component registration for `Chart.use(a11y)`. */
export const a11y: Registration = {
  kind: 'component',
  id: 'a11y',
  definition: { buildAriaModel, toAriaHostState },
};

/** Interactive legend component registration for `Chart.use(legend)`. */
export const legend: Registration = {
  kind: 'component',
  id: 'legend',
  definition: { id: 'legend' },
};

/** Cartesian axis component registration for `Chart.use(axis)`. */
export const axis: Registration = {
  kind: 'component',
  id: 'axis',
  definition: { id: 'axis' },
};

/** Title & subtitle component registration for `Chart.use(title)`. */
export const title: Registration = {
  kind: 'component',
  id: 'title',
  definition: { id: 'title' },
};

/** Reference-line annotations component registration for `Chart.use(annotations)`. */
export const annotations: Registration = {
  kind: 'component',
  id: 'annotations',
  definition: { id: 'annotations' },
};
