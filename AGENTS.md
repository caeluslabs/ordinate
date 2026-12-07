# AGENTS.md

Guidance for AI coding agents working in this repository. Humans: see `README.md` and `CONTRIBUTING.md`.

## What this is

**Ordinate** is a framework-independent TypeScript charting library (Chart.js ergonomics, ECharts-style declarative options). Status: **pre-alpha**. The `Chart` class and end-to-end rendering pipeline now exist on `ordinate/internal` (the public `ordinate` entry remains type-only until tooltip and animation polish land for `0.1.0`). Do not assume anything not listed under "What exists".

Target API:

```ts
new Chart('#chart', { type: 'bar', labels: ['Jan', 'Feb', 'Mar'], data: [100, 200, 150] });
```

## Sources of truth (highest precedence first)

1. `packages/core/src/api/ordinate-api.d.ts` and `check.ts`: the compile-checked contract (v0.4). `pnpm typecheck` enforces it.
2. `docs/design/v0.4-amendments.md`: resolved decisions A1 to A14. Wins over the long reference.
3. `docs/decisions/*.md`: renderer, composition taxonomy, packaging and dependencies.
4. `docs/design/architecture.md` and `docs/design/api-spec.md`.
5. `docs/design/api-reference.md` (the long v0.3 reference), if present: a target, not a commitment.

If something is unspecified or two sources disagree, stop and report it. Do not invent public API.

## Architecture in brief

```
options -> validation/normalization -> canonical model -> data engine -> scales -> layout (uses TextMeasurer)
        -> series geometry (compose -> Composition) -> Scene IR -> reconciler/animator -> GraphicsAdapter (Canvas)
SVG output = toSvg(Scene)
```

- **Chart types are compositions, not classes:** marks + coordinate + encodings + data transforms + adjustments (stack, dodge). `model/from-series.ts` holds the recipes for bar, line and pie.
- **The Scene IR** (`src/scene`) is plain data. Everything above the graphics adapter is pure and DOM-free, and is tested without a browser.
- **The Canvas adapter only draws scenes.** Animation lives above it (reconciler produces a Scene per frame). SVG export replays the scene.
- **Shorthand and canonical options normalize into one model.** Never create two code paths.

## What exists

`src/api` (contract), `normalize` (validation and canonical normalization), `data` (materialization, transforms, axis inference), `layout` (box layout using `TextMeasurer`), `theme` (`light`/`dark` palettes, `$token[/0..100]` resolver, `token()`), `compile` (`compileScene`, `buildCurvePath` for line/area/bar/pie + legend + axes + annotations), `scheduler` (dirty flags, microtask batching, `flush()` barrier), `chart` (`Chart`, `defineOptions`, atomic `update()` patcher), `model` (composition types, `compose`, `resolveCurve`), `scene` (types, `toSvg`, `hitTest`), `adapter` (contract, Canvas adapter, `dom-host`), `scales` (linear, band/category, time, nice ticks and domains), `text` (measurers), `registry`, `diagnostics` (`OrdinateError`, `didYouMean`), and `apps/playground` (live `new Chart()` demos on Canvas + SVG replay + PNG export).

**Not yet:** log scale, per-corner rounded bar rects, interactive tooltip, interactive legend toggling, reconciler/animator, public `ordinate` runtime export, live SVG renderer, React.

## Commands

```bash
pnpm install
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm size
pnpm format                          # fix formatting
pnpm --filter playground dev         # visual check
```

All of the first line must pass before you report work as done.

## Hard rules

1. **Zero runtime dependencies in the core.** No new dependencies without a written justification. D3 modules only inside a future chart-family entry, behind an interface.
2. **Never silently accept invalid configuration, and never silently fall back** to another renderer or format. Throw `OrdinateError(code, message, { path })` with the option path and a "did you mean" suggestion where useful.
3. **Contract changes:** edit `ordinate-api.d.ts` and `check.ts` together, including `@ts-expect-error` cases for what must stay illegal. Additive unless explicitly versioned.
4. `src/api/**` is excluded from ESLint and Prettier on purpose. Keep it verbatim in style.
5. **No DOM access** outside `src/adapter/` and `apps/`. Logic takes injected services (`TextMeasurer`, factories).
6. **No import side effects** (package is `sideEffects: false`). Registries are instances, not globals.
7. Do not raise `packages/core/size-budget.json` or edit accepted ADRs to fit your change. Add a new ADR that supersedes.
8. **New chart type = all of:** type in the contract, `check.ts` cases, recipe plus a row in the mapping table (`docs/decisions/composition-taxonomy.md`) tested in `model/model.test.ts`, unit tests, visual test, gallery example. Apply the `type` versus `preset` rule (amendment A5).

## Conventions

- TypeScript strict, plus `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`. No `any`. A parameter that may be passed `undefined` explicitly is typed `x?: T | undefined`.
- ESM with `.js` extensions in relative imports.
- Tests are colocated `*.test.ts` (Vitest). The Canvas adapter is tested with a recording fake context.
- Scene colors are already-resolved CSS colors; `$accent-1` style tokens resolve before the scene is built.
- Angles are radians, 0 at 12 o'clock, increasing clockwise. Encoding channels `x` and `y` are always physical, even for horizontal bars.
- Add a changeset (`pnpm changeset`) for user-facing changes.

## Known gaps

Rounded rects round all four corners (per-corner radii needed for top-rounded bars). Log scale is not implemented yet (linear, band/category, and time scales exist). `renderer: 'svg'` live mode is unimplemented and must be rejected with an `unsupported` error.

## Next work, in order

1. Tooltip, interactive legend toggling, per-corner rounded rects, and rotated vertical axis titles.
2. Reconciler/animator (interpolated Scene IR per frame with easing & reduced-motion support).
3. Promote `Chart`, `defineOptions`, and `token` to the public `ordinate` entry (`src/index.ts`), deploy playground demo, and cut `0.1.0`.

## Working agreements

- Small, reviewable commits. Write a short plan before large changes.
- Design decisions go in a new ADR or the amendments file, not silently into code.
- Report what you ran and what passed. Do not claim visual correctness without checking the playground.
