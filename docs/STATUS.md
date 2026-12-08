Update this file in the same commit as any feature or fix.

# Project Status

**Verified against:** `chore/scope-caelushq` (pre-alpha, `@caelushq/ordinate` v`0.0.0`, unpublished).
**Public entry (`@caelushq/ordinate` / `packages/core/src/index.ts`):** Exports runtime values `Chart` (strict 3-arg v0.4 contract signature, no `ChartServices` leak), `OrdinateError`, `defineOptions`, and `token`, plus all public v0.4 types (`scripts/check-dist.mjs` verifies exact ESM/CJS/DTS parity and zero leaked internal types). Lower-level building blocks live on the unstable `@caelushq/ordinate/internal` entry (`packages/core/src/internal.ts`).

## Bundle size (`pnpm size`)

Measured as gzip level 9 of unminified ESM outputs (`scripts/check-size.mjs` against `packages/core/size-budget.json`; policy in [`decisions/package-name-and-size-budget.md`](./decisions/package-name-and-size-budget.md)). For reference, `dist/index.js` minified via `esbuild` is `111,280 B` raw / `36,605 B` gzip.

| Entry              | Actual gzip |  Actual raw |     Budget |  Headroom |
| ------------------ | ----------: | ----------: | ---------: | --------: |
| `dist/index.js`    |  `50,661 B` | `213,506 B` | `55,296 B` | `4,635 B` |
| `dist/internal.js` |  `51,008 B` | `216,189 B` | `55,296 B` | `4,288 B` |

## Implemented

- **Public runtime entry (`src/index.ts`):** Exports `Chart`, `OrdinateError`, `defineOptions`, and `token` statically typed against `src/api/ordinate-api.d.ts` (so any contract drift fails `pnpm typecheck`, `instanceof` matches `@caelushq/ordinate/internal`, and internal `ChartServices` stays hidden). Verified in `src/index.test.ts` and `scripts/check-dist.mjs`.

- **API contract (`src/api/`):** v0.4 declarations (`ordinate-api.d.ts`, including `ErrorCode` and `OrdinateError`) and compile-only acceptance checks (`check.ts`), enforced by `pnpm typecheck`.
- **Diagnostics (`src/diagnostics/`):** `OrdinateError` with stable `ErrorCode` (imported from `src/api/ordinate-api.ts`) and option `path`, plus `didYouMean` / `unknownMessage` suggestions.
- **Validation & normalization (`src/normalize/`):** Shorthand and canonical options normalize into `CanonicalOptions`; strict unknown-key rejection, scoped style checks (including `series[].states` per chart type), ISO date validation, BCP-47 `locale` and `Intl` format validation, `normalizeInit`, and explicit `OrdinateError` rejections for remaining unimplemented/silent-no-op options (`zoom`, `PieStyle.borderRadius`, `line` `encode.color`, `stackMode` without `stack`, `category` `min`/`max`, `labels` on non-numeric sources, unbound `annotations`, eager `axes.*.type: 'log'`).
- **Composition model (`src/model/`):** Discriminated mark/coordinate/transform/adjustment types (`composition.ts`), `resolveCurve` (`curve.ts`), and `compose` recipes for `bar`, `line`, and `pie` (`from-series.ts`).
- **Data engine (`src/data/`):** Series materialization, row transforms (`sort`, `bin`, `normalize`, `cumulative`), `Symbol('rowIndex')` key alignment across sorts, axis scale type/domain inference (bar zero-baseline, normal and percent stack extents, category `min`/`max` guard), and optional `hiddenSeries` rescaling with full-series validation.
- **Scales (`src/scales/`):** `linear`, `band` (category), and `time`, plus `niceDomain` / `niceTicks` and `niceTimeDomain` / `timeTicks`.
- **Text measurement (`src/text/`):** `TextMeasurer` interface, `fontToCss`, `createApproximateMeasurer`, `withCache`, and `createCanvasMeasurer` (sets `textBaseline = 'alphabetic'` and forwards finite `actualBoundingBoxAscent` / `actualBoundingBoxDescent` when provided).
- **Layout (`src/layout/`):** Pure box layout (`computeLayout`, `layoutChart`), shared `resolveAxisTicks` (applying explicit `min`/`max` overrides over nice bounds), shared `formatValue` (also applied to category axis tick measurement), stable legend item IDs (`pieLegendId`), and `hitTestLegend`.
- **Theme (`src/theme/`):** Built-in `light` and `dark` themes, inline theme overrides extending `light`, `token()`, `resolveColor` (`$token[/0..100]`) with missing-token and cycle checks.
- **Scene IR & SVG replay (`src/scene/`):** Plain-data nodes (`group`, `rect` with uniform or `[tl, tr, br, bl]` `CornerRadii`, `circle`, `path`, `arc`, `text` with optional `rotation`), `toSvg` (with `normalizeCornerRadii`, `roundedRectPath`, `arcPath`, `middle -> central` baseline mapping), and geometry `hitTest`.
- **Scene compiler (`src/compile/compile-scene.ts`):** Compiles **three chart types**:
  - `bar` (vertical, horizontal, dodged, stacked normal & percent, outer-only per-corner `borderRadius`, stacked cap promotion).
  - `line` (`linear`, `monotone`, `bezier`, `step`, `stepBefore`, `stepAfter`, null gaps, `area` fill, stacked line/area).
  - `pie` (and donut via `innerRadius` / `outerRadius` with resolved mixed-unit guard, all-zero / all-hidden empty state).
  - Also compiles title/subtitle, axes (via shared `resolveAxisTicks`), gridlines, horizontal and rotated vertical (`-90°` left / `+90°` right) axis titles, line annotations, and legend (with dimmed `opacity: 0.4` + strikethrough for hidden items). All compiled text emits explicit `baseline: 'alphabetic'` with cap-height centering. Deterministic SVG regression checks run in `compile-scene.test.ts`.
- **Reconciler & animator (`src/animate/reconciler.ts`):** Pure Scene IR reconciler (`reconcileScene`, `computeTransitionDuration`, `createAnimator`), all 7 contract easings, per-phase `enter` / `update` / `exit`, per-series `stagger`, `reducedMotion`, hex/rgb/rgba color interpolation, matching-skeleton SVG path morphing, baseline-anchored enter/exit, radial/wedge pie transitions, mid-flight retargeting, and target-scene export override via `RasterRequest.scene`.
- **Scheduler (`src/scheduler/`):** Dirty flags (`DATA`, `LAYOUT`, `STYLE`, `RENDER`), microtask batching, `flush()` revision barrier, `dispose()`.
- **Tooltip (`src/chart/tooltip.ts`, wired in `src/chart/chart.ts` & `src/adapter/dom-host.ts`):**
  - Pure resolver (`buildTooltipIndex`, `resolveTooltip`, `clampTooltipPosition`) supports `trigger: 'auto' | 'item' | 'axis'`, nearest-point `10px` radius for line item trigger, grouped/dual-axis category slots, visible-arc pie share `%`, and custom `formatter` with error isolation (`chart.on('error', ...)`).
  - DOM overlay (`setTooltip` in `dom-host.ts`) renders a floating card and dashed crosshair via `textContent` and style properties (no `innerHTML`); covered by stubbed DOM unit tests in `dom-host.test.ts` (real browser rendering remains manual until Playwright smoke tests land).
- **Interactive legend toggling (`src/chart/chart.ts`, `src/layout/layout.ts`, `src/data/engine.ts`, `src/compile/compile-scene.ts`):** Click toggles cartesian series and pie slices in transient `hiddenLegend` state (not leaked into `getOption()`), rescales visible axis domains, prunes removed IDs on `update()`, resets on `replace()`, and honors `legend.interactive: false`.
- **Series `states` & interactive `selection` (`src/compile/compile-scene.ts`, `src/chart/chart.ts`):** Supports `series[].states` (`hover`, `selected`, `dimmed`, including `$token` resolution and bar `borderRadius` overrides) with precedence `hover > selected > base`, plus `interaction.selection` (`'none' | 'single' | 'multiple'`) with default visual highlight/dimming (`0.45` opacity), click toggle, background click clear, legend-hide pruning, `dataKey`-stable selection across `update()` row reorders, and `Dirty.STYLE | Dirty.RENDER`-only updates (no data/layout recomputation on hover/selection). Transient state never leaks into `getOption()`.
- **Accessibility (`aria`) & web-font reload invalidation (`src/chart/a11y.ts`, `src/chart/chart.ts`, `src/adapter/dom-host.ts`):**
  - Pure `buildAriaModel` / `toAriaHostState` generates `aria-label`, auto/custom `aria-description` (with capped datum previews), WAI-ARIA 1.2 role switching (`role="img"` vs. `role="region"` with `aria-roledescription="chart"` when `aria.dataTable` is enabled), focusable datum anchors across `bar`/`line`/`pie`, live-region announcements (`aria-live="polite"`), and optional visually-hidden semantic `<table>` built strictly via `textContent` (no `innerHTML`).
  - Keyboard traversal (`ArrowRight`/`ArrowDown`/`ArrowLeft`/`ArrowUp`/`Home`/`End`, `Enter`/`Space` click & selection toggle, `Escape` clear, `blur`) synced dynamically on `update()`/`replace()`.
  - `onFontsReady` wires `document.fonts.ready` (when not already `'loaded'`) and `loadingdone` to clear cached `TextMeasurer` metrics and invalidate `Dirty.LAYOUT | Dirty.RENDER` without mutating user options (Amendment A3).
- **Chart controller (`src/chart/chart.ts`, `patch.ts`):** `Chart`, `defineOptions`, synchronous atomic `update()` (including eager `$token` validation across `series[].states`, dynamic `ResizeObserver` & keyboard listener sync, and shorthand `null`-reset patching tested in `patch.test.ts`), `replace()`, `getOption()`, scoped `on()` returning idempotent unsubscribe (no `off()`), `resize()`, `flush()`, `export('svg' | 'png' | 'jpeg' | 'webp')`, `dispose()`.
- **Canvas adapter & host (`src/adapter/`):** `GraphicsAdapter` contract, `createCanvasAdapter` / `drawScene` (DPR scaling, `roundRect` + `arcTo` fallback, rotated text, raster export), `createBrowserHost` (DOM isolation, inline cursor restoration on `setCursor('')` and `dispose()`). Both `canvas-adapter.ts` and `dom-host.ts` have headless unit tests (`canvas-adapter.test.ts`, `dom-host.test.ts`).
- **Registry (`src/registry/`):** Instance-based `createRegistry()` supporting `register`, `has`, `get`, `require`, `list`, `use` (not yet wired to `Chart.use`).
- **Packaging & CI checks:** `packages/core/README.md` + `packages/core/LICENSE` included in npm tarball (`639.7 kB` packed / `2.8 MB` unpacked incl. external `.map` files with `sourcesContent`); separate non-racing `tsup` entries keep `dist/index.d.{ts,cts}` (`11.8 KB`) standalone without private hashed chunks; `scripts/check-dist.mjs` (`pnpm check:dist`) verifies exact public ESM/CJS/DTS exports, exercises runtime bindings, checks for internal type leaks, and validates `dist/internal.{js,cjs}`; `.github/workflows/release.yml` runs full verification before publishing.
- **Real-browser smoke suite (`e2e/playground.spec.ts`):** 5 Playwright Chromium tests (`pnpm test:e2e`, CI job `browser-smoke`) verifying live Canvas 2D pixel output at `2×` DPR, zero console/page errors, curve toggle (`smooth` → `step` → `linear`), hover tooltips + crosshair clamping, multi/single selection & `states`, legend toggling, Canvas ↔ SVG parity without layout shift, real PNG (`toBlob`) & SVG downloads, ARIA roles/`dataTable`/keyboard navigation, and `prefers-reduced-motion`. `@playwright/test` is a root `devDependency` only (core remains zero runtime dependencies).
- **Playground (`apps/playground/`):** Private Vite app importing from the public `@caelushq/ordinate` entry with 4 `new Chart()` demos (Line + Area with curve toggle, Dual-Axis Business Performance, Grouped Bars with multi-selection/states/`aria.dataTable`, Donut with single-selection/`aria.dataTable`), Canvas/SVG view toggle, SVG download, and `2×`/`4×`/`6×` PNG export.

## Not implemented

- **Log scale (`axes.*.type: 'log'`):** Explicitly rejected with `OrdinateError('unsupported')` eagerly in `normalizeOptions` (and defensively in `compileScene`).
- **Live SVG renderer (`renderer: 'svg'`):** Explicitly rejected with `OrdinateError('unsupported')` in `normalizeInit`.
- **Zoom & pan (`zoom`):** Explicitly rejected with `OrdinateError('unsupported')`.
- **Rounded pie corners (`PieStyle.borderRadius`):** Explicitly rejected with `OrdinateError('unsupported')`.
- **Line color channel encoding (`line` `encode.color`):** Explicitly rejected with `OrdinateError('unsupported')` until multi-color line semantics are decided.
- **Plugin wiring & subpath entries:** `Chart.use`, `/core`, `/series`, `/components`, `/renderers`, `/all`, `/server`, `/react` (Amendment A10).
- **Streaming (`append()`):** Ring-buffer streaming API (Amendment A12).
- **Additional chart families:** Only `bar`, `line`, and `pie` exist (`scatter` and all other A5 types are unimplemented).
- **Automated pixel-diff visual regression tests:** Intentionally deferred post-`0.1.0` (Playwright functional/Canvas/SVG smoke suite covers real Chromium execution).
- **Deployed playground demo & published npm release (`0.1.0`).**

## Known gaps

- **Animation identity on row reorder:** `reconciler.ts` matches marks by `(seriesId, dataIndex, kind)` rather than record `dataKey`, so reordered rows interpolate positionally.
- **Release workflow paused:** `.github/workflows/release.yml` is triggered only via manual `workflow_dispatch` (full verification gates are now wired).
- **Release secret:** Configure `NPM_TOKEN` (granular read/write token with 2FA bypass on the `@caelushq` npm org) in GitHub Actions secrets before publishing `0.1.0`.
- **Missing external reference file:** `docs/design/api-reference.md` (referenced as external/optional in `AGENTS.md`) is not checked into this repository.

## Resolved decisions (recent)

- **npm organization scope (`@caelushq/ordinate`):** Recorded in [`decisions/package-scope-caelushq.md`](./decisions/package-scope-caelushq.md) (superseding the `@caeluslabs/ordinate` scope from [`decisions/package-name-and-size-budget.md`](./decisions/package-name-and-size-budget.md) because `caeluslabs` was already taken on npm while `@caelushq` is owned by the maintainer; GitHub repository remains `github.com/caeluslabs/ordinate`).
- **Package name & size-budget policy:** Recorded in [`decisions/package-name-and-size-budget.md`](./decisions/package-name-and-size-budget.md) (PR-justified `size-budget.json` updates; additive mapping rows in `composition-taxonomy.md` exempted from ADR immutability).
- **Public error contract:** `ErrorCode` and `OrdinateError` added additively to `src/api/ordinate-api.d.ts` and `check.ts`.
- **Node.js engine floor:** Root `package.json` aligned to `^22.18.0 || ^24.11.0 || >=26.0.0` (matching `tsup@9`, `vitest@5`, `@changesets/cli@3`).

## Open items before `0.1.0`

- **GitHub Actions `NPM_TOKEN`:** Add a granular npm token for `@caelushq` to repository secrets before running `.github/workflows/release.yml`.
- **`line` `encode.color` semantics (post-`0.1.0`):** Decide whether `encode.color` on a `line` splits into grouped strokes, colors point markers, or applies a gradient stroke.

## Next work (ordered)

1. Merge `@caelushq/ordinate` scope PR into `main`, configure `NPM_TOKEN` for `@caelushq`, optionally deploy playground demo, and run `release.yml` to publish `0.1.0`.
2. **Post-`0.1.0`:** log scale, live SVG adapter (`renderer: 'svg'`), zoom/pan, `PieStyle.borderRadius`, `line` `encode.color`, `dataKey`-based reconciliation across row reorders, SSR (`@caelushq/ordinate/server`), React (`@caelushq/ordinate/react`), A10 subpath splitting, additional chart families (`scatter`, etc.), and pixel-diff visual regression.
