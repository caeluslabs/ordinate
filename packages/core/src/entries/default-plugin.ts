import type { Plugin, Usable } from '../api/ordinate-api.js';
import type { Registry, Usable as InternalUsable } from '../registry/registry.js';
import {
  a11y,
  animate,
  axisPointer,
  brush,
  annotations,
  axis,
  legend,
  stream,
  title,
  tooltip,
  zoom,
} from './components.js';
import { canvas, svg } from './renderers.js';
import {
  bar,
  boxplot,
  bullet,
  calendar,
  candlestick,
  errorBar,
  funnel,
  gantt,
  polarBar,
  tree,
  treemap,
  sunburst,
  sankey,
  gauge,
  heatmap,
  histogram,
  line,
  pie,
  radar,
  rangeArea,
  rangeBar,
  scatter,
  waterfall,
} from './series.js';

export const BUILTIN_USABLES: readonly InternalUsable[] = [
  bar as unknown as InternalUsable,
  boxplot as unknown as InternalUsable,
  bullet as unknown as InternalUsable,
  calendar as unknown as InternalUsable,
  candlestick as unknown as InternalUsable,
  errorBar as unknown as InternalUsable,
  funnel as unknown as InternalUsable,
  gantt as unknown as InternalUsable,
  polarBar as unknown as InternalUsable,
  tree as unknown as InternalUsable,
  treemap as unknown as InternalUsable,
  sunburst as unknown as InternalUsable,
  sankey as unknown as InternalUsable,
  gauge as unknown as InternalUsable,
  line as unknown as InternalUsable,
  pie as unknown as InternalUsable,
  heatmap as unknown as InternalUsable,
  histogram as unknown as InternalUsable,
  radar as unknown as InternalUsable,
  rangeArea as unknown as InternalUsable,
  rangeBar as unknown as InternalUsable,
  scatter as unknown as InternalUsable,
  waterfall as unknown as InternalUsable,
  axisPointer as unknown as InternalUsable,
  brush as unknown as InternalUsable,
  animate as unknown as InternalUsable,
  zoom as unknown as InternalUsable,
  stream as unknown as InternalUsable,
  tooltip as unknown as InternalUsable,
  a11y as unknown as InternalUsable,
  legend as unknown as InternalUsable,
  axis as unknown as InternalUsable,
  title as unknown as InternalUsable,
  annotations as unknown as InternalUsable,
  canvas as unknown as InternalUsable,
  svg as unknown as InternalUsable,
];

/** Full built-in plugin registering all series compilers, UI components, and renderers. */
export const allPlugin: Plugin = {
  id: 'ordinate-all',
  install(registry: Registry) {
    registry.use(BUILTIN_USABLES);
  },
} as unknown as Plugin;

export type BuiltinUsables = readonly Usable[];
