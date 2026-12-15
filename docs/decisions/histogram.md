# Histogram series

**Status:** accepted.

## Context

Amendment A5 classifies `histogram` as a dedicated series `type` rather than a preset because binning transforms raw univariate observations into contiguous `[x0, x1)` (with inclusive upper bound `[x0, x1]` on the final bin) frequency intervals before linear axes and bar marks are resolved. Supporting `histogram` in the modular `@caelushq/ordinate` architecture also requires keeping binning and histogram validation logic out of unrelated modular builds (`bar-canvas`, `line-canvas`, `components`).

## Decision

1. **Contract (`src/api/ordinate-api.d.ts`):**
   - Expose `HistogramBin` (`{ readonly x0: number; readonly x1: number; readonly count: number }`), `HistogramEncoding<Row>` (`{ value: Field<Row> }`), and `HistogramSeriesOption<Row, A, I>`.
   - Accept either positional finite numeric arrays (`data: readonly number[]`) or record arrays with `encode: { value }` (local or shared `data`).
   - Disallow incompatible options at both the type level and runtime: `labels`, `dataKey`, `stack`, `stackMode`, `smooth`, `step`, `area`, `decimation`, `orientation`, `innerRadius`, and `outerRadius`. Null gaps and non-finite numbers fail with `OrdinateError('invalid-option')`.
2. **Tree-shakeable binning via `SeriesNormalizer.parseSource`:**
   - Add an optional `parseSource` hook on `SeriesNormalizer` (`src/compile/series-compiler.ts`) invoked by `normalizeOptionsCore`. All observation extraction and binning (`computeHistogramBins`, validation of `bins`, and self-contained decimal-nice edge selection) live exclusively in `src/compile/series/histogram.ts` so `bar`/`line` modular builds omit histogram code completely.
   - Normalized series emit `{ kind: 'bins', bins }` (`NormalizedDataSource`), materialized by `data/engine.ts` with zero baseline on the count axis (`y`) and full `[min(x0), max(x1)]` extent on the X axis.
3. **Binning rules:**
   - **Automatic (`bins` omitted):** Choose a Sturges target count capped at `50` (`Math.min(50, Math.max(1, Math.ceil(Math.log2(n)) + 1))`) and align bin boundaries to decimal-nice numbers covering `[min, max]`.
   - **Integer `bins` (`1..10000`):** Equal-width bins over `[min, max]` using overflow-safe linear interpolation (`min * (1 - t) + max * t`). Non-integer or out-of-range counts throw `OrdinateError('invalid-option')` at `bins`.
   - **Threshold array (`bins: readonly number[]`):** Requires `length >= 2` finite strictly increasing cut points; preserves empty bins (`count: 0`) and excludes out-of-range observations.
   - **Constant & degenerate observations:** Empty non-threshold arrays produce `[]`; constant observations (`min === max`) collapse into one positive-width bin `[min, min + 10^floor(log10(|min|))]` (width `1` at `0`); ultra-narrow ranges never emit duplicate boundaries or loop infinitely.
4. **Axes, marks, interaction, tooltip & ARIA:**
   - Both bound axes must be `'linear'`. Declared `'log'` axes reject with `OrdinateError('unsupported')`, and `'category'` / `'time'` reject with `OrdinateError('invalid-option')`.
   - Each bin compiles to a `RectNode` spanning `[scale(x0), scale(x1)]` (with a subtle `1px` visual separator when `span > 3`) and supports `BarStyle` (including top-only `borderRadius` and hover/selected state transitions) and linear `zoom`.
   - Tooltip `'auto'` trigger selects `'item'` mode for single- or multi-series histogram charts and formats interval titles as `x0–x1`. ARIA announces `<series, >x0–x1: count` and defaults `dataTable` headers to `Range` and `Count` when axis titles are omitted.

## Consequences

- `histogram` joins `bar`, `heatmap`, `line`, `pie`, `radar`, and `scatter` as the seventh registered series compiler and is exported cleanly on `@caelushq/ordinate/series`.
- Modular `/core` consumers that register `bar` or `line` without `histogram` continue to tree-shake `histogramSeriesCompiler` completely.
