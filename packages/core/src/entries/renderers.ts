import { builtin } from '../registry/builtin.js';
import { createCanvasAdapter as canvasFactory } from '../adapter/canvas-adapter.js';
import type { Registration } from '../api/ordinate-api.js';
import { toSvg } from '../scene/to-svg.js';

export type { Registration } from '../api/ordinate-api.js';

/** Canvas 2D graphics adapter registration for `Chart.use(canvas)`. */
export const canvas: Registration = /* @__PURE__ */ builtin('renderer', 'canvas', canvasFactory);

/** Deterministic SVG serializer registration for `Chart.use(svg)`. */
export const svg: Registration = /* @__PURE__ */ builtin('renderer', 'svg', toSvg);
