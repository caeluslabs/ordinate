# Ordinate — Public API contract (v0.4 draft)

**Status:** Implemented subset of the v0.4 contract; the contract version is separate from the npm package version. The normative declarations and compile-only checks are in `packages/core/src/api/`. [STATUS.md](../STATUS.md) lists implemented and explicitly unsupported features; [v0.4-amendments.md](v0.4-amendments.md) takes precedence for design decisions. The original specification preceded runtime implementation; Ordinate's own Canvas adapter superseded the proposed ZRender adapter (Amendment A1).

## 1. Configuration

```ts
import { Chart, defineOptions } from '@caelushq/ordinate';

const chart = new Chart('#chart', {
  type: 'bar',
  labels: ['Jan', 'Feb', 'Mar'],
  data: [100, 200, 150],
});
```

The shorthand is exactly one series. It may also use records with `encode`, or a pie's named values. The canonical form is a nonempty `series` array, with optional shared record data or local data in each series. Never mix top-level `type` and `series`. Both normalize into the same internal model. There is no separate shorthand renderer.

```ts
const sales = [
  { month: 'Jan', revenue: 100000, margin: 0.4 },
  { month: 'Feb', revenue: 200000, margin: 0.32 },
];
const options = defineOptions({
  title: 'Business performance',
  data: sales,
  dataKey: 'month',
  locale: 'en-IN',
  series: [
    { id: 'revenue', type: 'bar', encode: { x: 'month', y: 'revenue' }, color: '$accent-1' },
    { id: 'margin', type: 'line', encode: { x: 'month', y: 'margin' }, axis: { y: 'y2' }, smooth: true },
  ],
  axes: {
    y: { min: 0, format: { style: 'currency', currency: 'INR' } },
    y2: { position: 'right', format: { style: 'percent' } },
  },
  legend: 'auto',
  tooltip: true,
  theme: 'light',
});
const performance = new Chart('#performance', options, { renderer: 'canvas' });
```

See [the composition mapping](../decisions/composition-taxonomy.md) for supported series and [A13–A16](v0.4-amendments.md#a13-per-family-data-contracts-6-46) for hierarchy, flow, export, inspection and WebGL contracts. A10 modular registrations, named themes, `@caelushq/ordinate/server`, and `@caelushq/ordinate/react` are implemented; see the [README modular example](../../README.md#modular-tree-shakable-imports) and the [React and SSR guide](../guides/react-and-ssr.md). The shared-data generic currently describes one record schema; heterogeneous series-local record inference requires a separate design. Local numeric arrays and tuples are supported, as are local named pie values. Local record data can be explicitly typed with the shared row generic. Record data requires encoding; local data takes precedence over shared data. The constructor rejects missing sources or incompatible encodings at runtime.

Identity: explicit series IDs must be unique. Anonymous series get deterministic internal IDs for the life of the configuration; give them explicit IDs for targeted updates. `dataKey` is a field name, not a visual channel. A series-local key overrides the chart key; local record data does not inherit the chart key unless that field is present (otherwise use an explicit local key or row index). Explicit keys must be unique, non-null strings or finite numbers. Index identity is positional, not stable after reordering. Named pie values do not imply unique identity.

`axes` defines axes; `axis` binds a series to an axis by physical channel. `x` and `y` can be inferred; custom IDs must be declared. String categories infer categorical scales; numeric coordinates infer linear scales; `Date` values infer time scales. ISO date strings require explicit time configuration. Numeric positional arrays use generated categories if no labels are supplied. Horizontal shorthand flips category and value axis roles. Explicit `encode` always uses physical x/y. Positional tuples use physical x/y and are not flipped. Bar baseline is zero except for explicitly configured compatible axes; reject log bars in this initial scope. Labels must match positional numeric arrays in length; null values are gaps/missing marks. Pie values must be nonnegative and finite; all-zero data produces an empty state. Stacks match by ID and compatible axes; all members use the same stack mode. Normal stacks separate positive and negative contributions; percentage stacks initially accept nonnegative values only and normalize each category to 100 (zero-total categories remain empty).

Category axes automatically thin displayed tick labels using the measured maximum label width (top/bottom) or height (left/right), a 4 CSS-pixel separation, and the actual band step. The first label is retained and subsequent labels appear at regular intervals; the final category is labeled only if it falls on that interval. All categories, data marks, configured grids, tooltip and keyboard/ARIA coverage remain intact. Sparse axes keep all labels when they fit. Resizing or changing the formatter recomputes the interval; there is no new public tick-density or label-rotation option. Axis title rotation is unchanged. This policy does not wrap or truncate individual labels.

## 2. Appearance and defaults

| Option | Default |
|---|---|
| Renderer | Canvas by default. Pass `{ renderer: 'svg' }` in the third constructor argument for live SVG. Register `webgl` from `/webgl` before requesting `renderer: 'webgl'`. |
| Theme | `light` |
| Locale | Environment locale (set explicitly for deterministic SSR/exports) |
| Legend | `auto`: multiple named series or meaningful pie categories |
| Tooltip | On; auto chooses item or axis |
| Animation | On, 400 ms; respects system reduced motion |
| Responsive | On; ResizeObserver, with manual resize fallback |
| Aria | On; semantic descriptions and keyboard access where supported |
| Zoom | Off |

SVG uses a CSS-pixel viewport and ignores device pixel ratio for drawing. Raster exports use the requested export scale on all renderers. With `/core`, register `svg` from `/renderers` for live SVG or SVG export and `canvas` for Canvas display.

`color` is semantic: fill for bars, stroke for lines, default sector color for pie; explicit styles override semantic color, while supported `encode.color` mappings take precedence over the constant color. On `line`, `encode.color` splits the continuous curve into contiguous colored runs preserving tangents, coloring markers and tooltip swatches per datum (see [line-color-encoding.md](../decisions/line-color-encoding.md)). Palette controls categorical colors; `style.fill` is not a line style (use `area.style`). Theme color references use `$token` or `$token/50` for 50% opacity. Token names are case-sensitive letters, numbers, hyphens and underscores, starting with a letter; opacity is 0–100 and multiplies existing alpha. `token(name, opacity)` accepts a typed token name and opacity 0–1. All color-valued options accept literal CSS colors or tokens; no CSS chart rendering is required. Raw strings need runtime validation, so module augmentation alone cannot reject misspelled token literals. Missing tokens and cycles are invalid. Inline themes and registered named themes extend `light`. Register a `ThemeRegistration` (`kind: 'theme'`, a non-empty trimmed `id`, and `definition: ThemeOptions`) with `Chart.use` before selecting the ID; root, `/core` and `/all` share registrations. `light` and `dark` are reserved. Registration validates token references, palettes and options eagerly and snapshots the definition. Chart-level `palette` overrides the theme palette. Unknown names fail with suggestions; injected registries remain isolated. Named themes do not inherit other named themes.

Use `Intl.NumberFormat` options, `{ date: Intl.DateTimeFormatOptions }`, or a callback. D3-style format strings are reserved for a registered optional formatter; reject them when unavailable. Callbacks are not portable JSON. A chart needs a sized host or a responsive aspect ratio; width/height initialization values take precedence. Resize and font-load invalidation must not mutate user options.

## 3. Instance methods

```ts
const nextSales = [{ month: 'Jan', revenue: 120000, margin: 0.42 }];
performance.update({ data: nextSales });
performance.update({ series: [{ id: 'margin', smooth: false }] });
const off = performance.on('click', { series: 'revenue' }, e => console.log(e.datum));
await performance.flush();
const png = await performance.export('png', { scale: 2 }); // Blob
const svg = await performance.export('svg'); // string
const csv = await performance.export('csv'); // visible rows with a header
const json = await performance.export('json'); // serialized array of visible rows
off();
performance.dispose();
```

- `update(patch): this`: validate and commit atomically, then schedule rendering. Deep-merge ordinary configuration objects; replace primitives, functions, dates and all arrays except `series`. `undefined` leaves unchanged, `null` resets optional settings; null inside data stays data. A supplied data source is replaced as a whole. Series patches match explicit IDs, preserve order, append fully specified new series, and remove via `{ id, remove: true }`. Unknown ID without a complete series definition is invalid. Changing series type or reordering uses `replace()`. Removing the last series is invalid. Removing referenced axes or resetting required fields is invalid. Patch errors leave the previous model intact. `data` patches on shorthand replace its sole series source; in canonical form they replace shared records. Shorthand may patch its existing named series but structural changes require `replace()` with the canonical form. Resetting a local data source requires a valid inherited source/encoding. Raw patch types are necessarily broader than the live model; runtime validation enforces its actual mode, schema and type.
- `replace(options): this`: replace configuration completely, reset transient view state, reuse the host and renderer. The static row/axis/series generic parameters describe the original contract; use an explicitly wider chart type for dynamic IDs or construct a new chart for incompatible record schemas. Old listeners remain registered until unsubscribed or disposal; a scope matches only if the ID exists.
- `getOption()`: return a detached configuration snapshot in the public shape (shorthand or canonical), without transient view state or materialized defaults. Data and function references may be shared; treat them as immutable.
- `on(event, handler)` / `on(event, {series, key?}, handler)`: return an idempotent unsubscribe function. Scope is available for data events; static series IDs are checked when inferred. `datum` can be a row, positional value, tuple or named pie value; `key` is the actual identity value. Use explicit wider ID generics for dynamically added IDs. Runtime rejects invalid scope references when registered. Handler failures must not interrupt other subscribers.
- `resize(): this`: remeasure host and schedule layout. `flush(): Promise<void>` waits for the current scheduled revision to commit; it does not wait for animation completion. Updates after the call are not part of the barrier. Reject on render error or disposal before commit.
- `export(format, options)`: asynchronous; flush pending updates and export the committed final target scene, not an intermediate animation frame. PNG/JPEG/WebP return `Blob`; SVG returns vector markup `string`. CSV and JSON return visible data as strings without image options. Raster scale defaults to 1, quality is optional for JPEG/WebP. Reject unsupported formats, unavailable encoders or unsupported renderer features rather than silently returning another format. SVG export must replay the independent scene, not embed a screenshot as a substitute for vectors.
- When an exported SVG is inlined in a page, style its root with a direct-child selector such as `.container > svg`; broader descendant selectors can also match the nested SVG viewports used for plot clipping.
- `dispose(): void`: idempotently stop scheduling/animations, disconnect observers/listeners, release graphics and reject outstanding work that cannot complete. Unsubscribe remains safe. Other instance operations after disposal are invalid.

## 4. Contract and runtime verification

`ordinate-api.d.ts` contains declarations only. `check.ts` contains compile-only examples and expected type errors; it must never be run as JavaScript. The checked surface covers literal row fields, mutual exclusion of options, chart-specific options, declared axes, scoped events and token helpers. Runtime validation and tests cover identity, data lengths, update atomicity, defaults, disposal, export and scheduling. The Canvas adapter and headless model implement the contract; unsupported options are explicitly rejected. Future additions should be additive or explicitly versioned.

TypeScript 5.4+ is required for `NoInfer`; the repository uses TypeScript `~5.9.3`. Recommended settings: `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`. This draft is deliberately smaller than the long-term 100+ chart catalog.


## 5. v0.4 changes

Additive only. `ordinate-api.d.ts` and `check.ts` are the normative statement; see `v0.4-amendments.md` for the reasoning and the sections of the long reference they amend.

- `subtitle` option (same shape as `title`).
- Animation: `easing`, per-phase `enter` / `update` / `exit` (`duration`, `delay`, `easing`), `stagger`.
- Axis `grid` is `boolean | { style }`. Grid is configured on axes only; there is no top-level `grid`.
- Line `step: 'before' | 'middle' | 'after'`, mutually exclusive with `smooth`. `smooth: true` is monotone cubic interpolation; `smooth: <0..1>` is a bezier smoothing factor.
- There is no `chart.off()`. `on()` returns the unsubscribe function.

### Large accessibility tables

With `aria.dataTable: true`, the browser host creates a native semantic table immediately for up to 1,000 visible rows. Above that threshold, a native disclosure labelled with the row count opens the complete visually hidden table on demand and removes it on close. The chart keyboard and selection model remains complete regardless of disclosure state; custom hosts still receive the full table snapshot. See [the design decision](../decisions/large-semantic-tables.md) for lifecycle and trade-offs.
