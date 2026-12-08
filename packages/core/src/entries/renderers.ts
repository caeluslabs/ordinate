import { createCanvasAdapter } from '../adapter/canvas-adapter.js';
import type { Registration } from '../api/ordinate-api.js';
import { toSvg } from '../scene/to-svg.js';

export type { Registration } from '../api/ordinate-api.js';

/** Canvas 2D graphics adapter registration for `Chart.use(canvas)`. */
export const canvas: Registration = {
  kind: 'renderer',
  id: 'canvas',
  definition: createCanvasAdapter,
};

/** Deterministic SVG serializer registration for `Chart.use(svg)`. */
export const svg: Registration = {
  kind: 'renderer',
  id: 'svg',
  definition: toSvg,
};
