# Architecture

`✓` exists and is tested. `→` is next.

```
Public API (shorthand | canonical)                  src/api                    ✓ contract v0.4
  Validation & normalization                        diagnostics ✓  normalize ✓
    Canonical model + design tokens                 canonical ✓ · theme ✓
      Scheduler (dirty flags, batching)             scheduler ✓
        Data engine (parse, transforms, identity)   data ✓
          Encoding & scales                         scales ✓ linear, band, time, ticks · log →
            Layout engine  ← TextMeasurer           text ✓ · layout ✓
              Series geometry                       model ✓ compose, curve · compile ✓ (line, area, bar, pie)
                Scene IR                            scene ✓ types, toSvg, hitTest
                  Reconciler / animator             animate ✓ (easing, stagger, reduced motion)
                    Graphics adapter                adapter ✓ contract, Canvas
                      Canvas (own) ✓ | SVG live → | ZRender, WebGL (optional, later)

Cross-cutting: registry ✓ · diagnostics ✓ · text measurement ✓ · theme resolution ✓ · Chart controller ✓
```

The pipeline is dependency-driven, not a full pass on every update. Data changes invalidate dependent stages; theme changes invalidate styles; font changes invalidate text measurement and layout; resize invalidates layout and geometry; hover avoids recomputing data.

Everything above the adapter works on plain values and is tested without a browser.

## Where to read next

- `design/api-spec.md`: the compile-checked contract.
- `design/v0.4-amendments.md`: every resolved conflict in the long reference.
- `decisions/renderer.md`: Canvas-first, Scene IR, animation above the adapter.
- `decisions/composition-taxonomy.md`: marks, coordinates, transforms versus adjustments, and the public-to-composition mapping.
- `decisions/packaging-and-dependencies.md`, `decisions/package-name-and-size-budget.md` & `decisions/package-scope-caelushq.md`: entry points, `@caelushq/ordinate` scope, zero runtime dependencies, size budgets.

## Known gaps

See [`../STATUS.md`](../STATUS.md) for the live status and full list of unimplemented features and deferred options. Current architecture-level gaps:

- `axes.*.type: 'log'` is not implemented yet and is rejected with `OrdinateError('unsupported')`.
- `renderer: 'svg'` (live) is not implemented yet and is rejected with `OrdinateError('unsupported')`, not faked.
- A10 `Chart.use` and `/core`, `/series`, `/components`, `/renderers`, `/all` are implemented; `/server` and `/react` remain planned. Axis, legend, title and annotations remain core behavior; tooltip and ARIA browser overlays belong to their optional registrations (#60). See [component boundaries](../decisions/component-boundaries.md).
