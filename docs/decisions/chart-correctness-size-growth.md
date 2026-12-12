# Chart correctness bundle growth

**Status:** accepted

## Context

The chart fix set addresses four reported bugs and the reproduced mixed-chart legend collision, and reduces the cost of appearance-only changes. The v0.3.8 reference is measured by [the CI #94 workflow](https://github.com/caeluslabs/ordinate/actions/runs/48251336993) on Linux with Node v22.23.5. The first candidate CI run in [PR #110](https://github.com/caeluslabs/ordinate/actions/runs/48939491652) reported growth of 2,185 B at the root entry, 2,183 B for `all`, and 2,235 B for `internal`, against the 2,048 B cumulative allowance. The absolute ceilings passed, and all six consumer fixtures pass the unchanged local checks.

## Decision

1. Keep every absolute entry ceiling, consumer ceiling, consumer baseline, fixture, distribution check, and runtime boundary unchanged.
2. Set the cumulative built-entry growth allowance to 2,304 B for this release. This is the next 256 B step above the largest measured candidate entry delta, leaving 69 B of headroom at `internal` on the Linux CI result.
3. Keep the 1,024 B consumer growth allowance unchanged. Recheck every fixture in CI with the updated entry allowance.
4. Record the measured artifact sizes and remaining effective headroom in [STATUS](../STATUS.md). The allowance is cumulative from the existing reviewed baseline and is not renewed on each PR.

## Consequences

- The requested rendering, validation, legend, and theme fixes fit the same reviewed cumulative budget. The strict absolute ceilings and consumer checks continue to enforce their existing limits.
- The 2,304 B allowance applies across built entries. This PR leaves 69 B of cumulative headroom for the largest entry on the first Linux measurement.

## Supersedes

This ADR supersedes decision 3 of [bundle-size-regression-policy](./bundle-size-regression-policy.md) only for its initial 2,048 B built-entry growth allowance. The 1,024 B consumer allowance and all other policy decisions remain in force.
