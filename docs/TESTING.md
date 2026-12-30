# Testing

The root `pnpm test` runs the Node release archive, size policy and performance history tests followed by workspace Vitest tests (`pnpm -r test`). These unit tests run without a browser. Browser and Chromium pixel tests are separate commands.

## Handbook checks

`pnpm typecheck` includes `node scripts/check-handbook.mjs`. It checks TypeScript and TSX fences against the public entry aliases. Start independent examples with an import. A following fragment without imports shares the previous block’s scope within that page.

After `pnpm build`, run `pnpm exec playwright test --project=chromium e2e/docs.spec.ts e2e/accessibility.spec.ts`. The browser tests visit each [handbook](README.md) page, check internal links and all chart previews, exercise search, copy, navigation, the gallery editor link and mobile layouts, and run accessibility scans.

The same typecheck command checks the release index against the package version and changelog and validates referenced files. The browser checks cover pinned installation commands, version switching, search isolation, old bookmarks, URL history, the oldest release and an unknown version. They also verify that guides and pinned commands are readable with JavaScript disabled.

`node --test scripts/archive-docs.test.mjs` snapshots two candidate versions between stable releases in a temporary directory. It checks that release notes stay separate, unchanged pages are reused, package manager commands keep exact pins and only a stable release moves the latest link.

## Accessibility checks

The browser specs and Playwright configuration are checked by `pnpm typecheck`. The development-only `@types/node` provides the runner globals for CI settings and platform-specific key handling. The workspace uses `axe-core` as a development dependency for browser tests. Its rules check computed contrast, accessible names and ARIA relationships in the rendered document. It ships in neither the library nor the playground. Keyboard, gestures, chart alternatives and screen-reader behavior require additional checks.

See the [readiness review](accessibility-audit.md). Run `pnpm exec playwright test accessibility` after building to scan the gallery, editor, React demos and handbook. Use the CI artifact `playwright-report-<engine>` or run locally with `--reporter=html`. Inspect the `axe-results` attachments for incomplete checks, including image backgrounds and overlapping text. Chromium also checks focus and text visibility in the code editor under emulated forced colors. Keyboard tests cover skip links, chart navigation, dialog focus and tooltip dismissal.

Run `pnpm exec playwright test mobile-touch` for touch taps and synthetic pointer sequences on all three engines. Chromium also exercises native browser touch dispatch via CDP. Firefox and WebKit skip that case. The suite checks gesture routing and scroll intent. Physical device scrolling, magnification and assistive touch remain manual checks. Use `--project=firefox` or another project name to run one engine.

## Test layout & colocation

Test files sit beside the modules they cover (`*.test.ts`). The [2026-12-09 verification run](https://github.com/caeluslabs/ordinate/actions/runs/48322159276) passed **31 Vitest files / 302 tests**, plus five Node size-policy tests. Files are colocated under `packages/core/src/`:

| Directory          | Test file(s)                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/`             | `index.test.ts`                                                                                                                                 |
| `src/adapter/`     | `canvas-adapter.test.ts`, `dom-host.test.ts`                                                                                                    |
| `src/animate/`     | `reconciler.test.ts`                                                                                                                            |
| `src/chart/`       | `a11y.test.ts`, `chart.test.ts`, `patch.test.ts`, `tooltip.test.ts`                                                                             |
| `src/compile/`     | `compile-scene.test.ts`, `decimate.test.ts`, `golden-master.test.ts`, `isolated-points.test.ts`, `stack-domain.test.ts`, `stacked-area.test.ts` |
| `src/data/`        | `adjustments.test.ts`, `data.test.ts`                                                                                                           |
| `src/diagnostics/` | `diagnostics.test.ts`                                                                                                                           |
| `src/entries/`     | `entries.test.ts`                                                                                                                               |
| `src/layout/`      | `layout.test.ts`, `time-bounds.test.ts`                                                                                                         |
| `src/model/`       | `composition.test.ts`, `model.test.ts`                                                                                                          |
| `src/normalize/`   | `normalize.test.ts`                                                                                                                             |
| `src/registry/`    | `registry.test.ts`                                                                                                                              |
| `src/scales/`      | `scales.test.ts`                                                                                                                                |
| `src/scene/`       | `hit-test.test.ts`, `spatial-index.test.ts`, `to-svg.test.ts`                                                                                   |
| `src/scheduler/`   | `scheduler.test.ts`                                                                                                                             |
| `src/text/`        | `measurer.test.ts`                                                                                                                              |
| `src/theme/`       | `theme.test.ts`                                                                                                                                 |

Compile-time contract tests live in `packages/core/src/api/check.ts` and are checked by `pnpm typecheck` (never executed at runtime).

## Recording fake Canvas 2D context

`packages/core/src/adapter/canvas-adapter.test.ts` tests `drawScene` and `createCanvasAdapter` without a browser DOM:

- `recorder()` wraps an empty object in a `Proxy` (`get` returns functions that push `"method(arg1,arg2)"` to `calls`, except `measureText` which returns `{ width: text.length * 6 }`; `set` pushes `"prop=value"`).
- `inOrder(calls, expected)` asserts expected operations occurred in relative order with informative failure output.
- `createPath` option injects `(d) => ({ d })` so `Path2D` is not needed in Node.
- `environment(blobType)` returns fake `document` (returning stub canvas objects tracking `width`, `height`, `style`, `removed`, `getContext`, `toBlob`) and fake `container` elements.

## Testing pure layers headlessly

- **Text measurement:** Pass `createApproximateMeasurer()` (or a custom `TextMeasurer` stub returning controlled `{ width, height, ascent?, descent? }`) to `computeLayout`, `layoutChart`, and `compileScene`.
- **Chart controller:** Inject `ChartServices` (`{ adapter, host, schedule }`) as the 4th constructor argument in tests (see `createFakeEnv()` in `src/chart/chart.test.ts`). Omit `host.requestFrame` for synchronous commits; provide deterministic `requestFrame`, `now`, and `prefersReducedMotion` stubs to step animations frame by frame without timers.
- **SVG & hit testing:** `toSvg(scene)` returns deterministic XML strings; `hitTest(scene, x, y)` runs pure geometry checks over `Scene` data.
- **Browser host unit tests:** `createBrowserHost` in `src/adapter/dom-host.ts` is covered in Node via stubbed DOM objects in `src/adapter/dom-host.test.ts` (selector lookup, `ResizeObserver`, pointer coordinate translation, XSS-safe `setTooltip` forbidding `innerHTML`, cursor restoration, `requestAnimationFrame`, `matchMedia`, `dispose()`).
- **Real-browser smoke tests (Playwright):** `e2e/*.spec.ts` (`pnpm --filter playground build && pnpm test:e2e`, configured in `playwright.config.ts`) runs Chromium, Firefox and WebKit tests against the built `apps/playground` (demos use the public `Chart` API). `@playwright/test` lives strictly as a root `devDependency` (zero runtime dependencies added to `packages/core`), justified to verify real Canvas 2D (`Path2D`, `roundRect`, `measureText`, `toBlob` PNG export), live DOM tooltip overlays & crosshair clamping, curve toggle null-resets, multi/single selection & `states`, legend toggling, Canvas/SVG zero-shift parity, ARIA roles/`dataTable`/keyboard navigation, and `prefers-reduced-motion`. Also runs as the `browser` job in `.github/workflows/ci.yml`: Chromium runs the full suite (and is reported as `browser-smoke`), while WebKit (on PRs) and Firefox (on pushes to `main`) run the engine-sensitive specs (`accessibility`, `inspection`, `mobile-touch`, `fill-rule`, `react-playground`). Locally, `pnpm test:e2e` runs everything on all three engines. Each CI job installs its engine. Chromium uses the headless shell and covers live DPR changes, clipboard access, pixel checks and the packed React 18/19 browser checks. Firefox and WebKit use a clipboard stub to verify copied text. Headed testing requires the full browser. The gallery tests also cover search and filters, responsive light mode, copying current options, randomizing and adding datasets in palette order, switching between pie and donut, and resetting after edits. The editor tests cover live data, missing readings, palette and dataset changes, undo and redo, code round trips, wheel scrolling with synchronized highlights and line numbers, error highlighting and recovery, UTC dates and a narrow viewport. Bar example tests measure horizontal lengths, stacked totals, percentage shares after edits and the zero baseline for gains and losses. The suite also verifies orientation changes, percentage areas, multi-line curves and fills, display settings, category and time axis spacing, independent label edits, explicit numeric time bounds, and point counts across dataset edits. Area opacity checks cover Canvas pixels, SVG fills, code edits, per-series style restoration and undo. The dense rendering tests paste the original 2,000-point stacked and 1,000-point gapped fixtures through Code so gallery examples can stay short. The fill-rule test compares Canvas and SVG pixels with pointer hits on rounded slice corners. The playground exposes the latest committed revision on each card, allowing the smoke suite to wait for real rendering and SVG updates rather than sleeping. Live animated Canvas probes retain the enter-animation settling margin because `rendered` does not mean the animation has completed.
- **Built-artifact smoke check:** `pnpm check:dist` (`scripts/check-dist.mjs`) verifies `packages/core/README.md` + `LICENSE` exist, asserts exact public exports (`Chart`, `OrdinateError`, `defineOptions`, `linkCharts`, `token`) across `dist/index.{js,cjs,d.ts,d.cts}`, checks for internal type leaks (`ChartServices`, `GraphicsAdapter`, etc.), executes basic runtime checks on ESM and CJS, validates all ten public entries plus `dist/internal.{js,cjs}`, and measures six minified consumer fixtures under the cumulative size policy.

The distribution check type-checks the shared declarations and resolves aliases with TypeScript to compare runtime exports in both module formats. It also checks that source maps reference existing relative paths and avoid embedding duplicate source text.

## Browser pixel regression (#57)

After building the core (`pnpm --filter @caelushq/ordinate build`) and installing Chromium (`pnpm exec playwright install --with-deps --only-shell chromium`), run `pnpm test:visual`.

The loopback-only harness loads the built ESM artifacts in real Chromium, with a fixed viewport, locale en-US, UTC, light scheme, reduced motion, and DPR 1 and 2. Geometry fixtures use an approximate measurer and omit text nodes deliberately to isolate antialiasing from font rasterization; the existing live playground smoke suite covers actual text/layout and keyboard behavior. Bar, scatter (circle, square and diamond), proportional bubbles, radar profiles, dense area/gap, donut, dense stacked area and nested winding paths are rendered with Canvas and exported SVG. Full geometry parity allows at most 3% of pixels with a channel delta over 32 (edge rasterization); the checked-in sparse 24×14 grid requires every recorded solid 3×3 CSS-pixel interior region to match within 3 RGB units. Unstable edges are marked `.`; W/B/O/R encode white/blue/orange/red. Independent winding-hole probes and intentional fill-rule/color perturbations verify that the checks can detect regressions. The modular import fixture checks real Canvas, keyboard activation, ARIA table completeness, SVG export and disposal.

The same command uses [shared fixtures](../packages/core/test/series-fixtures.ts) to compare the live SVG DOM with parsed exports across all 41 chart types, including the registered geo map, at both pixel densities. It checks semantic table rows against Home and End announcements, clears the live region on blur, and verifies legend names, bounds and focus after reordering or removing entries. The standalone comparison covers Canvas and SVG for the 40 built-ins. It checks an SVG-only registration, text safety, scaled raster export and element reuse during animation. The playground tests exercise pointer and keyboard interaction on the live SVG surface.

The package run also tests explicit registration, point rendering, updates and disposal for the WebGL 2 adapter. Run `node scripts/bench-draw.mjs` after the core build to compare line, scatter, a cached Canvas marker and WebGL on the same zoom sequence. See [dense scatter rendering](BENCHMARKS.md#dense-scatter-rendering).

### Updating baselines

Run `node scripts/test-browser-pixels.mjs --record > e2e/fixtures/browser-pixels.json` after an intentional geometry change, then review the grid diff (and visually inspect the playground), verify non-background coverage remains meaningful, and run `pnpm test:visual` again. Never auto-update baselines in ordinary CI. The record mode still runs parity, perturbation and modular checks before emitting JSON. No timing thresholds are enforced by visual CI.

For optional browser performance measurements, see [BENCHMARKS.md](BENCHMARKS.md). The playground is available with `pnpm --filter playground dev`.

## Verification command & reporting

Run the full check line before reporting work as done (see [AGENTS.md](../AGENTS.md)):

```bash
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm size && pnpm check:dist
pnpm exec playwright install --with-deps --only-shell chromium
pnpm exec playwright install --with-deps firefox webkit
pnpm test:e2e && pnpm test:visual
node scripts/bench-hit-test.mjs
pnpm bench --json --quick
```

In your report, always include:

- Which commands you ran and whether each passed or failed (with test file/case counts).
- Built gzip sizes vs. `packages/core/size-budget.json`.
- Any checks skipped or left unverified. **Never claim visual correctness unless you actually checked the playground in a browser.**
