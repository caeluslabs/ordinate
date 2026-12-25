// UNSTABLE: `@caelushq/ordinate/internal` exposes the building blocks the engine is made of, for
// the playground, tests and advanced experiments. No semver guarantees until promoted into the
// public API (see docs/decisions/package-name-and-size-budget.md and docs/decisions/package-scope-caelushq.md).
export {
  OrdinateError,
  disposedError,
  invalidOption,
  type ErrorCode,
} from './diagnostics/errors.js';
export * from './diagnostics/suggest.js';
export * from './registry/registry.js';
export * from './model/composition.js';
export { resolveCurve } from './model/curve.js';
export * from './model/from-series.js';
export * from './normalize/types.js';
export {
  normalizeInit,
  normalizeOptions,
  normalizeThemeOptions,
  parseColorToken,
} from './normalize/normalize.js';
export * from './data/types.js';
export * from './data/engine.js';
export * from './scales/linear.js';
export * from './scales/log.js';
export * from './scales/band.js';
export * from './scales/time.js';
export { niceDomain, niceStep, niceTicks } from './scales/ticks.js';
export * from './layout/types.js';
export * from './layout/layout.js';
export * from './theme/theme.js';
export * from './compile/compile-scene.js';
export * from './animate/reconciler.js';
export * from './scheduler/scheduler.js';
export {
  toAriaHostState,
  type AriaDataItem,
  type AriaDataTable,
  type AriaHostState,
} from './chart/a11y.js';
export {
  buildAriaModel,
  buildTooltipIndex,
  createPointHitIndex,
  type AriaModel,
  type TooltipIndex,
  type PointHitIndex,
} from './chart/scene-indexes.js';
export * from './chart/patch.js';
export {
  resolveTooltip,
  clampTooltipPosition,
  type TooltipGuide,
  type TooltipRow,
  type TooltipState,
  type TooltipTheme,
} from './chart/tooltip.js';
export { defineOptions } from './chart/define-options.js';
export { type ChartOptions, type ChartServices } from './chart/chart.js';
export { Chart } from './entries/builtin-chart.js';
export * from './scene/types.js';
export {
  arcPath,
  markerPath,
  normalizeCornerRadii,
  roundedRectPath,
  toSvg,
} from './scene/to-svg.js';
export { hitTest, type HitResult } from './scene/hit-test.js';
export { linkHitTestScene } from './scene/link-hit-test.js';
export { findNearestPointHit, POINT_HIT_RADIUS } from './scene/point-hit.js';
export * from './text/measurer.js';
export * from './adapter/canvas-measurer.js';
export * from './adapter/graphics-adapter.js';
export type { HostEnvironment, KeyboardHandlers, PointerHandlers } from './adapter/dom-host.js';
export { createBrowserHost } from './adapter/full-browser-host.js';
export {
  createCanvasAdapter,
  drawScene,
  type CanvasAdapterOptions,
  type DrawOptions,
} from './adapter/canvas-adapter.js';
export { createSvgAdapter } from './adapter/svg-adapter.js';
