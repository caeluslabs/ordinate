---
'@caelushq/ordinate': patch
---

Optimize bundle size and tree shaking across all entries: decouple `defineOptions` into a leaf module, eliminate all top-level side effects and impure schema spreads so utility imports (`defineOptions`, `token`, `linkCharts`, `OrdinateError`) tree-shake away `Chart`, split the 6 hierarchy/flow series (`treemap`, `sunburst`, `sankey`, `tree`, `icicle`, `pack`) for independent tree shaking (~4.5–5.2 KB gzip smaller each), move hardcoded series-type lists in `core` to `SeriesTraits`, and add tree-shaking regression assertions to `check-dist`.
