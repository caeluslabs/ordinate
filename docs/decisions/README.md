# Architecture Decision Records

**Rule:** Accepted ADRs are never edited to fit a later change; add a new ADR that supersedes them (see [AGENTS.md](../../AGENTS.md) rule 7). Copy [`_template.md`](./_template.md) for new proposals.

## Index

| ADR                                                                    | Status                          | Summary                                                                                                                                               |
| ---------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`renderer.md`](./renderer.md)                                         | accepted                        | Scene IR plain-data contract, own Canvas adapter first, SVG via `toSvg` replay, animation above the adapter.                                          |
| [`composition-taxonomy.md`](./composition-taxonomy.md)                 | accepted                        | Chart types as compositions (marks + coordinates + encodings + transforms/adjustments) and the public-to-composition table.                           |
| [`packaging-and-dependencies.md`](./packaging-and-dependencies.md)     | accepted (partially superseded) | Single published package with subpath exports, zero core runtime dependencies, changesets, CI gzip size budgets, MIT licensing.                       |
| [`package-name-and-size-budget.md`](./package-name-and-size-budget.md) | accepted                        | Scopes npm package to `@caeluslabs/ordinate`, clarifies PR-justified `size-budget.json` updates, and documents taxonomy-table additive-row exception. |

_Note: ADRs in this directory use unnumbered kebab-case slugs (`renderer.md`, `package-name-and-size-budget.md`). Keep naming consistent when adding new ADRs._
