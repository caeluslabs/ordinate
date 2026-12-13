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

## Worked example: `scatter` _(illustrative walkthrough, not implemented)_

Grounded strictly in `ordinate-api.d.ts`, `model/composition.ts`, and Amendment A5. **No source code exists for `scatter` today.**

- **A5 check:** `scatter` is explicitly listed as a **`type`** in Amendment A5. (`strip` and `eventPlot` are `preset`s on `scatter`; `beeswarm` is a plain `layout` option on `scatter`.)
- **Existing grammar check:** `packages/core/src/model/composition.ts` already defines `PointEncoding<Row>` (`x`, `y`, `size?`, `shape?`, plus common `color?`, `opacity?`, `group?`) and `{ type: 'point'; encode: PointEncoding<Row>; style?: GraphicStyle }`, as well as `{ type: 'cartesian' }`.
- **Files to update:**
  1. `ordinate-api.d.ts`: Define `ScatterSeriesOption` (style, encoding channels including `size`/`shape` if exposed — _exact fields TBD: not yet in v0.4 contract_) with `type: 'scatter'` and `never`-typed incompatible options (`smooth`, `step`, `area`, `orientation`, `innerRadius`), and add it to `SeriesOption`.
  2. `check.ts`: Add valid record/positional `scatter` calls plus `@ts-expect-error` checks (e.g., `smooth: true` on `scatter`, unknown encoded field).
  3. `from-series.ts`: Add `{ type: 'scatter'; encode: ... }` to `SeriesSpec` and a `case 'scatter'` in `compose()` returning `{ coordinate: { type: 'cartesian' }, marks: [{ type: 'point', encode }] }`.
  4. `composition-taxonomy.md` & `model.test.ts`: Add row `scatter | point | cartesian | none` and matching `compose()` test.
  5. `normalize/types.ts`, `normalize/normalize.ts`, `normalize.test.ts`: Accept `'scatter'` in shorthand and canonical modes; reject unknown keys and bar/line/pie-only options. (_Accepted positional data shapes TBD._)
  6. `data/engine.ts` & `data.test.ts`: Bind `x` and `y` channels without forcing a bar zero-baseline; validate numeric/time/category values. (_Size scale domain rules TBD if `encode.size` is exposed._)
  7. `compile/series/`, `series-compiler.ts`, `src/entries/series.ts` & `compile-scene.test.ts`: Register a compiler and emit `circle` `SceneNode`s with `ref: { seriesId, dataIndex }` (or additional shapes if `encode.shape` is exposed — _TBD_).
  8. `chart/tooltip.ts` & `tooltip.test.ts`: Confirm `trigger: 'auto'` behavior for `scatter` (_item vs axis — TBD_).
  9. `apps/playground/src/examples.ts`: Add a live `scatter` example and verify it in the browser. Set the sample `range` for randomization and use explicit series IDs for updates. The point slider uses the initial labels as its range. Supply `pointLabels` for additional categories when expanding a sample. Extend [`dataGrid`](../../apps/playground/src/datasets.ts) if the data needs a new table layout. For a new gallery category, extend `Example['category']` and add a matching SVG symbol in `apps/playground/index.html`. The filters and counts come from the example catalog.
  10. `docs/STATUS.md`: Move `scatter` to Implemented and update bundle size figures.
