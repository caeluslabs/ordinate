# Package name and bundle-size budget policy

**Status:** accepted. Partially supersedes [`packaging-and-dependencies.md`](./packaging-and-dependencies.md) (package name and bundle-size budget update procedure).

## Context

1. **npm package name collision:** Unscoped `ordinate` is already published on npm (`1.0.0`, external maintainer; verified via `npm view ordinate`). `@caeluslabs/ordinate` returns `404` on npm and matches the repository organization (`github.com/caeluslabs/ordinate`).
2. **Bundle-size policy contradiction:** `AGENTS.md` hard rule 7 forbade raising `packages/core/size-budget.json` without a superseding ADR, whereas `packaging-and-dependencies.md` and `scripts/check-size.mjs` stated budgets may be raised in any PR that explains why. In practice, `dist/internal.js` was raised six times directly in feature PRs (`8,192 B` to `49,152 B` gzip).
3. **Unminified ESM measurement:** `tsup` emits unminified ESM for downstream bundler debuggability (`dist/internal.js`: `184,788 B` raw / `44,484 B` gzip unminified vs. `96,681 B` raw / `32,252 B` gzip minified). Before `0.1.0`, `dist/index.js` is type-only (`200 B` budget) and will grow to ~`44 KB` gzip unminified (~`32 KB` minified) when runtime exports are promoted.
4. **ADR immutability vs. taxonomy rows:** `AGENTS.md` hard rule 7 prohibited editing accepted ADRs, while hard rule 8 required appending rows to `composition-taxonomy.md` (an accepted ADR) for every new chart type.

## Decision

1. **Publish under `@caeluslabs/ordinate`** (with subpath exports such as `@caeluslabs/ordinate/internal`, and future entries per Amendment A10). Claim/verify the `@caeluslabs` npm organization before publishing `0.1.0`.
2. **Keep `dist/*.js` unminified** and keep `scripts/check-size.mjs` zero-dependency (`node:fs` + `node:zlib`, gzip level 9 of built ESM entries), reporting raw size, gzip size, budget, and headroom.
3. **Budget updates require explicit PR justification, not a new ADR.** Never raise `packages/core/size-budget.json` silently to mask regressions; any increase must happen in the PR introducing the new capability, stating the measured delta and rationale.
4. **Pre-`0.1.0` single-entry scope:** Keep `dist/index.js` budgeted at `200 B` while type-only. When promoting runtime exports for `0.1.0`, set an explicit `dist/index.js` budget in the same PR. Defer Amendment A10 subpath splitting (`/core`, `/series`, `/components`, `/renderers`) until post-`0.1.0` chart families justify it.
5. **Accepted ADRs remain immutable**, with one explicit exception: additive rows in the mapping table of [`composition-taxonomy.md`](./composition-taxonomy.md) when a new chart type lands under hard rule 8.

## Consequences

- Unblocks npm publishing for `0.1.0` under an unambiguous organization scope (requires `@caeluslabs` org ownership on npmjs.com before release).
- Eliminates the contradiction between `AGENTS.md`, `packaging-and-dependencies.md`, and `scripts/check-size.mjs`.
- Preserves CI regression protection without creating ADR churn on legitimate feature additions.
- Revisit subpath entry splitting or minified-size checks if `dist/index.js` exceeds ~`60 KB` gzip unminified or when additional chart families land post-`0.1.0`.

## Supersedes

Partially supersedes [`packaging-and-dependencies.md`](./packaging-and-dependencies.md) (specifically the unscoped `ordinate` package name and clarifying the `size-budget.json` update policy).
