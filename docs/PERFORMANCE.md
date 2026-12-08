# Core performance baselines

Issue [#31](https://github.com/caeluslabs/ordinate/issues/31) establishes the pre-optimization
reference; #32 and later work should compare against it without relaxing the existing bundle budget.

## Reproduce

From the repository root with a supported Node version and the pinned pnpm version:

```bash
pnpm install --frozen-lockfile
pnpm --filter @caelushq/ordinate build
pnpm --filter @caelushq/ordinate test
node scripts/benchmark-core.mjs
pnpm size
```

Add `--stress` to the benchmark command to include an optional 1,000,000-point case. It can
require substantial memory and CPU time. Run on an otherwise idle machine; repeat runs on the
same hardware and Node version when comparing changes.

The script prints newline-delimited JSON: environment, renderer, units, fresh raw/unminified gzip
sizes (level 9, same files and budgets as `scripts/check-size.mjs`), then one result per dataset.
No timing threshold is enforced in ordinary CI.

## Workload and interpretation

- One continuous line of 1k, 10k or 100k numeric-x points with a deterministic sine-wave value,
  1000 × 600 CSS-pixel viewport, approximate text measurer, en-US locale, light theme, animation off,
  explicit hover style and accessibility data table enabled.
- Each operation has one untimed warm-up and 20, 10 or 3 measured samples respectively; p50/p95
  use nearest rank. At 100k, p95 is the maximum of three samples, a stress observation rather than
  a reliable population percentile.
- Data preparation, layout, compilation with precomputed layout, tooltip indexing, ARIA model
  construction, hit testing, axis tooltip lookup, Canvas command replay and SVG serialization
  are timed separately.
- The hover workload alternates distinct first/last projected anchors, including pointer handling,
  hit testing, tooltip resolution and the scheduled commit through `Chart.flush()`. A headless
  adapter records render calls; host ARIA synchronization is counted but not rendered to DOM.
  The script verifies every move actually committed. The hit/lookup timings are workload-specific,
  not worst-case bounds.
- Canvas replay uses a no-op context and injected path factory; neither rasterization nor browser
  layout/paint is measured. Heap usage is a process-wide end-of-case observation, not a peak,
  retained-heap measurement or per-chart allocation delta. GC and JIT noise are included.

## Initial source-level baseline

Source commit: `01b6ef36dfca7e8bd6faea92a8a6179777736f65` (before any optimizations).
Measured on 2026-12-08 with Node v22.16.0, Linux x64 6.18.64, AMD EPYC 9V74 80-Core Processor,
using TypeScript 5.8.3-emitted ESM of the unchanged source. This Node version is below the
repository's supported floor; treat this as a provisional source-level reference, not a
supported-toolchain or built-package measurement. The reproducible built-package command above
uses the pinned toolchain.

Each cell is **p50 / p95 in milliseconds**.

| Stage          |               1k |               10k |                100k |
| -------------- | ---------------: | ----------------: | ------------------: |
| Prepare data   |    0.790 / 2.048 |     2.221 / 3.923 |     26.681 / 28.509 |
| Layout         |    0.253 / 0.415 |     0.233 / 0.373 |       0.236 / 0.299 |
| Compile scene  |    1.163 / 2.124 |     5.237 / 6.888 |    88.577 / 103.662 |
| Tooltip index  |  49.248 / 63.229 | 420.993 / 461.399 | 4189.015 / 4442.175 |
| ARIA model     |  44.177 / 51.411 | 407.229 / 490.602 | 4242.180 / 4283.248 |
| Hit test       |    0.006 / 0.276 |     0.001 / 0.416 |       3.513 / 8.756 |
| Tooltip lookup |    0.031 / 0.064 |     0.011 / 0.039 |       0.267 / 0.378 |
| Canvas replay  |    0.982 / 1.267 |    9.813 / 13.388 |   100.991 / 103.756 |
| SVG export     |    1.654 / 2.160 |   12.008 / 13.386 |   177.620 / 440.318 |
| Hover commit   | 89.829 / 104.064 | 859.166 / 886.696 | 8794.322 / 8823.885 |

Hover render calls and ARIA host syncs both matched the total number of moves (21, 11 and 4,
including warm-up). End-of-case heap observations were 11.3, 132.4 and 488.0 MiB.

The principal cost in this workload is rebuilding tooltip and accessibility models, not geometry
alone. These figures are not a claim about live browser frame rates.

Fresh built bundle sizes were not measured in the offline source-level environment; existing
documented sizes in [STATUS.md](STATUS.md) are historical. The benchmark and CI size check both
measure the actual built artifacts using the existing policy, without adjusting budgets.

## Regression fixtures

`packages/core/src/compile/golden-scene.test.ts` freezes 42 named chart configurations against
the reference commit, with separate SHA-256 fingerprints for exact UTF-8 SVG bytes and serialized
semantic outputs (ordered mark IDs/references, origins, ARIA model and tooltip entries). The
semantic fingerprint rounds ARIA coordinates to hundredths to avoid platform floating-point
noise; SVG fingerprints are byte-for-byte. Locale, viewport, approximate measurement and time-axis
timezone are fixed. The suite includes normal/percent stacks, curves, gaps, areas, pie/donut,
dual axes, hidden data, keyed records, annotations, dark theme and interaction states.

A digest is compact and detects changes to the output but does not itself show a visual diff.
Inspect the failing fixture's emitted SVG and semantic object against the reference commit if
a fingerprint changes. Do not update fingerprints as part of a behavior-preserving refactor.
Intentional changes require reviewing the exact output and documenting the reason.

`packages/core/src/chart/interaction-cost.test.ts` spies on compilation, data preparation, layout,
tooltip indexing and ARIA construction in a real headless Chart commit, and counts host syncs
and render calls. It records the current changed-hover/repeated-hover/leave behavior without
wall-clock assertions. Issue #32 should change the structural counts to zero while preserving
interaction and rendering behavior.
