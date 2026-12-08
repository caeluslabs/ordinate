# Testing

Tests use **Vitest** (`pnpm test` runs `pnpm -r test`, which executes `vitest run` inside `packages/core`). All tests are pure Node tests with no browser dependency.

## Test layout & colocation

Test files sit beside the modules they cover (`*.test.ts`). Currently **22 test files** (`157` tests):

| Directory          | Test file(s)                                                        |
| ------------------ | ------------------------------------------------------------------- |
| `src/`             | `index.test.ts`                                                     |
| `src/adapter/`     | `canvas-adapter.test.ts`, `dom-host.test.ts`                        |
| `src/animate/`     | `reconciler.test.ts`                                                |
| `src/chart/`       | `a11y.test.ts`, `chart.test.ts`, `patch.test.ts`, `tooltip.test.ts` |
| `src/compile/`     | `compile-scene.test.ts`                                             |
| `src/data/`        | `data.test.ts`                                                      |
| `src/diagnostics/` | `diagnostics.test.ts`                                               |
| `src/layout/`      | `layout.test.ts`                                                    |
| `src/model/`       | `composition.test.ts`, `model.test.ts`                              |
| `src/normalize/`   | `normalize.test.ts`                                                 |
| `src/registry/`    | `registry.test.ts`                                                  |
| `src/scales/`      | `scales.test.ts`                                                    |
| `src/scene/`       | `hit-test.test.ts`, `to-svg.test.ts`                                |
| `src/scheduler/`   | `scheduler.test.ts`                                                 |
| `src/text/`        | `measurer.test.ts`                                                  |
| `src/theme/`       | `theme.test.ts`                                                     |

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
- **Browser host tests:** `createBrowserHost` in `src/adapter/dom-host.ts` is covered in Node via stubbed DOM objects in `src/adapter/dom-host.test.ts` (selector lookup, `ResizeObserver`, pointer coordinate translation, XSS-safe `setTooltip` forbidding `innerHTML`, cursor restoration, `requestAnimationFrame`, `matchMedia`, `dispose()`). Real Chromium execution is still pending a Playwright smoke suite.
- **Built-artifact smoke check:** `pnpm check:dist` (`scripts/check-dist.mjs`) verifies `packages/core/README.md` + `LICENSE` exist, asserts exact public exports (`Chart`, `OrdinateError`, `defineOptions`, `token`) across `dist/index.{js,cjs,d.ts,d.cts}`, checks for internal type leaks (`ChartServices`, `GraphicsAdapter`, etc.), executes basic runtime checks on ESM and CJS, and validates `dist/internal.{js,cjs}`.

## Visual tests today

**There is no automated visual regression or browser test suite in this repository** (no Playwright/Puppeteer/Cypress dependency or CI job).

Today, a "visual test" means manually running the Vite playground:

```bash
pnpm --filter playground dev
```

`apps/playground` renders 4 live `new Chart()` demos (`apps/playground/src/main.ts`: Line + Area, Dual-Axis Business Performance, Grouped Bars, Donut) with Canvas/SVG replay toggles, SVG download, and `2×`/`4×`/`6×` PNG export.

## Verification command & reporting

Run the full check line before reporting work as done (see [AGENTS.md](../AGENTS.md)):

```bash
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm size && pnpm check:dist
```

In your report, always include:

- Which commands you ran and whether each passed or failed (with test file/case counts).
- Built gzip sizes vs. `packages/core/size-budget.json`.
- Any checks skipped or left unverified. **Never claim visual correctness unless you actually checked the playground in a browser.**
