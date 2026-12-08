# @caelushq/ordinate

## 0.1.1

### Patch Changes

- c98ac5f: Fix extreme-magnitude numeric tick/tooltip formatting, dynamic Canvas DPR updates, and keyed mark reconciliation:

  - **Axis & tooltip numeric formatting (`#25`, `#26`):** Preserve distinct tick labels for tiny values (`< 1e-4`) and closely-spaced decimal steps, and format extreme large magnitudes (`>= 1e9`) in locale-aware scientific notation (keeping `0` as `'0'`) when no explicit `axis.format` is configured.
  - **Dynamic Canvas `devicePixelRatio` refresh (`#27`):** Observe DPR increases and decreases via re-armed `(resolution: <dpr>dppx)` media queries and `chart.resize()`, refreshing Canvas backing dimensions, transform, and rendering while respecting explicit `init.devicePixelRatio` overrides and preserving CSS-coordinate hit testing.
  - **Stable `dataKey` mark reconciliation (`#28`):** Propagate explicit record `dataKey` identity onto Scene IR `NodeRef`s so reordered, inserted, and removed marks animate by stable datum identity while preserving positional `dataIndex` for events and hit testing.

## 0.1.0

### Minor Changes

- 51ef938: Initial `0.1.0` release of `@caelushq/ordinate`: zero-dependency composition-based charting engine (`bar`, `line`/`area`, `pie`/donut) with shorthand & canonical v0.4 options, `OrdinateError` diagnostics, `linear`/`band`/`time` scales, theme tokens, Canvas 2D adapter, deterministic `toSvg` vector replay & raster export, Scene IR animation reconciler, tooltips, interactive legend toggling, `series[].states` & `interaction.selection`, and WAI-ARIA accessibility (`aria` attributes, keyboard traversal, optional `dataTable`).
