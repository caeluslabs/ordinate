Update this file in the same commit as any feature or fix.

# Project Status

**Verified against:** `docs/agent-guidance` (pre-alpha, `@caeluslabs/ordinate` v`0.0.0`).
**Public entry (`@caeluslabs/ordinate` / `packages/core/src/index.ts`):** **Type-only** (`export type` aliases; `scripts/check-dist.mjs` verifies zero leaked value exports in bundled `dist/index.d.{ts,cts}`). All runtime exports currently live on the unstable `@caeluslabs/ordinate/internal` entry (`packages/core/src/internal.ts`).

## Bundle size (`pnpm size`)

Measured as gzip level 9 of unminified ESM outputs (`scripts/check-size.mjs` against `packages/core/size-budget.json`; policy in [`decisions/package-name-and-size-budget.md`](./decisions/package-name-and-size-budget.md)):

| Entry              | Actual gzip |  Actual raw |     Budget |  Headroom |
| ------------------ | ----------: | ----------: | ---------: | --------: |
| `dist/index.js`    |      `53 B` |      `33 B` |    `200 B` |   `147 B` |
| `dist/internal.js` |  `45,564 B` | `190,293 B` | `49,152 B` | `3,588 B` |

## Implemented

- **API contract (`src/api/`):** v0.4 declarations (`ordinate-api.d.ts`, including `ErrorCode` and `OrdinateError`) and compile-only acceptance checks (`check.ts`), enforced by `pnpm typecheck`.
- **Diagnostics (`src/diagnostics/`):** `OrdinateError` with stable `ErrorCode` (imported from `src/api/ordinate-api.ts`) and option `path`, plus `didYouMean` / `unknownMessage` suggestions.
- **Validation & normalization (`src/normalize/`):** Shorthand and canonical options normalize into `CanonicalOptions`; strict unknown-key rejection, scoped style checks, ISO date validation, BCP-47 `locale` and `Intl` format validation, `normalizeInit`, and explicit `OrdinateError` rejections for unimplemented/silent-no-op options (`zoom`, `PieStyle.borderRadius`, `series[].states`, `interaction.selection`, explicit `aria`, `line` `encode.color`, `stackMode` without `stack`, `category` `min`/`max`, `labels` on non-numeric sources, unbound `annotations`, eager `axes.*.type: 'log'`).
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
- **Chart controller (`src/chart/chart.ts`, `patch.ts`):** `Chart`, `defineOptions`, synchronous atomic `update()` (including eager `$token` validation, dynamic `ResizeObserver` lifecycle sync, and shorthand `null`-reset patching tested in `patch.test.ts`), `replace()`, `getOption()`, scoped `on()` returning idempotent unsubscribe (no `off()`), `resize()`, `flush()`, `export('svg' | 'png' | 'jpeg' | 'webp')`, `dispose()`.
- **Canvas adapter & host (`src/adapter/`):** `GraphicsAdapter` contract, `createCanvasAdapter` / `drawScene` (DPR scaling, `roundRect` + `arcTo` fallback, rotated text, raster export), `createBrowserHost` (DOM isolation, inline cursor restoration on `setCursor('')` and `dispose()`). Both `canvas-adapter.ts` and `dom-host.ts` have headless unit tests (`canvas-adapter.test.ts`, `dom-host.test.ts`).
- **Registry (`src/registry/`):** Instance-based `createRegistry()` supporting `register`, `has`, `get`, `require`, `list`, `use` (not yet wired to `Chart.use`).
- **Packaging & CI checks:** `packages/core/README.md` + `packages/core/LICENSE` included in npm tarball; `scripts/check-dist.mjs` (`pnpm check:dist`) verifies ESM/CJS/DTS parity and tarball files; `.github/workflows/release.yml` runs full verification before publishing.
- **Playground (`apps/playground/`):** Private Vite app with 4 `new Chart()` demos (Line + Area, Dual-Axis Business Performance, Grouped Bars, Donut), Canvas/SVG view toggle, SVG download, and `2×`/`4×`/`6×` PNG export. Manual visual check only.

## Not implemented

- **Public runtime entry (`src/index.ts`):** `Chart`, `defineOptions`, `token`, and `OrdinateError` are not yet exported as values from `@caeluslabs/ordinate` (keep public `Chart` constructor to the 3-arg contract signature without leaking `ChartServices`).
- **Series `states` & selection:** `series[].states` (`hover`, `selected`, `dimmed`) and `interaction.selection` (`'single' | 'multiple'`). Explicitly rejected with `OrdinateError('unsupported')`.
- **Accessibility (`aria`):** DOM `role`/`aria-label`/`aria-description`, keyboard navigation, and `aria.dataTable` rendering. Explicit `aria: true` / `aria: { ... }` is rejected with `OrdinateError('unsupported')`; omitted `aria` and `aria: false` remain accepted.
- **Automatic web-font reload invalidation:** `document.fonts.ready` is not wired to `measurer.clear()` (Amendment A3).
- **Log scale (`axes.*.type: 'log'`):** Explicitly rejected with `OrdinateError('unsupported')` eagerly in `normalizeOptions` (and defensively in `compileScene`).
- **Live SVG renderer (`renderer: 'svg'`):** Explicitly rejected with `OrdinateError('unsupported')` in `normalizeInit`.
- **Zoom & pan (`zoom`):** Explicitly rejected with `OrdinateError('unsupported')`.
- **Rounded pie corners (`PieStyle.borderRadius`):** Explicitly rejected with `OrdinateError('unsupported')`.
- **Line color channel encoding (`line` `encode.color`):** Explicitly rejected with `OrdinateError('unsupported')` until multi-color line semantics are decided.
- **Plugin wiring & subpath entries:** `Chart.use`, `/core`, `/series`, `/components`, `/renderers`, `/all`, `/server`, `/react` (Amendment A10).
- **Streaming (`append()`):** Ring-buffer streaming API (Amendment A12).
- **Additional chart families:** Only `bar`, `line`, and `pie` exist (`scatter` and all other A5 types are unimplemented).
- **Automated real-browser / visual regression tests:** No Playwright or screenshot diff suite yet (`dom-host.test.ts` uses stubbed DOM objects in Node).
- **Deployed playground demo & published npm release (`0.1.0`).**

## Known gaps

- **Real-browser testing gap:** `createBrowserHost` and `createCanvasAdapter` are tested in Node via stubs/proxies, not yet against real Chromium Canvas 2D `Path2D`/`roundRect`/`measureText`/`toBlob` and live layout.
- **Animation identity on row reorder:** `reconciler.ts` matches marks by `(seriesId, dataIndex, kind)` rather than record `dataKey`, so reordered rows interpolate positionally.
- **Placeholder contact address:** `CODE_OF_CONDUCT.md` has `<!-- TODO: add a contact address before launch -->` (requires a real monitored address before public launch).
- **Release workflow paused:** `.github/workflows/release.yml` is triggered only via manual `workflow_dispatch` (full verification gates are now wired).
- **npm org ownership:** Verify/claim the `@caeluslabs` scope on npmjs.com and configure `NPM_TOKEN` before publishing `0.1.0`.
- **Missing external reference file:** `docs/design/api-reference.md` (referenced as external/optional in `AGENTS.md`) is not checked into this repository.

## Resolved decisions (recent)

- **Package name & size-budget policy:** Recorded in [`decisions/package-name-and-size-budget.md`](./decisions/package-name-and-size-budget.md) (scoped to `@caeluslabs/ordinate`; PR-justified `size-budget.json` updates; additive mapping rows in `composition-taxonomy.md` exempted from ADR immutability).
- **Public error contract:** `ErrorCode` and `OrdinateError` added additively to `src/api/ordinate-api.d.ts` and `check.ts`.
- **Node.js engine floor:** Root `package.json` aligned to `^22.18.0 || ^24.11.0 || >=26.0.0` (matching `tsup@9`, `vitest@5`, `@changesets/cli@3`).

## Open items before `0.1.0`

- **Code of Conduct contact address:** Supply a real monitored contact address in `CODE_OF_CONDUCT.md`.
- **npm `@caeluslabs` org & `NPM_TOKEN`:** Confirm scope ownership on npmjs.com before publishing.
- **`line` `encode.color` semantics (post-`0.1.0`):** Decide whether `encode.color` on a `line` splits into grouped strokes, colors point markers, or applies a gradient stroke.

## Next work (ordered)

1. Implement `series[].states` (`hover`, `selected`, `dimmed`) and `interaction.selection` (`'single' | 'multiple'`), removing their temporary `unsupported` guards in `normalize.ts`.
2. Implement `aria` support (container `role`, `aria-label`, `aria-description`, keyboard navigation, optional `aria.dataTable`), remove its temporary `unsupported` guard, and wire `document.fonts.ready` → `measurer.clear()`.
3. Promote `Chart` (3-arg public signature without leaking `ChartServices`), `defineOptions`, `token`, and `OrdinateError` to `src/index.ts`; set an explicit `dist/index.js` budget in `packages/core/size-budget.json` (and review CJS/ESM code sharing and sourcemap inclusion).
4. Add a minimal Playwright smoke job in CI covering `apps/playground` (real Canvas 2D, tooltips, legend toggling, curve toggle, `prefers-reduced-motion`).
5. Fill in `CODE_OF_CONDUCT.md` contact address, verify `@caeluslabs` npm org + `NPM_TOKEN`, deploy playground demo, switch `release.yml` if desired, and cut `0.1.0`.
6. **Post-`0.1.0`:** log scale, live SVG adapter (`renderer: 'svg'`), zoom/pan, `PieStyle.borderRadius`, `line` `encode.color`, `dataKey`-based reconciliation across row reorders, SSR (`@caeluslabs/ordinate/server`), React (`@caeluslabs/ordinate/react`), A10 subpath splitting, additional chart families (`scatter`, etc.), and pixel-diff visual regression.
