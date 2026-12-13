# Guide: Adding a Chart Type

Turns hard rule 8 in [AGENTS.md](../../AGENTS.md) into ordered steps, grounded in how `bar`, `line`, and `pie` are implemented today.

## Step 0: Decide `type` vs `preset` vs plain option (Amendment A5)

Run this check against [v0.4-amendments.md](../design/v0.4-amendments.md) (section A5) **before** touching any file:

1. Does it change the **data contract** (accepted data shape or encoding channels) or require a **different coordinate system**?
   - **Yes → `type`** (TypeScript narrows on `type`). Continue with the steps below.
2. Does it only change **defaults** or expand into a known combination of existing options?
   - **Yes → `preset`** (e.g., `lollipop` is `{ type: 'bar', preset: 'lollipop' }`). Do not add a new `SeriesOption` union member.
3. Is it only a difference in **layout or interpolation** (e.g., `orientation`, `step`, `smooth`, `stackMode`, `layout: 'beeswarm'`)?
   - **Yes → plain option** on the existing `type`.

Check the A5 table first; if the name is absent or ambiguous, add a decision in `docs/decisions/` or `docs/design/v0.4-amendments.md` first.

## Ordered checklist

| #   | Step                                                       | Exact file(s)                                                                                                                        | Done looks like                                                                                                                                                                                              |
| --- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **Contract types**                                         | `packages/core/src/api/ordinate-api.d.ts`                                                                                            | Add style/encoding types (if needed), `<Name>SeriesOption`, and add it to `SeriesOption` (and `SeriesFields` if patchable). Keep additive; keep file style verbatim (excluded from ESLint/Prettier).         |
| 2   | **Compile-time acceptance tests**                          | `packages/core/src/api/check.ts`                                                                                                     | Add valid shorthand/canonical usages **and** `// @ts-expect-error` cases for illegal field names and cross-type options. `pnpm typecheck` passes.                                                            |
| 3   | **Composition grammar** _(only if new mark or coordinate)_ | `packages/core/src/model/composition.ts`                                                                                             | Extend `Mark`, `Coordinate`, `DataTransform`, or `Adjustment` discriminated unions so each mark accepts only its own channels.                                                                               |
| 4   | **Composition recipe**                                     | `packages/core/src/model/from-series.ts`                                                                                             | Add the new branch to `SeriesSpec` and `compose(spec)` returning a `Composition<AnyRow>`.                                                                                                                    |
| 5   | **Taxonomy mapping row**                                   | `docs/decisions/composition-taxonomy.md`                                                                                             | Append a row for the new `type` (explicitly permitted exception to ADR immutability per `docs/decisions/package-name-and-size-budget.md` and `AGENTS.md` rule 7/8).                                          |
| 6   | **Model unit tests**                                       | `packages/core/src/model/model.test.ts`                                                                                              | Assert every new mapping row produced by `compose(spec)` (marks, coordinate, adjustments, color override).                                                                                                   |
| 7   | **Normalization & validation**                             | `packages/core/src/normalize/types.ts`, `packages/core/src/normalize/normalize.ts`, `packages/core/src/normalize/normalize.test.ts`  | Normalize both shorthand and canonical inputs into one `NormalizedSeries` model. Reject unknown keys and invalid values with `OrdinateError(code, msg, { path })` + suggestions.                             |
| 8   | **Data engine & scales**                                   | `packages/core/src/data/engine.ts`, `packages/core/src/data/data.test.ts` _(plus `src/scales/` if a new scale is needed)_            | Materialize rows/keys, run any data transforms, infer/validate axis types and domains, and handle `hiddenSeries`.                                                                                            |
| 9   | **Layout**                                                 | `packages/core/src/layout/layout.ts`, `packages/core/src/layout/layout.test.ts`                                                      | Reserve axis/legend space and assign stable legend item IDs if the chart adds special axes or slice-style legends.                                                                                           |
| 10  | **Scene IR & renderers** _(only if new `SceneNode` kind)_  | `packages/core/src/scene/types.ts`, `to-svg.ts`, `hit-test.ts`, `src/adapter/canvas-adapter.ts` + colocated tests                    | Add node type, SVG replay, pure hit-testing, Canvas drawing, and update `src/animate/reconciler.ts`.                                                                                                         |
| 11  | **Scene compilation**                                      | `packages/core/src/compile/series/`, `series-compiler.ts`, `compile-scene-core.ts`, `src/entries/series.ts`, `compile-scene.test.ts` | Register the compiler in default and modular entries; emit resolved-color nodes, keyed datum refs, full-resolution anchors and animation origins. Handle empty/null states cleanly.                          |
| 12  | **Tooltip & Chart integration**                            | `packages/core/src/chart/tooltip.ts`, `tooltip.test.ts`, `chart.ts`, `chart.test.ts`                                                 | Verify `trigger: 'auto' \| 'item' \| 'axis'`, value lookup in `buildDataEvent`, legend toggling, and scoped events.                                                                                          |
| 13  | **Visual test & gallery example**                          | `apps/playground/src/examples.ts`                                                                                                    | Add a live demo, deterministic geometry/pixel fixtures and real-browser coverage; run `pnpm test:e2e` and `pnpm test:visual` after build. See [TESTING.md](../TESTING.md).                                   |
| 14  | **Status, changeset & verification**                       | `docs/STATUS.md`, `.changeset/` (`pnpm changeset` if user-facing)                                                                    | Update `docs/STATUS.md` in the same commit. Run the full verification line from `AGENTS.md` (`pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm size && pnpm check:dist`). |

---

## Worked example — `scatter`

A5 assigns `scatter` a series type. The [Scatter decision](../decisions/scatter.md) records the coordinate contract and tooltip defaults.

1. `ScatterSeriesOption` accepts numeric pairs or records mapped through `encode.x`, `encode.y` and optional `encode.color`. The type checks reject flat arrays, stacking and smoothing.
2. The recipe in `model/from-series.ts` reuses the Cartesian point grammar. The [mapping table](../decisions/composition-taxonomy.md) and `model/model.test.ts` capture the result.
3. Normalization checks finite coordinates and style options. The data engine verifies both axis bindings, including inferred scales.
4. [The compiler](../../packages/core/src/compile/series/scatter.ts) emits one marker and one anchor per observation. The circle node holds the radius and outline. Square and diamond paths are shared by Canvas and SVG. The pure hit tester checks the outline and retains painter order.
5. Register the compiler in the default registry and modular series entry. Reserve its ID in `registry/builtin.ts` and extend `scripts/check-dist.mjs` to verify the export and tree shaking.
6. The gallery adds Basic scatter and Multiple scatter, a category symbol and [independent X/Y columns](../../apps/playground/src/datasets.ts). Use explicit series IDs for live updates. The point slider keeps hidden values per series and coordinate.
7. Tests cover the compiler, layout through golden snapshots, pixel fixtures at two densities, pointer and keyboard selection, and dataset editing. Record measurements and limitations in [STATUS](../STATUS.md).
