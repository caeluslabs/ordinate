---
'@caelushq/ordinate': minor
---

Performance, modular compiler architecture, adaptive decimation, and A10 tree-shakable subpath exports (`#31`–`#38`):

- Added `@caelushq/ordinate/core`, `/series` (`bar`, `line`, `pie`), `/components` (`tooltip`, `a11y`, `legend`, `axis`, `title`, `annotations`), `/renderers` (`canvas`, `svg`), and `/all` subpath exports along with `Chart.use(...)` registration (`sideEffects: false`).
- Added adaptive screen-space min-max bucket `decimation` (`'auto' | 'off'`) for line series, dense marker suppression with transient hover/selection markers, and `export(format, { fullResolution: true })` un-decimated SVG/raster output.
- Added cached interaction state overlay (`Dirty.INTERACTION`, `applyInteractionStates`), uniform-grid spatial hit-test indexing, sorted binary search tooltip lookup, decoupled `DatumAnchor` interaction metadata, extracted `SeriesCompiler` registry, and shared `computeChartAdjustments`.
