import { builtin } from '../registry/builtin.js';
import { createCanvasAdapter } from '../adapter/canvas-adapter.js';
import { createSvgAdapter } from '../adapter/svg-adapter.js';
import type { Registration } from '../api/ordinate-api.js';
import { toSvg } from '../scene/to-svg.js';

export type { Registration } from '../api/ordinate-api.js';

/** Canvas 2D graphics adapter registration for `Chart.use(canvas)`. */
export const canvas: Registration = /* @__PURE__ */ builtin('renderer', 'canvas', {
  createAdapter: createCanvasAdapter,
});

/** Live SVG and deterministic SVG export for `Chart.use(svg)`. */
export const svg: Registration = /* @__PURE__ */ builtin('renderer', 'svg', {
  createAdapter: createSvgAdapter,
  toSvg,
});
