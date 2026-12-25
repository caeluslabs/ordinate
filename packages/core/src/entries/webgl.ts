import type { Registration } from '../api/ordinate-api.js';
import { builtin } from '../registry/builtin.js';
import { createWebGLAdapter } from '../adapter/webgl.js';

export type { Registration } from '../api/ordinate-api.js';

/** Explicit registration keeps shader code out of every standard bundle. */
export const webgl: Registration = /* @__PURE__ */ builtin('renderer', 'webgl', {
  createAdapter: createWebGLAdapter,
});
