# Chart types

Choose a chart by the question you want to answer. The root entry includes 40 series types. The [map](charts.md#map) series uses a separate geographic entry.

## Comparisons and trends

### Bar

Compare quantities across categories or groups.

Use `bar` with labels and numeric values, category/value pairs or records with `encode`. For horizontal records, bind the value to `x` and the category to `y`. The value axis must be linear.

Series appear side by side by default. Give them the same `stack` ID to add values. Set `stackMode: 'percent'` on every member for nonnegative shares. `style.borderRadius` rounds the outside of the stack.

### Line

Show a trend or fill the area under a curve.

Use `line` with values, pairs or records mapped to `x` and `y`. A `null` reading opens a gap. Connect observations in input order. Set `area: true` for an area chart or `area: { style: { opacity: 0.2 } }` for a lighter fill.

Choose `smooth: true` for a monotone curve, a number from 0 to 1 for Bézier smoothing, or `step` with `'before'`, `'middle'` or `'after'`. Omit `smooth` when using `step`. See [dense lines](streaming.md#dense-lines) for sampling.

### Dumbbell

Compare two measurements for each item.

Use `dumbbell` with `[name, start, end]` tuples, objects with those fields or records mapped using `x`, `start` and `end`. A pair can rise or fall. The default orientation is horizontal.

Set `style.startColor` and `style.endColor` consistently across rows. Use `dotRadius` and `lineWidth` inside `style` to separate the dots from their connector.

### Bullet

Check progress against targets and thresholds.

For `bullet` supply `{ name, value, ranges, target? }` for each measure. Give ranges as increasing band endpoints. For example, `ranges: [50, 80, 100]` and `target: 90` place the target inside the highest band.

Choose `orientation: 'vertical'` for columns. Horizontal rows with very different ranges can use individual scales. Compare their printed values before comparing bar lengths.

### Waterfall

Explain how gains and losses produce a total.

Use `waterfall` with signed values or objects such as `{ name: 'Refunds', value: -16 }`. Insert `{ name: 'Net', total: true }` to show the running total. For records, map `x`, `y` and optionally `total`.

Set `style.positiveColor`, `negativeColor` and `totalColor` to distinguish changes. Use `style.connector: false` to hide the connecting lines.

### Radar

Compare profiles across a common scoring scale.

For `radar` give at least three shared labels and one finite nonnegative score per spoke in every series. Use `radar.max` at chart level to fix a positive ceiling at or above all scores.

Use `area` on a series to fill its polygon. `radar.grid: false` hides rings and spokes. Keep this chart separate from Cartesian series.

### Parallel

Trace individual records through several measures.

For `parallel` supply at least two `dimensions` as keys or `{ key, name?, min?, max? }`. Each row has a `values` object with one numeric entry per key, plus optional `name` and `group`.

Dimensions have independent scales. Use `group` to color related records and `style.lineWidth` to help distinguish overlapping profiles.

## Relationships and distributions

### Scatter

Find relationships between two numeric variables.

Use `scatter` with finite `[x, y]` pairs or records mapped to `x` and `y`. Repeated X values are valid. Choose `style.shape` from `'circle'`, `'square'` and `'diamond'`. The default radius is 4 px.

For a bubble chart map a nonnegative field to `encode.size`. Area scales with the value. A zero draws no marker. The largest bubble uses `style.radius`, 20 px by default. Map `encode.color` to a category for another comparison.

### Histogram

Count observations in intervals.

Give `histogram` raw numbers or records with `encode.value`. Omit `bins` to choose bins automatically, pass an integer count or pass at least two strictly increasing thresholds.

Explicit edges preserve empty intervals and exclude values outside the range. Each bin has `x0`, `x1` and `count`. Individual record keys do not apply to the aggregated result.

### Boxplot

Compare medians, quartiles and outliers.

Give `boxplot` one nonempty array of observations per group or one summary with `min ≤ q1 ≤ median ≤ q3 ≤ max` and optional `outliers`. Records use `x` plus the five summary fields.

Raw samples use R-7 quartiles and the 1.5 IQR rule for whiskers. Set `orientation`, `style.medianColor` or `style.outlierRadius` to aid comparison.

### Violin

Compare the shapes of several distributions.

Use `violin` with one array of sample numbers per group and matching labels. The width represents estimated density. Set a positive `bandwidth` to control smoothing.

Use `orientation: 'horizontal'` to rotate the plot. Set `style.showBox: false` to hide the inner box or `style.medianColor` to emphasize the median.

### Density

Estimate a continuous distribution from samples.

Supply `density` with raw numbers or records mapped via `encode.value`. The curve uses a Gaussian kernel. A larger `bandwidth` smooths small peaks.

The area is filled by default. Use `area: false` or a low `area.style.opacity` when comparing several distributions on shared axes.

### Hexbin

Count observations in dense regions of a scatter plot.

Use `hexbin` with numeric pairs or records mapped to `x` and `y`. Set `radius` in pixels to change the size of each hexagon. The default is 14 px.

Give `style.colorRange` at least two colors from low to high. A tooltip or export row describes a bin. Keep the original samples separately if you need individual observations.

### Contour

Show density bands around clusters of points.

Use `contour` with numeric pairs or records mapped to `x` and `y`. Choose `levels` from 2 to 16, with 7 by default. Adjust `bandwidth` to merge or reveal peaks.

Set `style.colorRange` for band colors, `style.strokeWidth` for boundaries and `style.showPoints` to overlay samples. Exported rows describe levels.

### Heatmap

Locate high and low values in a matrix.

Each `heatmap` series is a row with a name and a value per shared column label. Use `null` for missing cells. Negative and zero values contribute to the shared range.

Use a chart `palette` of at least two colors ordered from low to high. The color scale is static. Place it above or below the matrix, or use `legend: false`.

## Shares and progress

### Pie

Compare slices of a single total.

Use `pie` with named nonnegative values, numbers with labels or records mapped to `name` and `value`. Set `innerRadius: '60%'` for a donut. Both radii accept pixels or percentages.

Use `style.borderRadius` for rounded corners and `dataLabels: { show: 'percent' }` for shares. Hiding a slice recalculates percentages. A zero total produces an empty chart.

### Funnel

Track volume through successive stages.

Supply `funnel` with named values in stage order, numbers with labels or `encode: { name, value }` field mappings. Width represents the value at each stage.

Use the same units at every step. Use item tooltips to inspect a stage. Cartesian axes and stacking do not apply.

### Waffle

Show proportions as countable tiles.

For `waffle` use named values, numbers with labels or records with `name` and `value` encodings. The default 10 by 10 grid has 100 tiles. Set `rows` and `columns` to change its resolution.

The largest remainders receive the extra tiles after rounding. Small shares may receive no tile. Use `style.gap` and `style.borderRadius` to separate units.

### Marimekko

Compare category sizes and the mix within each one.

Supply `marimekko` with columns shaped like `{ name, segments: [{ name, value }] }`. Column width represents the share of the grand total. Segment height represents the share within that column.

Keep segment names consistent across columns. Use `style.gap` to separate columns and `style.borderRadius` to round corners.

### Venn

Show overlaps between up to three sets.

Give `venn` one entry per set, such as `{ sets: ['A'], value: 40 }`. Add intersections such as `{ sets: ['A', 'B'], value: 12 }`. Each distinct combination can appear once. Use nonnegative values.

Include the intersection in both set totals. Use `style.fillOpacity` to make shared regions visible. Read the labels for exact counts.

### Gauge

Show one value against a fixed range.

Supply `gauge` with exactly one number in an array or one `{ name, value }` item. Set `min` below `max`. Use `style.pointer` and `style.valueText` to control the needle and readout.

Public `startAngle` and `endAngle` are in degrees clockwise from 12 o’clock. They default to −135 and 135. The span must be positive and at most 360 degrees.

### Polar bar

Compare magnitudes in equal angular slots.

Use `polarBar` with named values, numbers with labels or records mapped to `name` and `value`. Radius represents magnitude. Each category gets the same angular width.

Adjust `innerRadius` and `outerRadius` in pixels or percentages. `style.borderRadius` rounds the bars. Use a pie when the angle should represent a share.

### Radial bar

Compare progress on concentric rings.

Use `radialBar` with named values, numbers with labels or records mapped to `name` and `value`. Set `max` to the common target. The first item occupies the outer ring.

The default arc runs from 0 to 270 degrees. Set `startAngle`, `endAngle`, `innerRadius` and `outerRadius` to fit the plot. Use `style.trackColor` and `style.gap` to distinguish rings.

## Ranges and finance

### Range bar

Compare intervals across categories.

For `rangeBar` supply `[category, low, high]` or map `x`, `low` and `high` on records. Use `[category, null, null]` for a missing interval. Put the smaller value first.

Set `orientation: 'horizontal'` for long labels. Use `style.borderRadius` to round endpoints or map an optional `color` field for groups.

### Range area

Show how an interval changes over time.

Give `rangeArea` a sequence of `[x, low, high]` tuples or records mapped to those three fields. Use two null bounds together to break the band.

Choose `smooth` or `step` for the boundaries. Use `style.opacity` to keep a central line series visible through the band.

### Error bar

Display uncertainty around a measured value.

Use `errorBar` with `[x, value, low, high]` or `{ x, value, low, high }`. On records map `x`, `y`, `low` and `high`. Bounds are absolute endpoints. Supply the lower bound first.

Overlay a bar series using the same categories. Adjust `style.capWidth` and `style.whiskerWidth` to keep the interval legible.

### Candlestick

Read opening, closing and extreme prices per period.

Use `candlestick` with `[x, open, high, low, close]` or records mapped to these fields. The high and low must enclose both open and close.

Set `style.risingColor` and `style.fallingColor` to distinguish direction. `wickWidth` and `borderRadius` are also style properties.

### OHLC

Compare price ranges using a stem and two ticks.

Give `ohlc` the same `[x, open, high, low, close]` data or field mapping as a candlestick. The left tick marks open and the right tick marks close.

Adjust `style.lineWidth` and `style.tickWidth` for dense periods. `risingColor` and `fallingColor` set direction colors inside `style`.

## Time and schedules

### Calendar

Spot patterns by weekday and week of the year.

Give `calendar` one `[date, value]` or `{ date, value }` per UTC day. Use ISO `YYYY-MM-DD` strings or Date objects and `null` for missing readings. Duplicate days are invalid.

Set `year` to select a year. Set `style.cellGap` to separate days and use a sequential `palette` with at least two colors.

### Gantt

Show task duration, progress and dependencies.

Give `gantt` tasks with `id`, `name`, `start` and `end`. Use ISO dates, timestamps or Date objects. Equal start and end times draw a milestone. Supply `progress` as a fraction from 0 to 1.

Use `dependsOn` with predecessor IDs and `group` to organize related tasks. Customize `style.barHeight`, `progressColor` and `dependencyColor`.

### Timeline

Place milestones on a shared time axis.

Provide `timeline` events with `date` and `title`. Each may also have `id`, `description` and `group`. Use ISO dates, timestamps or Date objects.

Groups share colors. Keep titles short so more callouts fit. Adjust `style.dotRadius` and `style.lineColor` to distinguish the events from the time axis.

### Streamgraph

Compare changing contributions to a total.

Use `streamgraph` with a single data object containing `labels` and `series`. Each nested item has a `name` and an aligned `values` array. These are the layers of the streamgraph.

Use the default `offset: 'wiggle'` for a flowing baseline, `'silhouette'` to center the layers or `'expand'` to compare normalized shares. Set `style.curve` to `'smooth'` or `'linear'`.

## Hierarchies and flows

### Treemap

Compare the sizes of leaves in a hierarchy.

Use `treemap` with one named root. Branches contain nonempty `children` arrays. Leaves contain a finite nonnegative `value`. Branch totals come from their descendants.

Set `drilldown: true` to explore branches. A click on a leaf opens its enclosing child branch. See [drill-down](interactions.md#drill-down) for programmatic navigation.

### Sunburst

Follow a hierarchy from the center out.

Give `sunburst` a named root. Each node has either nonempty `children` or a nonnegative leaf `value`. Ring depth follows the tree. Arc length reflects each node’s weight within its ring.

Enable `drilldown` to open a branch by clicking its arc. Use the center control, a breadcrumb or `drillUp()` to return.

### Tree

Trace parent and child relationships.

Give `tree` a root with `name` and `children`. Each child is another branch or a named leaf with a nonnegative `value`. Connections show ancestry.

Set `layout` to `'horizontal'` or `'vertical'`. Choose treemap or sunburst if readers need to drill into a branch.

### Pack

Compare relative sizes inside nested circles.

Use `pack` with named branches containing nonempty `children` and named leaves containing a nonnegative `value`. Each branch circle encloses its descendants.

Read leaf size within each parent. Spaces between circles also occupy area, so compare branch totals with a treemap when precision matters.

### Icicle

Compare hierarchical spans at each depth.

Use `icicle` with a named tree. Branches have nonempty `children`. Leaves have a nonnegative `value`. Each level divides the parent span among its children.

Set `layout` to `'vertical'` or `'horizontal'`. The chart shows the entire hierarchy in a single view.

### Sankey

Trace weighted flows between stages.

For `sankey` provide `{ nodes, links }` with unique string node IDs. Each link has `source`, `target` and a positive `value`. Every node needs a link. Cycles are invalid.

Use `draggable: true` to allow repositioning. Hover over a link to see its weight. Visible data exports include node totals, computed as the larger of incoming and outgoing flow.

### Network

Explore connections that can form cycles.

Provide `network` with `{ nodes, links }`. Nodes require unique string IDs and can include `name`, `group` and `value`. Each link names `source` and `target` IDs and can supply a weight in `value`.

Use the default `layout: 'force'` to show clusters or `'circular'` for a ring. Adjust `style.nodeRadius`, `linkColor` and `linkWidth`.

### Chord

Compare flows between groups around a circle.

Give `chord` at least two `names` and a square `matrix` of nonnegative weights in the same order. Entry `matrix[i][j]` describes flow from group i to group j. The total must be positive.

Use `style.padAngle` to separate groups and `style.ribbonOpacity` to make overlapping connections easier to follow.

## Geography

### Map

Shade geographic regions by a numeric measure.

Import `map` from `@caelushq/ordinate/geo` and call `Chart.use(map)` before creating the chart, even with the root entry. On the server pass `use: [map]`. Give `data.geo` a GeoJSON FeatureCollection of Polygon or MultiPolygon features. Coordinates are longitude then latitude.

Match feature IDs with `data.values` entries shaped like `{ id, value, name? }`. Use a string ID and a number or `null`. Choose `projection: 'equirectangular'` or `'mercator'`. Supply a sequential palette with at least two colors. The color scale can sit above or below the map.
