Update this file in the same commit as any feature or fix.

# Project Status

Verified on 2026-12-12 against the full fix set based on `f540878` (package version 0.3.9, API contract v0.4).

**Public entry (`@caelushq/ordinate` / `packages/core/src/index.ts`):** Exports runtime values `Chart` (strict 3-arg v0.4 contract signature, no `ChartServices` leak), `OrdinateError`, `defineOptions`, and `token`, plus all public v0.4 types (`scripts/check-dist.mjs` verifies exact ESM/CJS/DTS parity and zero leaked internal types). Lower-level building blocks live on the unstable `@caelushq/ordinate/internal` entry (`packages/core/src/internal.ts`).

## Bundle size (`pnpm size`)

Local measurements use the locked repository toolchain on macOS arm64 with Node v22.23.5, esbuild 0.28.2 and gzip level 9. Each entry includes its reachable ESM chunks. Effective headroom is the smaller of the absolute and cumulative growth allowances. [Bundle-size regression policy](decisions/bundle-size-regression-policy.md)

| Entry                | Gzip baseline | Measured gzip | Measured raw | Absolute ceiling | Effective headroom |
| -------------------- | ------------: | ------------: | -----------: | ---------------: | -----------------: |
| `dist/index.js`      |      62,459 B |      64,490 B |    255,790 B |         65,536 B |              273 B |
| `dist/core.js`       |      50,249 B |      49,365 B |    196,596 B |         53,527 B |            3,188 B |
| `dist/series.js`     |      22,589 B |      23,820 B |     92,001 B |         24,576 B |              756 B |
| `dist/components.js` |      13,522 B |      14,851 B |     53,669 B |         15,081 B |              230 B |
| `dist/renderers.js`  |       7,835 B |       8,453 B |     29,073 B |          9,216 B |              763 B |
| `dist/all.js`        |      62,464 B |      64,490 B |    255,802 B |         65,536 B |              278 B |
| `dist/internal.js`   |      62,994 B |      65,075 B |    258,749 B |         66,560 B |              223 B |

### Minified browser consumer bundles

`pnpm check:dist` builds each fixture separately and checks which component implementations it retains. [Component boundaries](decisions/component-boundaries.md)

| Fixture                             | Gzip baseline | Measured gzip | Minified raw | Absolute ceiling | Effective headroom |
| ----------------------------------- | ------------: | ------------: | -----------: | ---------------: | -----------------: |
| Root                                |      43,635 B |      44,626 B |    126,360 B |         46,080 B |              289 B |
| Bar + Canvas                        |      37,246 B |      36,327 B |    104,195 B |         39,936 B |            2,199 B |
| Line + Canvas                       |      38,141 B |      37,647 B |    107,710 B |         40,960 B |            1,774 B |
| Bar + Canvas + tooltip              |      39,051 B |      38,954 B |    110,798 B |         41,984 B |            1,377 B |
| Bar + Canvas + a11y                 |      38,696 B |      38,600 B |    110,012 B |         40,960 B |            1,376 B |
| Bar + Canvas + four core components |      37,310 B |      36,383 B |    104,383 B |         39,936 B |            2,207 B |

## Implemented

- **Large series:** Scene compilation collects full-resolution anchors in series and datum order. A 200,000-point line regression exercises rendering and pointer activation of the final datum.
- **Explicit axis bounds:** Canvas and SVG clip Cartesian series when a bounded series has anchors or rectangular marks extending outside the plot. Numeric Bezier lines and stacked areas are also conservatively clipped because their control points or filled ranges can extend beyond the plot while anchors remain inside. Other endpoints and markers on `min`/`max` remain whole when their geometry stays within the plot. Pointer hits respect actual clip boundaries, including markerless lines. Axis tooltip guides snap to positions inside the plot. Full-resolution data stays available for accessibility. The playground applies chart dimensions to the outer SVG so each series keeps its own clipping bounds.
- **Pie legends:** Slice toggles retain both the series ID and the type of the datum key across reorders. For example, hiding numeric `1` leaves string `"1"` visible. In mixed charts, slice visibility and swatch colors stay independent of Cartesian series IDs, including IDs that match a generated slice ID.
- **Bar axes:** Bars require a linear value axis. An incompatible declared or inferred scale raises `OrdinateError` at the bound axis path, including for horizontal bars and custom axis IDs.
- Theme and palette patches validate color tokens synchronously and reuse prepared data. Built-in charts also reuse layout, point lookups, tooltip formatting and accessibility data while updating mark and tooltip colors. A pending data or size change rebuilds geometry. [Browser measurements](BENCHMARKS.md#theme-and-palette-updates)

- **Public runtime & A10 modular subpath entries (`src/index.ts`, `src/entries/{core,series,components,renderers,all}.ts`):** Root `@caelushq/ordinate` (and `./all`) export batteries-included `Chart` (subclassing core `Chart` with lazy built-in defaults for zero import side effects), `OrdinateError`, `defineOptions`, `token`, and all v0.4 types; `@caelushq/ordinate/core` exports the minimal `Chart` core without pre-bundling series/components/renderers, composable with `@caelushq/ordinate/series` (`bar`, `line`, `pie`), `/components` (`tooltip`, `a11y`, `legend`, `axis`, `title`, `annotations`), and `/renderers` (`canvas`, `svg`) via `Chart.use(...)`. Verified in `src/index.test.ts`, `src/entries/entries.test.ts`, and `scripts/check-dist.mjs`.

- **API contract (`src/api/`):** v0.4 declarations (`ordinate-api.d.ts`, including `ErrorCode` and `OrdinateError`) and compile-only acceptance checks (`check.ts`), enforced by `pnpm typecheck`.
- **Diagnostics (`src/diagnostics/`):** `OrdinateError` with stable `ErrorCode` (imported from `src/api/ordinate-api.ts`) and option `path`, plus `didYouMean` / `unknownMessage` suggestions.
- **Validation & normalization (`src/normalize/`):** Shorthand and canonical options normalize into `CanonicalOptions`; strict unknown-key rejection, single-pass own-enumerable record key discovery with per-normalization dataset reuse (#54), scoped style checks (including `series[].states` per chart type), ISO date validation, BCP-47 `locale` and `Intl` format validation, `normalizeInit`, and explicit `OrdinateError` rejections for remaining unimplemented/silent-no-op options (`zoom`, `PieStyle.borderRadius`, `line` `encode.color`, `stackMode` without `stack`, `category` `min`/`max`, `labels` on non-numeric sources, unbound `annotations`, eager `axes.*.type: 'log'`).
- **Composition model (`src/model/`):** Discriminated mark/coordinate/transform/adjustment types (`composition.ts`), `resolveCurve` (`curve.ts`), and `compose` recipes for `bar`, `line`, and `pie` (`from-series.ts`).
- **Data engine & shared adjustments (`src/data/engine.ts`, `src/data/adjustments.ts`):** Series materialization, row transforms (`sort`, `bin`, `normalize`, `cumulative`), `Symbol('rowIndex')` key alignment across sorts, shared `computeChartAdjustments` (normal pos/neg & percent stacking, outer bar cap tracking, unstacked bar dodge groups, and stack extents reused by `compileScene`), axis scale type/domain inference (bar and normal linear stack zero-baselines, per-axis hidden fallback (#46), category `min`/`max` guard), and optional `hiddenSeries` rescaling with full-series validation and reuse of candidate tables during hidden legend updates (#55).
- **Scales (`src/scales/`):** `linear`, `band` (category), and `time`, plus `niceDomain` / `niceTicks` and `niceTimeDomain` / `timeTicks`.
- **Text measurement (`src/text/`):** `TextMeasurer` interface, `fontToCss`, `createApproximateMeasurer`, `withCache`, and `createCanvasMeasurer` (sets `textBaseline = 'alphabetic'` and forwards finite `actualBoundingBoxAscent` / `actualBoundingBoxDescent` when provided).
- **Layout (`src/layout/`):** Pure box layout (`computeLayout`, `layoutChart`), shared `resolveAxisTicks` (applying explicit `min`/`max` overrides over nice bounds, including numeric epoch and Date time bounds (#47)), adaptive `resolveAxisFormat` + `formatValue` (preserving distinct labels for tiny values `< 1e-4` and fine decimal steps while formatting extreme large magnitudes `>= 1e9` in locale-aware scientific notation with `0` kept as `'0'`), bounded per-pass Intl formatter reuse in tooltip, accessibility and layout (#53), stable legend item IDs (`pieLegendId`) across all pie series (#51), and `hitTestLegend`.
- **Dense category labels (#59):** Category-axis labels use the measured maximum tick extent plus a 4 CSS-pixel gap and actual band-scale step to choose a uniform stride. The first label is retained; the last appears only when on the stride. Resize and formatter changes recompute the stride. Grid lines, categories, mark geometry and full-resolution interaction/ARIA are unchanged. No public rotation or tick-density options were added.
- **Theme (`src/theme/`):** Built-in `light` and `dark` themes, validated named theme registrations (#50) and inline overrides extending `light`, `token()`, `resolveColor` (`$token[/0..100]`) with missing-token and cycle checks.
- **Scene IR, SVG replay & spatial indexing (`src/scene/`):** Plain-data nodes (`group`, `rect` with uniform or `[tl, tr, br, bl]` `CornerRadii`, `circle`, `path`, `arc`, `text` with optional `rotation`), `toSvg` (with `normalizeCornerRadii`, `roundedRectPath`, `arcPath`, `middle -> central` baseline mapping and matching Canvas/SVG even-odd fill rules for filled paths and arcs (#49)), lazy uniform-grid 2D spatial indexing (`spatial-index.ts`, threshold `64` items) and `WeakMap`-cached `hitTest` (including exact rounded-rect corner geometry) / incremental `linkHitTestScene` overlay (tracking geometry-modified and transient marks in exact paint order with `0` base-grid rebuilds on routine interaction commits; prior neutral-scene query benchmark: `0.003 ms` p50 at 100k shapes).
- **Scene compiler (`src/compile/compile-scene.ts`, `src/compile/series-compiler.ts`, `src/compile/series/{bar,line,pie}.ts`):** Compiles **three registered series compilers**:
  - `bar` (vertical, horizontal, dodged, stacked normal & percent, outer-only per-corner `borderRadius`, stacked cap promotion).
  - `line` (`linear`, `monotone`, `bezier`, `step`, `stepBefore`, `stepAfter`, null gaps, `area` fill, stacked line/area, `decimation: 'auto' | 'off'` min-max screen-space bucketing in `src/compile/decimate.ts`; coordinated stack-wide union of per-boundary min/max samples for complete aligned monotonic numeric grids on linear axes (#70); full paths for gaps, sign-changing members, curves/steps, incompatible grids or mixed auto/off; adaptive marker suppression below `6px` spacing with retained markers for isolated valid points (#45) and active hover/selection overlay and `export(..., { fullResolution: true })` un-decimated SVG/raster output).
  - `pie` (and donut via `innerRadius` / `outerRadius` with resolved mixed-unit guard, all-zero / all-hidden empty state).
  - Also compiles title/subtitle, axes (via shared `resolveAxisTicks`), gridlines, horizontal and rotated vertical (`-90°` left / `+90°` right) axis titles, line annotations, and legend (with dimmed `opacity: 0.4` + strikethrough for hidden items). All compiled text emits explicit `baseline: 'alphabetic'` with cap-height centering. Deterministic SVG regression checks run in `compile-scene.test.ts`.
- **Reconciler & animator (`src/animate/reconciler.ts`):** Pure Scene IR reconciler (`reconcileScene`, `computeTransitionDuration`, `createAnimator`), stable `dataKey` mark identity matching (`NodeRef.key` + `SeriesTable.keyed` across reordering, insertion, removal, and value updates while retaining index-based fallback for unkeyed data and preserving positional `dataIndex` for hit-testing/events), all 7 contract easings, per-phase `enter` / `update` / `exit`, per-series `stagger`, `reducedMotion`, hex/rgb/rgba color interpolation, matching-skeleton SVG path morphing, baseline-anchored enter/exit, radial/wedge pie transitions, mid-flight retargeting, and target-scene export override via `RasterRequest.scene`.
- **Scheduler (`src/scheduler/`):** Dirty flags (`DATA`, `LAYOUT`, `STYLE`, `RENDER`, `INTERACTION`), microtask batching, `flush()` revision barrier, `dispose()`.
- **Decoupled full-resolution datum anchors (`src/compile/series-compiler.ts`, `src/scene/hit-test.ts`, `src/chart/{tooltip,a11y,chart}.ts`):** Series compilers emit full-resolution `DatumAnchor` records independently of rendered shapes; core-owned `createPointHitIndex` / `findNearestPointHit` (inclusive 10 px Euclidean radius, painter's-order tie-breaking) handles markerless point hit fallback independently of optional `tooltip` registration and is shared by `buildTooltipIndex` and `Chart`, while `buildAriaModel` consumes cached anchors directly.
- **Tooltip (`src/chart/tooltip.ts`, wired in `src/chart/chart.ts` & `src/adapter/dom-host.ts`):**
  - Pure resolver (`buildTooltipIndex`, `resolveTooltip`, `clampTooltipPosition`) supports `trigger: 'auto' | 'item' | 'axis'`, nearest-point `10px` radius for line item trigger, grouped/dual-axis category slots, visible-arc pie share `%`, and custom `formatter` with error isolation (`chart.on('error', ...)`).
  - DOM overlay (`setTooltip` in `dom-host.ts`) renders a floating card and dashed crosshair via `textContent` and style properties (no `innerHTML`); covered by stubbed DOM unit tests in `dom-host.test.ts` and real Chromium smoke tests.
- **Interactive legend toggling (`src/chart/chart.ts`, `src/layout/layout.ts`, `src/data/engine.ts`, `src/compile/compile-scene.ts`):** Click toggles cartesian series and pie slices in transient `hiddenLegend` state (not leaked into `getOption()`), rescales visible axis domains, prunes removed IDs on `update()`, resets on `replace()`, and honors `legend.interactive: false`.
- **Optional browser overlays (#60):** Tooltip and ARIA DOM construction and cleanup live in the matching registered components; a minimal core retains neither implementation. Existing axis, legend, title and annotation descriptors are compatible no-ops. See [component boundaries](decisions/component-boundaries.md).
- **Optional component allocations (#56):** Skip disabled tooltip indexes and unused item-mode axis slots, reuse datum anchors, and defer eligible default numeric tooltip/ARIA formatting while retaining full-resolution event dispatch and complete semantic data tables. Same-runner Chromium profiles are recorded in [BENCHMARKS.md](BENCHMARKS.md); large-table DOM creation is deferred by native disclosure (#98).
- **Series `states` & interactive `selection` (`src/compile/compile-scene.ts`, `src/chart/chart.ts`):** Caches the neutral `baseScene`, `CompiledInteractionMeta`, origins, tooltip index, ARIA model, and selection mark keys; hover and selection commits schedule `Dirty.INTERACTION | Dirty.RENDER` and apply `applyInteractionStates` (`===` identity for unaffected groups/nodes, `hover > selected > base` precedence, dynamic bar corner-radius overrides, active-animation coherence) with zero geometry, tooltip, or ARIA rebuilds (`0.355 ms` p50 / `0.934 ms` p95 at 10k points, down from `459.5 ms` / `493.4 ms`). Transient state never leaks into `getOption()`.
- **Accessibility (`aria`) & web-font reload invalidation (`src/chart/a11y.ts`, `src/chart/chart.ts`, `src/adapter/dom-host.ts`):**
  - Pure `buildAriaModel` / `toAriaHostState` generates `aria-label`, auto/custom `aria-description` (with capped datum previews), WAI-ARIA 1.2 role switching (`role="img"` vs. `role="region"` with `aria-roledescription="chart"` when `aria.dataTable` is enabled), focusable datum anchors across `bar`/`line`/`pie`, live-region announcements (`aria-live="polite"`), and optional visually-hidden semantic `<table>` built strictly via `textContent` (no `innerHTML`).
  - Keyboard traversal (`ArrowRight`/`ArrowDown`/`ArrowLeft`/`ArrowUp`/`Home`/`End`, `Enter`/`Space` click & selection toggle, `Escape` clear, `blur`) synced dynamically on `update()`/`replace()`.
  - `onFontsReady` wires `document.fonts.ready` (when not already `'loaded'`) and `loadingdone` to clear cached `TextMeasurer` metrics and invalidate `Dirty.LAYOUT | Dirty.RENDER` without mutating user options (Amendment A3).
- **Chart controller (`src/chart/chart.ts`, `patch.ts`):** `Chart`, `defineOptions`, synchronous atomic `update()` (including eager `$token` validation across `series[].states`, dynamic `ResizeObserver` & keyboard listener sync, and shorthand `null`-reset patching tested in `patch.test.ts`), `replace()`, `getOption()`, scoped `on()` returning idempotent unsubscribe (no `off()`), `resize()`, `flush()`, `export('svg' | 'png' | 'jpeg' | 'webp')`, `dispose()`.
- **Canvas adapter & host (`src/adapter/`):** `GraphicsAdapter` contract, `createCanvasAdapter` / `drawScene` (DPR scaling + dynamic DPR backing-store refresh via `resize(w, h, dpr)`, `roundRect` + `arcTo` fallback, rotated text, raster export), `createBrowserHost` (DOM isolation, dynamic `observeDpr` re-arming `(resolution: <dpr>dppx)` media queries across DPR increases/decreases while respecting explicit `init.devicePixelRatio` overrides, inline cursor restoration on `setCursor('')` and `dispose()`). Both `canvas-adapter.ts` and `dom-host.ts` have headless unit tests (`canvas-adapter.test.ts`, `dom-host.test.ts`).
- **Registry (`src/registry/`):** Instance-based `createRegistry()` with transactional batches and nested plugin savepoints; shared `Chart.use(...)` reserves built-in IDs across package entries, expands each successful plugin once, and synchronizes only committed registrations to chart instances (#48). Identical definitions remain idempotent; standalone registries are independent; no implicit registrations on import.
- **Packaging & CI checks:** `packages/core/README.md` + `packages/core/LICENSE` included in npm tarball; ESM code splitting preserves `Chart`/`OrdinateError` runtime identity across `.`, `./core`, `./all`, and `./internal` while emitting standalone per-entry `.d.{ts,cts}` without private hashed DTS chunks; `scripts/check-dist.mjs` (`pnpm check:dist`) verifies exact public ESM/CJS/DTS exports, checks for internal type leaks, exercises runtime bindings, and verifies `esbuild` consumer bundle tree-shaking.
- **Browser performance and pixel regression (#57):** Built-ESM Chromium geometry baselines at DPR 1/2, independent winding/color perturbations and modular accessibility checks; opt-in 1k/10k/100k (1M stress) real Canvas workload with commit, frame-opportunity, readback, long-task and post-GC heap observations. See [TESTING.md](TESTING.md) and [BENCHMARKS.md](BENCHMARKS.md).
- **Real-browser smoke suite (`e2e/playground.spec.ts`):** 11 Playwright Chromium tests (`pnpm test:e2e`, CI job `browser-smoke`) verifying live Canvas 2D pixel output at `2×` DPR, dynamic DPR decrease/increase (`2×` → `1×` → `3×`) backing-store refresh & CSS hit testing, zero console/page errors, curve toggle (`smooth` → `step` → `linear`), hover tooltips + crosshair clamping, multi/single selection & `states`, legend toggling, Canvas ↔ SVG parity without layout shift, real PNG (`toBlob`) & SVG downloads, ARIA roles/`dataTable`/keyboard navigation, and `prefers-reduced-motion`. `@playwright/test` is a root `devDependency` only (core remains zero runtime dependencies).
- **Golden-master fixtures & benchmark suite (`src/compile/golden-master.test.ts`, `scripts/bench.mjs`, `docs/BENCHMARKS.md`):** 41 frozen deterministic SVG snapshot fixtures across all supported chart types/components, separate Scene IR semantic checks, and reproducible `1k`/`10k`/`100k` benchmarks (`pnpm bench`).
- **Playground (`apps/playground/`):** Private Vite app importing from the public `@caelushq/ordinate` entry with 7 `new Chart()` demos (Line + Area with curve toggle, Dual-Axis Business Performance, Grouped Bars with multi-selection/states/`aria.dataTable`, Donut with single-selection/`aria.dataTable`, Dense Stacked Areas, Dense Line with isolated valid points, Time Axis with explicit epoch bounds), Canvas/SVG view toggle, SVG download, and `2×`/`4×`/`6×` PNG export.

## Not implemented

- **Log scale (`axes.*.type: 'log'`):** Explicitly rejected with `OrdinateError('unsupported')` eagerly in `normalizeOptions` (and defensively in `compileScene`).
- **Live SVG renderer (`renderer: 'svg'`):** Explicitly rejected with `OrdinateError('unsupported')` in `normalizeInit`.
- **Zoom & pan (`zoom`):** Explicitly rejected with `OrdinateError('unsupported')`.
- **Rounded pie corners (`PieStyle.borderRadius`):** Explicitly rejected with `OrdinateError('unsupported')`.
- **Line color channel encoding (`line` `encode.color`):** Explicitly rejected with `OrdinateError('unsupported')` until multi-color line semantics are decided.
- **Remaining subpath entries:** `/server` and `/react` (Amendment A10).
- **Streaming (`append()`):** Ring-buffer streaming API (Amendment A12).
- **Additional chart families:** Only `bar`, `line`, and `pie` exist (`scatter` and all other A5 types are unimplemented).
- **Deployed playground demo.**

## Known gaps

- **Component boundaries:** Axis, legend, title and annotations are compatibility-preserving core features. Removing their implementations would change the existing modular contract; see [component boundaries](decisions/component-boundaries.md).
- **Large semantic accessibility tables (#98):** Tables above 1,000 rows use a native disclosure to create every row on demand, and release the table DOM when closed. Small tables remain eager. Opening a large table still incurs the full DOM cost.
- **Dense stacked lines/areas (#70):** Coordinated sampling is limited to provably compatible complete linear grids; unsupported combinations retain full paths to preserve existing geometry.
- **Line/area single-path morphing on record reorder:** Per-datum marks (`bar` rects, `pie` arcs, `line` point circles) reconcile by stable `dataKey`, while connected `line`/`area` `<path>` segments morph across current category order.
- **Missing external reference file:** `docs/design/api-reference.md` (referenced as external/optional in `AGENTS.md`) is not checked into this repository.

## Resolved decisions (recent)

- **A10 modular entries:** `/core`, `/series`, `/components`, `/renderers`, `/all` and `Chart.use` are implemented; `/server` and `/react` remain future work. Historical ADRs remain unchanged.

- **npm organization scope (`@caelushq/ordinate`):** Recorded in [`decisions/package-scope-caelushq.md`](./decisions/package-scope-caelushq.md) (superseding the `@caeluslabs/ordinate` scope from [`decisions/package-name-and-size-budget.md`](./decisions/package-name-and-size-budget.md) because `caeluslabs` was already taken on npm while `@caelushq` is owned by the maintainer; GitHub repository remains `github.com/caeluslabs/ordinate`).
- **Package name & size-budget policy:** Recorded in [`decisions/package-name-and-size-budget.md`](./decisions/package-name-and-size-budget.md) (PR-justified `size-budget.json` updates; additive mapping rows in `composition-taxonomy.md` exempted from ADR immutability).
- **Public error contract:** `ErrorCode` and `OrdinateError` added additively to `src/api/ordinate-api.d.ts` and `check.ts`.
- **Node.js engine floor:** Root `package.json` aligned to `^22.18.0 || ^24.11.0 || >=26.0.0` (matching `tsup@9`, `vitest@5`, `@changesets/cli@3`).

## Open decisions

- **`line` `encode.color` semantics:** Decide whether `encode.color` on a `line` splits into grouped strokes, colors point markers, or applies a gradient stroke.

## Next work (ordered)

The open issue list at `c2308c3` was #58, #59, #60, #70 and #98. The #58 status audit is complete; #59 implements category label thinning. #60 extracts optional DOM overlays; #70 implements conservative coordinated sampling; #98 defers large table DOM creation.

1. Further capabilities (not committed release dates): scatter and other A5 types, log scale, live SVG renderer, zoom/pan, rounded pie corners, line color encoding, streaming, SSR/React, and a deployed playground.

The browser pixel tests and reference performance harness (#57) are implemented. Timing reports are informational, and the optional million-point browser stress workload has not been executed in the reference run. See [TESTING.md](TESTING.md) and [BENCHMARKS.md](BENCHMARKS.md).
