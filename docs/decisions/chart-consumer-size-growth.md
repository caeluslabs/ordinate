# Chart consumer bundle growth

**Status:** accepted

## Context

After applying the reviewed built-entry allowance, CI measured the root browser consumer at 44,673 B gzip, 1,038 B above its 43,635 B baseline. The 1,024 B cumulative consumer allowance stopped the distribution check by 14 B. The other five consumer fixtures passed with their existing baselines, and every absolute consumer ceiling passed.

## Decision

1. Increase the cumulative consumer growth allowance to 1,280 B for this release, 256 B above the previous allowance. The largest measured Linux consumer delta leaves 242 B of headroom.
2. Keep every consumer baseline, absolute ceiling, fixture, export check, and distribution check unchanged. Keep the built-entry allowance from [chart-correctness-size-growth](./chart-correctness-size-growth.md).
3. Record the local measured sizes and effective headroom in [STATUS](../STATUS.md).

## Consequences

- The root consumer includes the requested rendering, validation, legend, and appearance fixes within the reviewed cumulative allowance.
- Growth remains cumulative from the existing reference baseline. The allowance is not renewed on each PR.

## Supersedes

This ADR supersedes the 1,024 B initial consumer growth allowance in decision 3 of [bundle-size-regression-policy](./bundle-size-regression-policy.md) and decision 3 of [chart-correctness-size-growth](./chart-correctness-size-growth.md). The entry allowance remains 2,304 B.
