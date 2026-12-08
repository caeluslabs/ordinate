# npm package scope `@caelushq/ordinate`

**Status:** accepted. Partially supersedes [`package-name-and-size-budget.md`](./package-name-and-size-budget.md) (npm organization scope only; bundle-size budget and taxonomy-table policies remain in effect).

## Context

1. **npm organization availability:** [`package-name-and-size-budget.md`](./package-name-and-size-budget.md) chose `@caeluslabs/ordinate` to match the GitHub organization (`github.com/caeluslabs/ordinate`), noting that `@caeluslabs` ownership on npm had to be claimed before `0.1.0`. When preparing the `0.1.0` release, both `caeluslabs` and `caelus-labs` were found to be already registered on `registry.npmjs.org` (`GET /-/org/<name>/package` → `200`) by external owners.
2. **Claimed maintainer scope:** The maintainer owns the **`caelushq`** npm organization (`registry.npmjs.org/-/org/caelushq/package`), and `@caelushq/ordinate` is unpublished (`404`).
3. **Repository URL continuity:** The source repository, issue tracker, and GitHub Actions remain hosted at `https://github.com/caeluslabs/ordinate`.

## Decision

1. **Publish under `@caelushq/ordinate`** on npm (including `@caelushq/ordinate/internal` and future Amendment A10 subpath exports).
2. **Keep GitHub repository metadata under `caeluslabs/ordinate`** (`repository`, `homepage`, and `bugs` fields in `packages/core/package.json`).
3. **Retain all other policies** from [`package-name-and-size-budget.md`](./package-name-and-size-budget.md) unchanged (unminified ESM measurement, PR-justified `size-budget.json` updates, and the additive taxonomy-table exception).

## Consequences

- Unblocks the `0.1.0` npm release under an organization scope already owned by the maintainer (`@caelushq`).
- Requires `NPM_TOKEN` in GitHub Actions to grant read/write access (with 2FA bypass for CI) to the `@caelushq` npm scope.
- Package scope (`@caelushq/ordinate`) and GitHub org (`github.com/caeluslabs/ordinate`) differ slightly; both `README.md` and `packages/core/package.json` link explicitly between them.

## Supersedes

Partially supersedes [`package-name-and-size-budget.md`](./package-name-and-size-budget.md) (replaces the `@caeluslabs/ordinate` npm package scope with `@caelushq/ordinate`).
