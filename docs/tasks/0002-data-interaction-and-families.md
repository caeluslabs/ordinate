# Data export, chart interaction and new families

**Status** — Implemented

## Goal

Make chart data reusable, improve inspection and selection, and support hierarchical and flow data. Evaluate WebGL against real chart workloads before adding an optional renderer.

## Context

Follow the [contract](../../packages/core/src/api/ordinate-api.d.ts), [amendments A5, A10–A14](../design/v0.4-amendments.md), [renderer decision](../decisions/renderer.md), [composition taxonomy](../decisions/composition-taxonomy.md) and [status](../STATUS.md).

## Plan and acceptance criteria

1. Measure 100,000-point line and scatter updates in Chromium. Separate the time spent submitting draws from the rest of the chart update. Require an end-to-end improvement before shipping a separate WebGL entry.
2. Record agreed contracts in the amendments, declarations and positive and negative type checks. Implement CSV and JSON in the chart export path. Test records, positional data, streaming, filtering, escaping and empty data.
3. Generate labels in the scene so Canvas, SVG and server output agree. Test negative bars, stacked series, point density, clipped marks and small slices.
4. Integrate axis pointers and brush gestures with the existing host and interaction state. Test tooltip and zoom coexistence, cancellation, keyboard clearing, touch and disposal.
5. Add typed hierarchy and flow families with validation, composition recipes, taxonomy rows, model, layout and visual tests, and gallery examples for treemap, sunburst and Sankey. Verify invalid values, cycles, ambiguous IDs and missing links fail at the offending path.
6. Update status, examples, changesets and measured distribution sizes. Keep DOM access inside browser adapters and apps. Preserve zero runtime dependencies in core.

## Decisions

Export only visible data. The [amendments](../design/v0.4-amendments.md) document interaction controls, structured series data and explicit renderer registration. The [benchmark](../BENCHMARKS.md#dense-scatter-rendering) supports opt-in WebGL for dense scatter.

## Out of scope

PDF export, implicit renderer changes, and changes to existing default interactions.

## Verification

Run `pnpm verify`, `pnpm test:visual` and the browser suites. Inspect the playground with both live renderers. Report test counts, remaining gaps, gzip deltas and headroom under the [size policy](../decisions/bundle-size-regression-policy.md).
