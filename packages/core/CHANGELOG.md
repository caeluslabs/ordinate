# @caelushq/ordinate

## 0.16.0

### Minor Changes

- ddf8fa1: Add visual data zoom slider (`zoom: { slider: true | { height? } }`) for horizontal linear, log, and time axes, with a sampled mini overview sparkline, draggable range handles, window panning, track click recentering, and `linkCharts` sync. All slider rendering and drag math stay inside the modular `zoom` component.
- b4ea1f5: Add `funnel` and `polarBar` series types (bringing the library to 18 built-in series types), supporting numeric arrays with `labels`, `{ name, value }` items, and record `encode: { name, value, color? }`, plus `innerRadius`, `outerRadius`, and `borderRadius` on `polarBar`.

## 0.15.0

### Minor Changes

- 5af1a23: Add interactive hierarchical drill-down for `treemap` and `sunburst` series (`drilldown: true`), including `chart.drillTo(path, seriesId?)`, `chart.drillUp(seriesId?)`, the `drilldown` event (`DrilldownEvent`), clickable breadcrumb pills, and a center back circle for drilled sunbursts.
- c9e7e59: Add `linkCharts(charts, { axisPointer?, zoom?, brush? }) => Unsubscribe` to synchronize crosshairs, zoom/pan ranges, and brush selections across multiple `Chart` instances with zero global state.
- 8ad8a2e: Add interactive Sankey improvements: opt-in draggable nodes (`draggable: true`) clamped to plot bounds with live link re-routing, link hover tooltips (`source → target` with flow value), and automatic node/link hover highlighting.

## 0.14.0

### Minor Changes

- fedcbd7: Extend `dataLabels` on `bar`, `line`, `scatter` and `pie` series to accept `{ position, format, show, style }` (`DataLabelOptions` and `TextStyle`) for label placement (`auto`, `top`, `inside`, `outside`), custom `Intl`/callback formatting, percentage display (`value`, `percent`, `both`) and typography/color styling.
- d884c2d: Export visible data as CSV or JSON, show value labels, inspect Cartesian plots with axis pointers and brush a region. Add treemap, sunburst and Sankey series and an optional WebGL 2 point renderer.

## 0.13.0

### Minor Changes

- d75f4cf: Choose `{ renderer: 'svg' }` when creating a chart to render interactive SVG with animation, responsive sizing and vector or raster export. Canvas remains the default. Modular builds can register `svg` from `@caelushq/ordinate/renderers` for both live SVG and SVG export.

## 0.12.2

### Patch Changes

- 8fb9db9: Reduce downloads by sharing declarations and source map inputs across package entries. Trim shared runtime code and provide a precompressed Brotli copy of the standalone browser module.
- 8fb9db9: Use Tab to reach interactive legend items and Space or Enter to toggle a series or pie slice when keyboard accessibility is enabled. Pointer tooltips stay open when hovered. Dense lines check plot bounds while rounding coordinates, and the distribution uses more compact JavaScript syntax.
- 034ba53: Wrap long tooltip values within narrow charts. Reduce allocation during zoom and pan by sharing visible point coordinates, and read dense numeric columns directly when computing axis extents.

## 0.12.1

### Patch Changes

- 58c3d4f: Keep keyboard chart announcements accessible, support Escape on pointer tooltips, and recognize touch-generated clicks on WebKit. Prevent mixed input and cancelled gestures from triggering unintended zoom changes.

## 0.12.0

### Minor Changes

- b564f55: Mobile/touch interaction overhaul, 13-chart public API consistency fixes, streaming frame-stall optimizations, conditional line color encoding (`encode.color`), and React/SSR integration guide.

  - **Mobile & touch interactions:** Fixed combined pinch+pan midpoint math, enabled pinch zoom when `pan: false`, tracked 2-finger transitions cleanly without capture leaks or post-pinch lurch, suppressed 3rd-finger leakage, clamped extreme pinch factors, added double-tap zoom reset, dynamic orientation-aware `touch-action`, pinned touch tooltips across synthetic `pointerleave` with outside-tap dismissal and above-finger placement, `pointercancel` handling, larger touch hit targets (24 px point / 8 px legend), and touch CSS affordances on the owned canvas.
  - **Public API consistency across all 13 charts:** Fixed vertical `boxplot` missing 16th whisker coordinate, `rangeArea`/`rangeBar` ISO date strings on `time` axes, `states` style validation on `candlestick`/`waterfall`/`boxplot`/`gauge`, synthetic hover markers on markerless `line`/`rangeArea` without explicit `states`, `heatmap` respecting inline and named `theme.palette`, `line` non-linear/non-log value-axis rejection, `pie` item-tooltip/no-axes validation and mixed `pie`+cartesian tooltip/ARIA parity, `encode.color` precedence over `style.fill`, `on()`/`export()`/`patch.ts` strict validation, `Date` cloning in `getOption()`, atomic category-axis annotation rejection, `ringSig` `catIsTime` tracking, and `ShorthandOptions` record inference on `@caelushq/ordinate/server`.
  - **Streaming frame-stall fixes:** Lazy `indexTooltip()` construction, short-circuited `prefersReducedMotion()` when animation is disabled, direct zero-`Path2D` Canvas replay for linear polylines and straight grid/axis segments, dense `timeColumn` line projection fast path, `keyOffset` avoiding redundant 10k `keys` array allocations, lazy error paths in `stream.ts`, cross-frame bounded `Intl` cache, LRU `TextMeasurer` promotion, diffed `aria-overlay` DOM writes, lazy `Set` in `resolveColor`, and O(K) `decimate.ts`.
  - **Line color encoding (`encode.color`):** Implemented contiguous colored stroke and area runs preserving C1 monotone/bezier tangents across color transitions, per-datum markers/synthetic active markers, tooltip swatch colors, and palette update reactivity.
  - **Documentation & playground:** Added `docs/guides/react-and-ssr.md`, updated READMEs and `api-spec.md`, and added the interactive React & SSR playground at `apps/playground/react.html`.

### Patch Changes

- e93489b: Preserve encoded line colors on streaming numeric and time axes, including after eviction, zoom and palette updates.

## 0.11.0

### Minor Changes

- a351f30: Add `@caelushq/ordinate/server` (`renderToSVG`, `compileScene`, `createApproximateMeasurer`) for zero-DOM server-side SVG generation and `@caelushq/ordinate/react` (`OrdinateChart`, `useChart`) with React 18/19 StrictMode safety, imperative refs, and SSR SVG hydration. `react` is an optional peer dependency; the core package keeps zero runtime dependencies.

### Patch Changes

- 487e5f5: Fix horizontal bar streaming channel mapping, ISO/empty time-axis ring initialization, `labels` patch reset, pre-flush `append()` → `setZoom()` domain synchronization, stale tooltip clearing on streaming commits, legend-to-plot `grab` cursor handoff, and binary-search hit testing on clipped zoomed lines.
- 79e5059: Validate SSR configuration with option paths, escape SVG font weights and preserve the mounted canvas when placeholder props change. Clean up chart instances if the React ready callback throws and support React 18 and 19 JSX refs.

## 0.10.0

### Minor Changes

- e8d32b9: Improve zoom and pan for large datasets (visible-window decimation, viewport culling, 1,000,000x zoom depth, rAF gesture coalescing, grab/grabbing cursors, `setZoom()`/`resetZoom()`, and `'zoom'` event) and add tree-shakeable streaming data support (`stream` component, `stream: { maxPoints }`, and `chart.append()`).

### Patch Changes

- 25b95a6: Speed up opening large accessible data tables and reduce bundled code for all 13 individual chart imports.
- fec3efd: Speed up numeric point replacement on fixed linear axes and reduce animation allocations. Preserve duplicate marks in exit transitions even when they share a scene node.
- 7852ebb: Speed up animation when marks change order, reduce the memory used by expanded accessibility tables, and release chart data and browser resources even when a disposed controller stays reachable.
- 625cafa: Provide a standalone browser build as a CI download with all chart types and a precompressed copy. The npm entry points are unchanged.
- 5b843af: Speed up animation updates when marks retain their order, reduce memory use for stacked charts and share layout and geometry calculations across chart types.

## 0.9.1

### Patch Changes

- e2a2d74: Reduce dense line compilation, resizing and hit-testing costs. Speed up box plot drawing and reuse open accessibility tables when their shape stays the same. Shrink the default and components bundles by sharing rectangle geometry, line and band paths, and tooltip and accessibility formatting. All 13 chart types remain available.

## 0.9.0

### Minor Changes

- 0d8083f: Add `boxplot` and `gauge` series compilers (`Chart.use(boxplot)`, `Chart.use(gauge)`) with full tree-shaking via `SeriesNormalizer.parseSource`.
- 157378a: Add `candlestick` and `waterfall` cartesian series compilers, public v0.4 contract types, modular `/series` exports, and playground examples.
- a07b8af: Add `rangeBar` and `rangeArea` cartesian series compilers, public v0.4 contract types, modular `/series` exports, and playground examples.

## 0.8.0

### Minor Changes

- 6c1edbb: Add the `histogram` chart type (`HistogramSeriesOption`, `HistogramEncoding`, `HistogramBin`) with automatic Sturges/nice-edge binning, explicit bin counts and threshold arrays, positional and `encode.value` record inputs, modular `@caelushq/ordinate/series` registration (`histogram`), interval tooltips, and accessible range/count tables.
- 67054c7: Add base-10 logarithmic axis support (`axes.*.type: 'log'`) with exact decade bounds, adaptive ticks, magnitude-aware formatting, and log-space zoom/pan for line, area, scatter, and dual-axis charts.

## 0.7.5

### Patch Changes

- d557295: Reduce memory use for single-series line charts and keep hit testing aligned across gaps where a value cannot be projected.

## 0.7.4

### Patch Changes

- f9fa869: Speed up preparation of unkeyed line data with two numeric fields. Avoid building full row and key arrays on first hover and scanning every point for a single positional selection. Reduce the renderer bundle by keeping interaction updates in Chart.
- 3df6c30: Reduce memory and preparation time for numeric line tuples. Project lines directly into interaction columns and reuse line geometry on theme and palette updates.

## 0.7.3

### Patch Changes

- e719c08: Reduce bundle size and share anchor columns across hit testing, tooltips and accessibility. Read record getters consistently on every row. Root and `/all` charts retain their animation defaults. For transitions with `/core`, import `animate` from `@caelushq/ordinate/components` and call `Chart.use(animate)` before creating the chart.

## 0.7.2

### Patch Changes

- 1c95f2e: Optimize path animation, hit testing, and stacked data processing. Keep series-specific validation and composition with registered chart types so modular builds can omit unused chart logic.

## 0.7.1

### Patch Changes

- 316c3e5: Reduce Canvas drawing overhead by reusing paths and drawing state. Reuse resolved axis formatting across the chart, tooltips, and accessibility output.

## 0.7.0

### Minor Changes

- a051059: Enable wheel zoom, pinch gestures, drag panning and keyboard navigation on time and linear axes. Modular builds can opt in with the zoom component.

## 0.6.0

### Minor Changes

- 0ada410: Add Heatmap charts with shared column labels, numeric rows, a stepped color scale, and interactive cells that distinguish missing readings from zero.

## 0.5.0

### Minor Changes

- a5874c9: Add bubble charts through `encode.size` on scatter records. Marker area scales with the encoded value across datasets. Set `style.radius` to control the maximum radius. Tooltips and accessibility announcements include the size field.
- a5874c9: Add Radar charts with shared axes, a configurable scale and grid, optional area fills, item tooltips and keyboard selection. Modular builds can register `radar` from `@caelushq/ordinate/series`.

## 0.4.0

### Minor Changes

- e12fc8a: Add numeric scatter plots with coordinate pairs or encoded records. Choose circles, squares or diamonds, customize radius and opacity, and inspect individual points with tooltips and selection. The modular series entry exports `scatter`.

## 0.3.11

### Patch Changes

- 858a2c2: Use a ten-color palette for the default light theme. Series, pie slices and categorical color encodings repeat the palette after ten colors. The first two accent tokens now resolve to blue and red. Custom palettes and the dark theme keep their existing colors. Sparse palettes now report the missing color's option path.
- 858a2c2: Support `style.borderRadius` and interaction state radii on pie and donut slices. Canvas, SVG export, animation and pointer selection share the rounded geometry. The playground now lets you randomize data, add datasets, switch between pie and donut, and adjust the corner radius.

## 0.3.10

### Patch Changes

- a95a6ab: Clip bounded stacked areas and numerically smoothed lines when their painted geometry may extend beyond the plot despite in-range data anchors.
- a95a6ab: Keep hit testing and tooltips current across host resizes and appearance updates, and avoid clipping bounded chart markers that sit on their axis endpoints.

## 0.3.9

### Patch Changes

- 267d244: Speed up theme and palette updates by reusing prepared data and built-in interaction indexes. Chart marks, tooltips and exports pick up the new colors while selection and hidden legend items keep their state.
- 267d244: Report an incompatible bar value axis during chart creation and updates. The error identifies the affected axis and a failed update preserves the previous chart.
- 267d244: Keep Cartesian marks and their pointer targets inside the plot when an axis has explicit bounds. This applies to Canvas, SVG, and exported images.
- 267d244: Fix rendering of large series whose full-resolution datum anchors exceed the JavaScript function argument limit.
- 267d244: Distinguish numeric and string pie slice keys in the legend and preserve slice identity when series IDs or keys contain separators. In mixed charts, pie swatches keep their slice colors and toggling a slice leaves Cartesian series with matching IDs visible.

## 0.3.8

### Patch Changes

- 4c10879: Defer browser DOM creation for large accessibility tables with a native disclosure that exposes all rows on demand, retaining existing small-table and chart keyboard behavior.

## 0.3.7

### Patch Changes

- 76b097c: Coordinate min-max sampling across compatible dense stacked line and area series while retaining full-resolution anchors and conservative full-path fallbacks.

## 0.3.6

### Patch Changes

- e07fbc1: Tree-shake browser tooltip and accessibility overlays when their optional component registrations are omitted; preserve root and modular chart behavior.

## 0.3.5

### Patch Changes

- bace3ff: Thin dense category-axis labels based on measured text extent and available band spacing, without changing categories, grid lines, data marks or accessible interaction.

## 0.3.4

### Patch Changes

- 7f3676b: Avoid unused tooltip indexes and defer native numeric tooltip values and Cartesian accessibility announcements while retaining full accessible data coverage.

## 0.3.3

### Patch Changes

- 2586ff2: Reuse candidate data tables during hidden-legend updates while preserving full-data validation and hidden-aware domain calculations.

## 0.3.2

### Patch Changes

- 740fbec: Avoid flattened record-key arrays and reuse key discovery for shared datasets within a normalization pass.

## 0.3.1

### Patch Changes

- b48f2e0: Reuse bounded, locale-scoped Intl formatters during tooltip and accessibility model construction and axis layout, preserving formatting and callback behavior.

## 0.3.0

### Minor Changes

- d29daf9: Support named custom themes via `Chart.use`, with eager validation, immutable snapshots, registry-local resolution, and consistent update and export behavior.

## 0.2.9

### Patch Changes

- 3fa3f43: Include legend entries for every pie series, keeping slice visibility and colors independent across series.

## 0.2.8

### Patch Changes

- 382fa49: Use the same even-odd fill rule for filled SVG paths as Canvas, preserving holes and matching filled area geometry.

## 0.2.7

### Patch Changes

- f4fa0cd: Reject conflicting built-in registrations immediately and roll back failed batches and nested plugins atomically across package entries. Preserve modular registration and idempotent definitions.

## 0.2.6

### Patch Changes

- 6973d2f: Preserve explicit numeric epoch minimum and maximum values on time axes, matching Date bounds while nicing only unspecified endpoints.

## 0.2.5

### Patch Changes

- d783ad0: Keep markers for isolated valid line and area points when dense-marker suppression is active, preserving null gaps and datum identity without disabling decimation of continuous segments.
- 7128611: Include zero and the final positive/negative totals in inferred linear stack domains so intermediate line, area and bar boundaries stay within the plot. Preserve explicit bounds and full-data fallback on an entirely hidden axis.

## 0.2.4

### Patch Changes

- 8a3e91c: Preserve full path vertices for stacked lines and areas so independent decimation cannot separate shared stack boundaries. Automatic dense-marker suppression remains active; coordinated stack-wide sampling is deferred.

## 0.2.3

### Patch Changes

- d73fe1c: Decouple rounded-bar hover retention from the optional point lookup, while invalidating neutral geometry on resize and legend visibility changes.

## 0.2.2

### Patch Changes

- 83a449f: Preserve hit-test accuracy for interaction-modified geometry (expanded/shrunk point markers, rounded bar corners, and transient markers) via an incremental paint-order-preserving overlay in `linkHitTestScene` without rebuilding the base spatial grid.

  Preserve stable datum keys, retain hover across hover-induced rounded corners without expanding click targets, and defer target-position markerless selection overlays until animation settles.

## 0.2.1

### Patch Changes

- 6810f14: Decouple markerless line hit testing from optional tooltip component registration by moving full-resolution point-anchor indexing into core hit testing (`createPointHitIndex` / `findNearestPointHit`).

## 0.2.0

### Minor Changes

- 92c3c62: Performance, modular compiler architecture, adaptive decimation, and A10 tree-shakable subpath exports (`#31`–`#38`):

  - Added `@caelushq/ordinate/core`, `/series` (`bar`, `line`, `pie`), `/components` (`tooltip`, `a11y`, `legend`, `axis`, `title`, `annotations`), `/renderers` (`canvas`, `svg`), and `/all` subpath exports along with `Chart.use(...)` registration (`sideEffects: false`).
  - Added adaptive screen-space min-max bucket `decimation` (`'auto' | 'off'`) for line series, dense marker suppression with transient hover/selection markers, and `export(format, { fullResolution: true })` un-decimated SVG/raster output.
  - Added cached interaction state overlay (`Dirty.INTERACTION`, `applyInteractionStates`), uniform-grid spatial hit-test indexing, sorted binary search tooltip lookup, decoupled `DatumAnchor` interaction metadata, extracted `SeriesCompiler` registry, and shared `computeChartAdjustments`.

## 0.1.1

### Patch Changes

- c98ac5f: Fix extreme-magnitude numeric tick/tooltip formatting, dynamic Canvas DPR updates, and keyed mark reconciliation:

  - **Axis & tooltip numeric formatting (`#25`, `#26`):** Preserve distinct tick labels for tiny values (`< 1e-4`) and closely-spaced decimal steps, and format extreme large magnitudes (`>= 1e9`) in locale-aware scientific notation (keeping `0` as `'0'`) when no explicit `axis.format` is configured.
  - **Dynamic Canvas `devicePixelRatio` refresh (`#27`):** Observe DPR increases and decreases via re-armed `(resolution: <dpr>dppx)` media queries and `chart.resize()`, refreshing Canvas backing dimensions, transform, and rendering while respecting explicit `init.devicePixelRatio` overrides and preserving CSS-coordinate hit testing.
  - **Stable `dataKey` mark reconciliation (`#28`):** Propagate explicit record `dataKey` identity onto Scene IR `NodeRef`s so reordered, inserted, and removed marks animate by stable datum identity while preserving positional `dataIndex` for events and hit testing.

## 0.1.0

### Minor Changes

- 51ef938: Initial `0.1.0` release of `@caelushq/ordinate`: zero-dependency composition-based charting engine (`bar`, `line`/`area`, `pie`/donut) with shorthand & canonical v0.4 options, `OrdinateError` diagnostics, `linear`/`band`/`time` scales, theme tokens, Canvas 2D adapter, deterministic `toSvg` vector replay & raster export, Scene IR animation reconciler, tooltips, interactive legend toggling, `series[].states` & `interaction.selection`, and WAI-ARIA accessibility (`aria` attributes, keyboard traversal, optional `dataTable`).
