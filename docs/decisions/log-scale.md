# Logarithmic scales

**Status:** accepted. Partially supersedes the linear-only axis statement in [`scatter.md`](./scatter.md).

## Context

The v0.4 public contract (`ordinate-api.d.ts`) already exposes `AxisType = 'category' | 'linear' | 'time' | 'log'`, while `axes.*.type: 'log'` was previously rejected with `OrdinateError('unsupported')`. Logarithmic axes require strictly positive finite domains, magnitude-aware tick selection and formatting, log-space zoom/pan arithmetic, and clear boundaries for zero-baseline chart features.

## Decision

1. **Base-10 public contract:** `axes.*.type: 'log'` constructs a base-10 logarithmic scale (`createLogScale`). Internal primitives (`createLogScale`, `niceLogDomain`, `logTicks`) also accept an optional `base` parameter for testing without extending the public API.
2. **Strict positive domain & validation:** Data values, explicit `min`/`max` bounds, and `annotations` values bound to a `'log'` axis must be finite and strictly positive (`> 0`). Non-positive or non-finite values fail with `OrdinateError('invalid-option')` rather than clamping or falling back to linear. Empty or all-null datasets default to `[1, 1]` (or `[max / 10, max]` when `max < 1`) so domains never collapse to `0`.
3. **Nice domain & four-regime ticks:** `niceLogDomain` widens `[min, max]` to whole integer powers of `base` (using exact `Number('1e' + e)` arithmetic for base 10 to avoid `Math.log`/`Math.pow` floating-point drift). `logTicks` adapts across four regimes: strided integer powers for wide multi-decade spans, every power for moderate spans, `1-2-5` sub-decade ticks (`base === 10`) for narrow ranges, and linear `niceTicks` fallback for sub-decade zoomed views.
4. **Magnitude-aware formatting:** Multi-decade log axes (>= 10× span) skip axis-wide fixed-precision / uniform scientific overrides in `resolveAxisFormat` so `formatValue` renders each tick naturally at its own magnitude (e.g. `1E-6`, `0.001`, `1`, `1,000`, `1E9`), while narrow zoomed ranges (< 10× span) retain precision/scientific disambiguation.
5. **Series & zoom compatibility:**
   - Unstacked `line` (including `area: true` anchored to the bottom of the plot, curves, null gaps, and pixel-space decimation), `scatter` (semi-log and log-log, including bubble `encode.size` where `size: 0` remains omitted), and dual-axis mixed charts (e.g. linear `bar` + log `line`) are supported.
   - `bar` value axes and stacked series (`stack` in `normal` or `percent` mode) on `'log'` value axes remain rejected with `OrdinateError('unsupported')` because additive stacking and bar lengths depend on a zero baseline.
   - `zoom` operates in $\log_{10}$ space for bound `'log'` axes, clamping strictly within the initial domain.

## Consequences

- Logarithmic line, area, scatter, bubble, and dual-axis charts work end-to-end across rendering, SVG export, tooltips, ARIA, legend rescaling, and zoom/pan.
- `bar` value axes and stacked series remain unsupported on log scales unless an explicit baseline policy is introduced in a future ADR.

## Supersedes

Partially supersedes [`scatter.md`](./scatter.md) decision 1 (which restricted scatter axes to linear scales); scatter now accepts both `linear` and `log` axes. The original `scatter.md` file is preserved unmodified.
