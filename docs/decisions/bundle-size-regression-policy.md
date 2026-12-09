# Bundle-size regression policy

**Status:** proposed in #73; accepted on merge. Partially supersedes the bundle-budget update procedure in [package-name-and-size-budget.md](./package-name-and-size-budget.md). All package scope, export, dependency and ADR immutability decisions remain unchanged.

## Context

The correctness fix in #69 exhausted the unminified ESM `/all` budget and left 5 B at the root. Repeated source refactors for a few compressed bytes introduce disproportionate regression risk. #71 addresses measurement and policy; deeper component extraction remains #60.

The reference build is the unchanged runtime at `8a3e91c`, measured by [CI #94](https://github.com/caeluslabs/ordinate/actions/runs/48251336993) using Node v22.23.5, pnpm 12.26.0, tsup 9.0.0 and esbuild 0.28.2. Both checks use gzip level 9.

## Decision

1. Retain the existing unminified transitive ESM size check and all distribution contract checks. Measure each entry and its reachable local static JS imports once per entry, excluding declarations, maps and CJS. Report raw bytes, gzip bytes and reachable filenames. These are artifact metrics, not the download size of separately served chunks.
2. Measure representative browser ESM consumer bundles with the existing esbuild dependency resolved through tsup: root, core + bar + Canvas, core + line + Canvas, and bar + Canvas with tooltip, accessibility, or the axis/legend/title/annotations registrations. Use minification, tree shaking, browser platform and fixed fixture source; retain the existing unminified symbol-exclusion assertions. Report gzip, raw bytes and metafile retained-input byte contributions. These are controlled library fixtures, not measurements of an application.
3. Enforce two independent limits for every entry and fixture: the absolute ceiling and cumulative growth since a reviewed reference baseline. The effective limit is the smaller of the ceiling and baseline plus growth allowance. Initial allowances are 2,048 B for built entries and 1,024 B for minified consumers. These are cumulative since this baseline, **not** a fresh allowance per PR. Absolute ceilings and measured baselines live in `packages/core/size-budget.json` and `packages/core/size-policy.json`; missing or extra fixture keys fail the checks.
4. Raise only the exhausted or nearly exhausted absolute entry ceilings: root/all to 64 KiB, core to 54 KiB, internal to 65 KiB and renderers to 9 KiB. Retain series (24 KiB) and components (13 KiB). Set consumer ceilings by rounding baseline + 2 KiB up to the next KiB. This leaves room for stabilization while the tighter cumulative guard still fails unexplained growth. See [STATUS](../STATUS.md) for measured values and effective headroom.
5. Never automatically refresh baselines in CI. A baseline reset, fixture change, allowance change or ceiling increase requires a reviewed PR with before/after measurements, rationale, and updated status documentation. Reset downward when a sustained reduction warrants it. For intentional growth, justify the capability/fix, inspect retained inputs and consumer impact, and choose the smallest defensible change. A toolchain update must be identified separately from source growth and remeasured with the locked toolchain. Do not weaken checks simply to make CI pass.
6. No change to shipped runtime, API, public subpaths, package build settings or dependencies. Do not require a changeset for this tooling/documentation-only policy. Defer component extraction to #60.

## Evidence and tradeoffs

The bar consumer is 37,246 B gzip versus 43,635 B for root (14.64% smaller). Line + Canvas is 38,141 B. Registering tooltip adds 1,805 B, accessibility adds 1,450 B, and the four ID-only component registrations together add 64 B relative to the bar fixture. The large shared retained chunk contributes about 60 KB of minified raw code in all six fixtures; registration removal alone will not eliminate compilation logic that remains in core. This is evidence for #60, not a reason to extract components in this PR.

Gzip is sensitive to minifier output, chunk ordering and toolchain changes. Fixed fixtures and pinned versions improve repeatability, but a few bytes of fluctuation do not necessarily indicate a runtime regression. The cumulative guard avoids an unbounded series of small increases, at the cost of occasional explicit baseline review. The policy tests cover exact limits, independent failures, invalid values and missing fixture keys.

## Supersedes

Only the budget-update procedure and pre-modular sizing guidance of [package-name-and-size-budget.md](./package-name-and-size-budget.md). The original ADR is not edited.
