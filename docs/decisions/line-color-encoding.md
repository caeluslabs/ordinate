# Line color encoding (`encode.color`)

**Status:** accepted

## Context

`CartesianEncoding` and `LineSeriesOption` already allowed `encode.color` in the v0.4 TypeScript contract (`packages/core/src/api/ordinate-api.d.ts`), and `bar`, `rangeBar`, `scatter`, and `pie` map `encode.color` per datum through the chart palette. `line` previously rejected `encode.color` with `OrdinateError('unsupported')` until multi-color stroke semantics were chosen.

Three options were considered:

1. **Grouped separate lines** (splitting one series into independent sub-lines per category).
2. **Colored markers only** (keeping a single-color stroke).
3. **Contiguous colored stroke/area runs along the single line** (edge `i - 1 -> i` adopts point `i`'s encoded color).

## Decision

Adopt **contiguous colored stroke and area runs** along the line:

- `encode.color` maps each datum's category/regime value through the chart-wide `colorMap` (`ctx.encodeColor(row, field, fallback)`), consistent with `bar`, `rangeBar`, `scatter`, and `pie`.
- Each edge `(i - 1) -> i` takes the encoded color of vertex `i`. Consecutive same-color edges emit one `line-${segIdx}-${runIdx}` path node (and one `area-${segIdx}-${runIdx}` path node when `area` is enabled, tinted with the run color unless `area.style.fill` is explicitly specified).
- Curve edge commands are computed over the full continuous segment before slicing into color runs (`curveEdgeCommands` in `compile/series/paths.ts`), preserving C1 tangent continuity across color transitions for `smooth: true` (monotone cubic) and `smooth: <0..1>` (bezier), and exact corner geometry for `step` curves.
- Point markers, synthetic hover/selected markers (`markerlessAnchors`), and tooltip swatches all use each datum's encoded color.
- `encode.color` takes precedence over constant `series.color` / `style.stroke` (while `strokeWidth`, `opacity`, and `lineDash` still apply).
- Decimation and the single-color `ctx.previous` geometry cache shortcut are bypassed when `encode.color` is active so color transitions are never dropped or left stale after theme/palette updates.

## Consequences

- Zero new Scene IR primitives required (no linear gradients needed); Canvas and SVG export match identically.
- Conditional thresholds (e.g., mapping `value > threshold ? 'alert' : 'normal'` into a record field) work declaratively across static, interactive, and streaming `line` charts.
- Multi-series charts sharing a palette automatically assign distinct, consistent colors across lines, bars, scatters, and pie slices.
