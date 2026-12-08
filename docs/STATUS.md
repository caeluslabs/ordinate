Update this file in the same commit as any feature or fix.

# Project Status

**Verified against:** `main` @ `add561f` (pre-alpha, `packages/core` v`0.0.0`).
**Public entry (`ordinate` / `packages/core/src/index.ts`):** **Type-only** (`export type * from './api/ordinate-api.js'`). All runtime exports currently live on the unstable `ordinate/internal` entry (`packages/core/src/internal.ts`).

## Bundle size (`pnpm size`)

Measured as gzip level 9 of unminified ESM outputs (`scripts/check-size.mjs` against `packages/core/size-budget.json`):

| Entry              | Actual gzip |     Budget |  Headroom |
| ------------------ | ----------: | ---------: | --------: |
| `dist/index.js`    |      `53 B` |    `200 B` |   `147 B` |
| `dist/internal.js` |  `44,484 B` | `49,152 B` | `4,668 B` |

## Implemented

- **API contract (`src/api/`):** v0.4 declarations (`ordinate-api.d.ts`) and compile-only acceptance checks (`check.ts`), enforced by `pnpm typecheck`.
- **Diagnostics (`src/diagnostics/`):** `OrdinateError` with stable error codes and option `path`, plus `didYouMean` / `unknownMessage` suggestions.
- **Validation & normalization (`src/normalize/`):** Shorthand and canonical options normalize into `CanonicalOptions`; strict unknown-key rejection, scoped style checks, ISO date validation, and `normalizeInit`.
- **Composition model (`src/model/`):** Discriminated mark/coordinate/transform/adjustment types (`composition.ts`), `resolveCurve` (`curve.ts`), and `compose` recipes for `bar`, `line`, and `pie` (`from-series.ts`).
- **Data engine (`src/data/`):** Series materialization, row transforms (`sort`, `bin`, `normalize`, `cumulative`), `Symbol('rowIndex')` key alignment across sorts, axis scale type/domain inference (bar zero-baseline, normal and percent stack extents), and optional `hiddenSeries` rescaling with full-series validation.
- **Scales (`src/scales/`):** `linear`, `band` (category), and `time`, plus `niceDomain` / `niceTicks` and `niceTimeDomain` / `timeTicks`.
- **Text measurement (`src/text/`):** `TextMeasurer` interface, `fontToCss`, `createApproximateMeasurer`, `withCache`, and `createCanvasMeasurer` (sets `textBaseline = 'alphabetic'` and forwards finite `actualBoundingBoxAscent` / `actualBoundingBoxDescent` when provided).
- **Layout (`src/layout/`):** Pure box layout (`computeLayout`, `layoutChart`), shared `formatValue`, stable legend item IDs (`pieLegendId`), and `hitTestLegend`.
- **Theme (`src/theme/`):** Built-in `light` and `dark` themes, inline theme overrides extending `light`, `token()`, `resolveColor` (`$token[/0..100]`) with missing-token and cycle checks.
- **Scene IR & SVG replay (`src/scene/`):** Plain-data nodes (`group`, `rect` with uniform or `[tl, tr, br, bl]` `CornerRadii`, `circle`, `path`, `arc`, `text` with optional `rotation`), `toSvg` (with `normalizeCornerRadii`, `roundedRectPath`, `arcPath`, `middle -> central` baseline mapping), and geometry `hitTest`.
- **Scene compiler (`src/compile/compile-scene.ts`):** Compiles **three chart types**:
  - `bar` (vertical, horizontal, dodged, stacked normal & percent, outer-only per-corner `borderRadius`, stacked cap promotion).
  - `line` (`linear`, `monotone`, `bezier`, `step`, `stepBefore`, `stepAfter`, null gaps, `area` fill, stacked line/area).
  - `pie` (and donut via `innerRadius` / `outerRadius`, all-zero / all-hidden empty state).
  - Also compiles title/subtitle, axes, gridlines, horizontal and rotated vertical (`-90°` left / `+90°` right) axis titles, line annotations, and legend (with dimmed `opacity: 0.4` + strikethrough for hidden items). All compiled text emits explicit `baseline: 'alphabetic'` with cap-height centering.
- **Reconciler & animator (`src/animate/reconciler.ts`):** Pure Scene IR reconciler (`reconcileScene`, `computeTransitionDuration`, `createAnimator`), all 7 contract easings, per-phase `enter` / `update` / `exit`, per-series `stagger`, `reducedMotion`, hex/rgb/rgba color interpolation, matching-skeleton SVG path morphing, baseline-anchored enter/exit, radial/wedge pie transitions, mid-flight retargeting, and target-scene export override via `RasterRequest.scene`. Tested headlessly in Vitest (`reconciler.test.ts`, `chart.test.ts`); browser `requestAnimationFrame` / `matchMedia` wiring in `dom-host.ts` is **untested in an automated browser test**.
- **Scheduler (`src/scheduler/`):** Dirty flags (`DATA`, `LAYOUT`, `STYLE`, `RENDER`), microtask batching, `flush()` revision barrier, `dispose()`.
- **Tooltip (`src/chart/tooltip.ts`, wired in `src/chart/chart.ts` & `src/adapter/dom-host.ts`):**
  - Pure resolver (`buildTooltipIndex`, `resolveTooltip`, `clampTooltipPosition`) supports `trigger: 'auto' | 'item' | 'axis'`, nearest-point `10px` radius for line item trigger, grouped/dual-axis category slots, visible-arc pie share `%`, and custom `formatter` with error isolation (`chart.on('error', ...)`). Tested headlessly in `tooltip.test.ts` and `chart.test.ts`.
  - DOM overlay (`setTooltip` in `dom-host.ts`) renders a floating card and dashed crosshair via `textContent` and style properties (no `innerHTML`). **Untested in an automated browser test.**
- **Interactive legend toggling (`src/chart/chart.ts`, `src/layout/layout.ts`, `src/data/engine.ts`, `src/compile/compile-scene.ts`):** Click toggles cartesian series and pie slices in transient `hiddenLegend` state (not leaked into `getOption()`), rescales visible axis domains, prunes removed IDs on `update()`, resets on `replace()`, and honors `legend.interactive: false`. Tested headlessly in `chart.test.ts` and `compile-scene.test.ts`; DOM cursor toggling (`setCursor` in `dom-host.ts`) is **untested in an automated browser test**.
- **Chart controller (`src/chart/chart.ts`, `patch.ts`):** `Chart`, `defineOptions`, atomic `update()`, `replace()`, `getOption()`, scoped `on()` returning idempotent unsubscribe (no `off()`), `resize()`, `flush()`, `export('svg' | 'png' | 'jpeg' | 'webp')`, `dispose()`.
- **Canvas adapter & host (`src/adapter/`):** `GraphicsAdapter` contract, `createCanvasAdapter` / `drawScene` (DPR scaling, `roundRect` + `arcTo` fallback, rotated text, raster export), `createBrowserHost` (DOM isolation). `createBrowserHost` has **no automated browser test**.
- **Registry (`src/registry/`):** Instance-based `createRegistry()` supporting `register`, `has`, `get`, `require`, `list`, `use` (not yet wired to `Chart.use`).
- **Playground (`apps/playground/`):** Private Vite app with 4 `new Chart()` demos (Line + Area, Dual-Axis Business Performance, Grouped Bars, Donut), Canvas/SVG view toggle, SVG download, and `2×`/`4×`/`6×` PNG export. Manual visual check only.

## Not implemented

- **Public runtime entry (`src/index.ts`):** `Chart`, `defineOptions`, `token`, and `OrdinateError` are not yet exported as values from `ordinate`.
- **Log scale (`axes.*.type: 'log'`):** Explicitly rejected with `OrdinateError('unsupported')` in `compile-scene.ts`.
- **Live SVG renderer (`renderer: 'svg'`):** Explicitly rejected with `OrdinateError('unsupported')` in `normalizeInit`.
- **Series `states` & selection:** `series[].states` (`hover`, `selected`, `dimmed`) and `interaction.selection` (`'single' | 'multiple'`).
- **Accessibility (`aria`):** DOM `role`/`aria-label`/`aria-description`, keyboard navigation, and `aria.dataTable` rendering.
- **Zoom & pan (`zoom`):** Wheel zoom and drag pan on cartesian axes.
- **Rounded pie corners (`PieStyle.borderRadius`):** Ignored on `ArcNode`.
- **Automatic web-font reload invalidation:** `document.fonts.ready` is not wired to `measurer.clear()` (Amendment A3).
- **Plugin wiring & subpath entries:** `Chart.use`, `/core`, `/series`, `/components`, `/renderers`, `/all`, `/server`, `/react` (Amendment A10).
- **Streaming (`append()`):** Ring-buffer streaming API (Amendment A12).
- **Additional chart families:** Only `bar`, `line`, and `pie` exist (`scatter` and all other A5 types are unimplemented).
- **Automated browser / visual regression tests:** No Playwright, Puppeteer, or screenshot diff test suite in the repo.
- **Deployed playground demo & published npm release (`0.1.0`).**

## Known gaps

- **Accepted-but-unwired contract options (silent no-ops today):** `normalize.ts` validates and accepts `series[].states`, `interaction.selection`, `aria`, `zoom`, and `PieStyle.borderRadius`, none of which affect rendering or interaction yet.
- **No automated DOM tests for `src/adapter/dom-host.ts`:** Selector lookup, `ResizeObserver`, DOM pointer event translation, tooltip overlay rendering/positioning, cursor restoration, `requestAnimationFrame`, and `matchMedia` are only exercisable manually in a browser.
- **Unused legacy fixture:** `apps/playground/src/scenes.ts` is not imported anywhere.
- **Placeholder contact address:** `CODE_OF_CONDUCT.md` has `<!-- TODO: add a contact address before launch -->`.
- **Release workflow paused:** `.github/workflows/release.yml` is triggered only via manual `workflow_dispatch`.
- **Missing reference file:** `docs/design/api-reference.md` referenced in `AGENTS.md` is not present in the repository.

## Open decisions

- **Size-budget policy & headroom:** `dist/internal.js` currently has `4,668 B` headroom (`44,484 B` / `49,152 B` gzip; note: prior to PR #19, headroom was `1,379 B` against `40,960 B`, ~1.3 KB). `AGENTS.md` hard rule 7 forbids raising `packages/core/size-budget.json` without a superseding ADR, whereas `docs/decisions/packaging-and-dependencies.md` and `scripts/check-size.mjs` say a budget may be raised in a PR that explains why. Ongoing feature work requires deciding between a superseding ADR (clarifying the budget policy and setting a `dist/index.js` runtime budget) or splitting into subpath entries (Amendment A10). _Not decided here._
- **npm package name:** Unscoped `ordinate` is already published on npm (`1.0.0`, external maintainer; checked via `npm view ordinate`), while `@caeluslabs/ordinate` returned `404`. Renaming requires a superseding ADR before publishing `0.1.0`. _Not decided here._
- **Unwired v0.4 options for `0.1.0`:** Decide per option (`zoom`, `PieStyle.borderRadius`) whether to implement before `0.1.0` or reject explicitly with `OrdinateError('unsupported')`. _Not decided here._
- **Code of Conduct contact address:** Needs a real monitored address before public launch.

## Next work (ordered)

1. Implement `series[].states` (`hover`, `selected`, `dimmed`) and `interaction.selection`.
2. Implement `aria` support (attributes, keyboard traversal, optional `dataTable`) and wire `document.fonts.ready` to `measurer.clear()`.
3. Resolve remaining silent no-ops (`zoom`, `PieStyle.borderRadius`) by implementing or rejecting with `OrdinateError('unsupported')`.
4. Resolve open packaging/size-budget decisions (superseding ADR(s)), promote `Chart`, `defineOptions`, and `token` to `src/index.ts`, add real `CODE_OF_CONDUCT.md` contact info, deploy playground demo, and cut `0.1.0`.
5. Post-`0.1.0`: log scale, live SVG adapter (`renderer: 'svg'`), zoom/pan, SSR entry (`ordinate/server`), React entry, and additional chart families.
