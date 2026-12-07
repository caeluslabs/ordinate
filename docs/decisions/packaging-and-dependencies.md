# Packaging and dependencies

**Status:** accepted

## Packaging

- One published package, `ordinate`, with subpath exports. See A10 in `design/v0.4-amendments.md` for the entry table.
- Only entries that have real content are exported. `ordinate/internal` is explicitly unstable.
- ESM and CJS builds with types for each entry (`tsup`). `sideEffects: false`; registration is explicit.
- Bundle budgets are enforced in CI by `scripts/check-size.mjs` against `packages/core/size-budget.json` (gzip of each built ESM entry). Raise a budget only in a PR that explains why.
- Releases use changesets. Publishing needs an `NPM_TOKEN` repository secret.

## Dependencies

- Core: **zero runtime dependencies.**
- Hard algorithms for later families may use D3 modules (ISC licensed) behind internal interfaces and their own entries. They never enter the core bundle.
- Development tools only otherwise: TypeScript, tsup, Vitest, ESLint, Prettier, changesets, Vite (playground).

## Licensing

MIT for Ordinate. Do not copy code from Chart.js or ECharts. Learn from their architecture and write our own. Keep third-party license notices for anything bundled.
