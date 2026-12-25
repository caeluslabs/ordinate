---
"@caelushq/ordinate": minor
---

Stabilize the public TypeScript contract and subpath entry parity ahead of v1.0.0-rc.1:

- Align `SeriesBase` and `SeriesFields` `states` types across 24 series options (plus `candlestick`, `waterfall`, `gauge`, `bullet`, `calendar`, `gantt`, `radialBar`, `waffle`, `scatter`, `boxplot`, `errorBar`, `violin`, `density`, `dumbbell`, `parallel`, `hexbin`, `network`, `chord`, `timeline`, `ohlc`, `streamgraph`, `marimekko`, `contour`, and `venn`) with exact runtime `checkStateStyle` validation (`BarStyle` or `GraphicStyle`).
- Add `onDrilldown` prop, `drillTo`/`drillUp` ref methods, and `DrilldownEvent`/`HierarchyNode` type exports to `@caelushq/ordinate/react`.
- Add `MapData` to `@caelushq/ordinate/server` shorthand `InferData` inference.
- Re-export `type Registration` from `@caelushq/ordinate/webgl` for parity with other registration entries.
