# Glossary

Short definitions derived from `packages/core/src` and [v0.4-amendments.md](./design/v0.4-amendments.md).

**Scene IR**
Plain-data, renderer-independent drawing tree (`Scene` and `SceneNode`: `group`, `rect`, `circle`, `path`, `arc`, `text`) defined in `src/scene/types.ts`.
All colors are already-resolved CSS strings; Canvas draws it (`drawScene`) and SVG replays it (`toSvg`).

**Composition**
Internal declarative recipe (`Composition<Row>` in `src/model/composition.ts`) combining `coordinate`, optional `transforms` and `adjustments`, and nonempty `marks`.
Chart types are compositions produced by `compose()` in `src/model/from-series.ts`, never class hierarchies.

**Mark**
A visual primitive in the composition grammar (`rect`, `line`, `area`, `arc`, `point`, `text` in `src/model/composition.ts`).
Modeled as a discriminated union on `type` so each mark accepts only its own encoding channels and style (`curve` lives on `line`/`area`).

**Coordinate**
Spatial mapping system (`Coordinate` in `src/model/composition.ts`), currently `cartesian` (with optional `transpose`) or `polar` (with optional radii/angles).
`transpose: true` puts the category axis vertical for horizontal bars while keeping `x`/`y` encoding channels physical.

**Encoding**
Mapping from record field names (`Field<Row>`) to a mark's visual channels (e.g., `x`, `y`, `color`, `angle`, `size`, `text`).
Defined per mark in `src/model/composition.ts` and per public series type (`CartesianEncoding`, `PieEncoding`) in `src/api/ordinate-api.d.ts`.

**Data transform**
Row-to-row operation (`DataTransform<Row>`: `sort`, `bin`, `normalize`, `cumulative`) executed in the data engine (`applyTransforms` in `src/data/engine.ts`) **before** scales.
Deliberately separate from position adjustments (Amendment A4); never mutates input rows.

**Position adjustment**
Post-scale geometry layout rule (`Adjustment<Row>`: `stack` with `normal` or `percent` mode, and `dodge`) applied in the geometry stage (Amendment A4).
Derived from options (`stack`, `stackMode`, `orientation`, peer series), not configured via `transforms`; in polar coordinates `stack` (`percent`) produces pie angles.

**Canonical model**
Validated, fully structured internal representation (`CanonicalOptions` in `src/normalize/types.ts`) produced by `normalizeOptions()`.
Every downstream stage (`prepareData`, `layoutChart`, `compileScene`, `Chart`) consumes this single model.

**Graphics adapter**
Boundary interface (`GraphicsAdapter` in `src/adapter/graphics-adapter.ts`) that owns pixels: `mount`, `render`, `resize`, `hitTest`, `toBlob`, `dispose`, plus `measurer`.
Has no animation API (Amendment A2); today only the Canvas adapter (`canvas-adapter.ts`) is implemented.

**Reconciler**
Pure, DOM-free layer above `GraphicsAdapter` (`src/animate/reconciler.ts`) that interpolates between previous and target `Scene` IR trees at a given elapsed time.
Produces one `Scene` per frame (`reconcileScene`, driven by `createAnimator`) so every adapter gets animation automatically (Amendment A2).

**Token**
Semantic theme color reference written `$name` or `$name/0..100` (opacity percentage), or built with `token(name, opacity?)` in `src/theme/theme.ts`.
Resolved against `ThemeTokens` (`accent-1`, `accent-2`, `background`, `text`, `border`) before Scene IR nodes are created; missing tokens and cycles throw `OrdinateError`.

**type vs preset**
Amendment A5 rule: a chart name is a **`type`** when it changes the data contract or needs a new coordinate system (TypeScript narrows on `type`).
It is a **`preset`** when it only changes defaults or expands into existing options (e.g., `lollipop` is a `bar` preset); layout/interpolation variants stay plain options.

**Shorthand vs canonical options**
Shorthand (`ShorthandOptions`) defines a single top-level series with `type` + required `data` (and forbids `series`); canonical (`FullOptions`) supplies a nonempty `series` array (and forbids top-level `type`).
Both normalize into the same `CanonicalOptions` model in `src/normalize/normalize.ts`—there is never a second rendering path.
