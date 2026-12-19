# Architecture Decision Records

**Rule:** Accepted ADRs are never edited to fit a later change; add a new ADR that supersedes them (see [AGENTS.md](../../AGENTS.md) rule 7). Copy [`_template.md`](./_template.md) for new proposals.

## Index

| ADR                                                                      | Status                          | Summary                                                                                                                                                          |
| ------------------------------------------------------------------------ | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`scatter.md`](./scatter.md)                                             | accepted                        | Numeric coordinate pairs, record encodings, marker outlines and automatic tooltip behavior.                                                                      |
| [`histogram.md`](./histogram.md)                                         | accepted                        | Univariate frequency binning, `parseSource` tree-shaking boundary, linear axis requirements, and interval tooltips/ARIA.                                         |
| [`log-scale.md`](./log-scale.md)                                         | accepted                        | Base-10 logarithmic axes, positive domain/annotation guards, four-regime ticks, log-space zoom, and bar/stack exclusions.                                        |
| [`line-color-encoding.md`](./line-color-encoding.md)                     | accepted                        | Contiguous colored stroke/area runs preserving curve tangents, per-datum markers/tooltips, and palette precedence for `line` `encode.color`.                     |
| [`renderer.md`](./renderer.md)                                           | accepted                        | Scene IR plain-data contract, own Canvas adapter first, SVG via `toSvg` replay, animation above the adapter.                                                     |
| [`composition-taxonomy.md`](./composition-taxonomy.md)                   | accepted                        | Chart types as compositions (marks + coordinates + encodings + transforms/adjustments) and the public-to-composition table.                                      |
| [`packaging-and-dependencies.md`](./packaging-and-dependencies.md)       | accepted (partially superseded) | Single published package with subpath exports, zero core runtime dependencies, changesets, CI gzip size budgets, MIT licensing.                                  |
| [`package-name-and-size-budget.md`](./package-name-and-size-budget.md)   | accepted (partially superseded) | Scopes npm package (superseded by `@caelushq/ordinate`), clarifies PR-justified `size-budget.json` updates, and documents taxonomy-table additive-row exception. |
| [`package-scope-caelushq.md`](./package-scope-caelushq.md)               | accepted                        | Moves published npm package scope to `@caelushq/ordinate` (owned on npmjs.com) while keeping GitHub hosting at `github.com/caeluslabs/ordinate`.                 |
| [`bundle-size-regression-policy.md`](./bundle-size-regression-policy.md) | accepted                        | Absolute ceilings plus cumulative entry and minified consumer regression limits.                                                                                 |
| [`chart-correctness-size-growth.md`](./chart-correctness-size-growth.md) | accepted                        | Records a measured increase to the cumulative built-entry growth allowance for the chart correctness fixes.                                                      |
| [`chart-consumer-size-growth.md`](./chart-consumer-size-growth.md)       | accepted                        | Records a measured increase to the cumulative consumer growth allowance for the root chart bundle.                                                               |

_Note: ADRs in this directory use unnumbered kebab-case slugs (`renderer.md`, `package-name-and-size-budget.md`). Keep naming consistent when adding new ADRs._
