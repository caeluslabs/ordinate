# Composition taxonomy

**Status:** accepted

`Chart = Marks + Coordinates + Encodings + Transforms/Adjustments + Layout + Styles + Components`

## Rules

1. **Chart types are compositions, never classes.** Each public series type has a recipe in `model/from-series.ts` that returns a `Composition`.
2. **Marks:** rect, line, area, arc, point, text. Each mark is a discriminated-union member that only accepts its own encoding channels.
3. **Coordinates:** cartesian and polar today. Others (radar, geo, calendar, parallel, ternary) extend the union when they ship, each with a recipe. `transpose` means the category axis is vertical; encoding channels stay physical.
4. **Data transforms** (row to row, before scales) and **adjustments** (stack, dodge; after scales) are different stages with different fields on `Composition`. `stackMode: 'percent'` is a mode of `stack`.
5. **Interpolation is geometry**, so it is a mark-level `curve`, not a transform.
6. **`type` versus `preset`:** see A5 in `design/v0.4-amendments.md`.

## Current mapping

| Public options                           | Marks             | Coordinate               | Adjustments                                      |
| ---------------------------------------- | ----------------- | ------------------------ | ------------------------------------------------ |
| `bar`                                    | rect              | cartesian                | `dodge` when other unstacked bars share the axis |
| `treemap`                                | rect              | cartesian                | recursive partition by subtree weight            |
| `sunburst`                               | arc               | polar                    | weighted angles, one ring per level              |
| `sankey`                                 | area, rect        | cartesian                | topological layers and proportional flows        |
| `bar`, `orientation: 'horizontal'`       | rect              | cartesian, transpose     | as above                                         |
| `bar`, `stack`                           | rect              | cartesian                | `stack` by category                              |
| `bar`, `stack`, `stackMode: 'percent'`   | rect              | cartesian                | `stack` (percent) by category                    |
| `line`                                   | line              | cartesian                | none                                             |
| `line`, `smooth` or `step`               | line with `curve` | cartesian                | none                                             |
| `line`, `area`                           | area, line        | cartesian                | none                                             |
| `line`, `area`, `stack`                  | area, line        | cartesian                | `stack` by x                                     |
| `line` with `encode.color`               | line with color   | cartesian                | none (contiguous colored runs, no decimation)    |
| `pie`                                    | arc               | polar                    | `stack` (percent), angular                       |
| `pie`, `innerRadius` (donut)             | arc               | polar with inner radius  | same                                             |
| `heatmap`                                | rect with color   | cartesian                | none                                             |
| `radar`                                  | area, line, point | radar                    | none                                             |
| `scatter`                                | point             | cartesian                | none                                             |
| `scatter` with size encoding (bubble)    | point with size   | cartesian                | none                                             |
| `histogram`                              | rect (`x`, `x2`)  | cartesian                | `bin` transform (none post-scale)                |
| `rangeBar`                               | rect (`y`, `y2`)  | cartesian                | `dodge` when other `rangeBar` series share axes  |
| `rangeBar`, `orientation: 'horizontal'`  | rect (`x`, `x2`)  | cartesian, transpose     | as above                                         |
| `rangeArea`                              | area (`y`, `y2`)  | cartesian                | none                                             |
| `rangeArea`, `smooth` or `step`          | area with `curve` | cartesian                | none                                             |
| `candlestick`                            | line (wick), rect | cartesian                | `dodge` when other `candlestick` share axes      |
| `waterfall`                              | rect (`y`, `y2`)  | cartesian                | `cumulative` transform, `dodge` when shared axes |
| `waterfall`, `orientation: 'horizontal'` | rect (`x`, `x2`)  | cartesian, transpose     | as above                                         |
| `boxplot`                                | line, rect, point | cartesian                | `dodge` when other `boxplot` share axes          |
| `boxplot`, `orientation: 'horizontal'`   | line, rect, point | cartesian, transpose     | as above                                         |
| `gauge`                                  | arc               | polar (start/end angles) | none                                             |
| `funnel`                                 | area              | cartesian                | centered proportional stage trapezoids           |
| `polarBar`                               | arc               | polar                    | equal angular slots, radial value mapping        |
| `map`                                    | area              | geo                      | geographic projection and bounding-box fit       |
| `bullet`                                 | rect, line        | cartesian (transpose)    | qualitative range bands and target marker        |
| `calendar`                               | rect              | calendar                 | UTC week-by-weekday matrix, color scale          |
| `gantt`                                  | rect, point, line | cartesian, transpose     | timeline intervals, progress, dependency elbows  |
| `errorBar`                               | line, point       | cartesian                | uncertainty caps; `dodge` when shared axes       |
| `tree`                                   | line, point       | cartesian                | tidy leaf-slot hierarchy with Bézier edges       |
| `violin`                                 | area, line, point | cartesian                | KDE mirrored density; `dodge` when shared axes   |
| `violin`, `orientation: 'horizontal'`    | area, line, point | cartesian, transpose     | as above                                         |
| `density`                                | area, line        | cartesian                | Gaussian KDE curve across value domain           |
| `dumbbell`                               | line, point       | cartesian, transpose     | connected start/end dots; `dodge` when shared    |
| `dumbbell`, `orientation: 'vertical'`    | line, point       | cartesian                | as above                                         |
| `parallel`                               | line              | parallel                 | normalized multi-axis polylines                  |
| `hexbin`                                 | area              | cartesian                | pointy-top hex-grid density binning              |
| `pack`                                   | point             | cartesian                | bottom-up tangent circle packing                 |
| `icicle`                                 | rect              | cartesian, transpose     | contiguous level partition by subtree weight     |
| `icicle`, `layout: 'vertical'`           | rect              | cartesian                | as above                                         |
| `network`                                | line, point       | cartesian                | force-directed or circular node-link layout      |
| `chord`                                  | arc, area         | polar                    | proportional outer arcs and flow ribbons         |
| `timeline`                               | line, point, text | cartesian                | chronological spine with alternating milestones  |
| `radialBar`                              | arc               | polar                    | concentric rounded value tracks from outer in    |
| `waffle`                                 | rect              | cartesian                | Hamilton-rounded proportional unit tile grid     |
| `ohlc`                                   | line              | cartesian                | high-low spine with open/close ticks; `dodge`    |
| `streamgraph`                            | area              | cartesian                | wiggle/silhouette/expand stacked smooth ribbons  |
| `marimekko`                              | rect              | cartesian                | variable-width proportional stacked columns      |
| `contour`                                | area, line        | cartesian                | 2D Gaussian KDE Marching Squares bands/isolines  |
| `venn`                                   | point, text       | cartesian                | proportional 1–3 set overlapping circles         |

Tested in `model/model.test.ts`. A new family is not done until its row exists here and in that test.
