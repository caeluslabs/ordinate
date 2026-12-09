# AGENTS.md

Guidance for AI coding agents working in this repository. Humans: see `README.md` and `CONTRIBUTING.md`.

## What this is

**Ordinate** (`@caelushq/ordinate`) is a framework-independent TypeScript charting library (Chart.js ergonomics, ECharts-style declarative options). Status: **0.x alpha** (repository version is in `packages/core/package.json`; published npm versions may differ). The public `@caelushq/ordinate` entry (`src/index.ts`) exports `Chart`, `OrdinateError`, `defineOptions`, and `token` (plus v0.4 types); lower-level engine building blocks live on `@caelushq/ordinate/internal`. Do not assume anything not listed in `docs/STATUS.md`.

Target API:

```ts
new Chart('#chart', { type: 'bar', labels: ['Jan', 'Feb', 'Mar'], data: [100, 200, 150] });
```

## Sources of truth (highest precedence first)

1. `packages/core/src/api/ordinate-api.d.ts` and `check.ts`: the compile-checked contract (v0.4). `pnpm typecheck` enforces it.
2. `docs/design/v0.4-amendments.md`: resolved decisions A1 to A14. Wins over the long reference.
3. `docs/decisions/*.md`: renderer, composition taxonomy, packaging and dependencies.
4. `docs/design/architecture.md` and `docs/design/api-spec.md`.
5. `docs/design/api-reference.md` (the external long v0.3 reference, not checked into this repo), if present: a target, not a commitment.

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

## Status

See [`docs/STATUS.md`](docs/STATUS.md) for the single source of truth on what is implemented, not implemented, known gaps, open decisions, bundle sizes, and ordered next work. Update it in the same commit as any feature or fix.

## Docs index

- [`docs/STATUS.md`](docs/STATUS.md) — current implementation status, gaps, bundle sizes, open decisions, next work
- [`docs/guides/adding-a-chart-type.md`](docs/guides/adding-a-chart-type.md) — step-by-step recipe for hard rule 8 and A5 `type` vs `preset`
- [`docs/tasks/README.md`](docs/tasks/README.md) — task brief workflow, template, and example task
- [`docs/decisions/README.md`](docs/decisions/README.md) — ADR index, template, and superseding rule
- [`docs/LEARNINGS.md`](docs/LEARNINGS.md) — one-line lessons for easy-to-miss conventions
- [`docs/GLOSSARY.md`](docs/GLOSSARY.md) — short definitions of internal terms
- [`docs/TESTING.md`](docs/TESTING.md) — Vitest colocation, fake canvas recorder, headless testing, playground checks

## Commands

```bash
pnpm install
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm size && pnpm check:dist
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
7. **Accepted ADRs are immutable** — add a new ADR that supersedes instead of editing them (exception: additive rows in the mapping table of `docs/decisions/composition-taxonomy.md` under rule 8). Never silently raise ceilings, reset baselines or weaken consumer checks; any change to `packages/core/size-budget.json` or `size-policy.json` requires measured deltas and explicit PR justification (see `docs/decisions/bundle-size-regression-policy.md`).
8. **New chart type = all of:** type in the contract, `check.ts` cases, recipe plus a row in the mapping table (`docs/decisions/composition-taxonomy.md`) tested in `model/model.test.ts`, unit tests, visual test, gallery example. Apply the `type` versus `preset` rule (amendment A5).

## Conventions

- TypeScript strict, plus `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`. No `any`. A parameter that may be passed `undefined` explicitly is typed `x?: T | undefined`.
- ESM with `.js` extensions in relative imports.
- Tests are colocated `*.test.ts` (Vitest). The Canvas adapter is tested with a recording fake context.
- Scene colors are already-resolved CSS colors; `$accent-1` style tokens resolve before the scene is built.
- Angles are radians, 0 at 12 o'clock, increasing clockwise. Encoding channels `x` and `y` are always physical, even for horizontal bars.
- Add a changeset (`pnpm changeset`) for user-facing changes.

## Working agreements

- Small, reviewable commits. Write a short plan before large changes.
- Design decisions go in a new ADR or the amendments file, not silently into code.
- Report what you ran and what passed. Do not claim visual correctness without checking the playground.
- Optional session continuity: `HANDOFF.md` is gitignored for local-only, unfinished multi-session WIP. Only create it when pausing mid-task; keep it concise, never duplicate `docs/STATUS.md`, `docs/LEARNINGS.md`, or `docs/tasks/`, and remove it once the work is committed.
