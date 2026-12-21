# @caelushq/ordinate

A zero-dependency TypeScript library for interactive charts on the web.

> **Status: 0.x alpha.** Exports `Chart`, `OrdinateError`, `defineOptions`, `token`, and the v0.4 TypeScript contract from `@caelushq/ordinate`. Unstable engine internals live on `@caelushq/ordinate/internal`.

## Install

```bash
npm install @caelushq/ordinate
```

## Usage

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  type: 'bar',
  labels: ['Jan', 'Feb', 'Mar'],
  data: [100, 200, 150],
});
```

### Live SVG

Canvas is the default. Pass `renderer` in the third argument to draw an interactive SVG chart.

```ts
const chart = new Chart(
  '#chart',
  { type: 'bar', labels: ['Jan', 'Feb', 'Mar'], data: [100, 200, 150] },
  { renderer: 'svg' },
);
```

SVG keeps the same chart controls, animations and export formats. It creates a DOM element for each mark, so prefer Canvas for dense plots with many individual marks. Both renderers use a detached Canvas 2D context for font metrics and raster downloads.

With `/core`, import `svg` from `@caelushq/ordinate/renderers` and register it alongside the series with `Chart.use([bar, svg])`. Register both `canvas` and `svg` to export a Canvas chart as SVG.

The root and `/all` entries include transitions. Starting in 0.7.3, `/core` renders immediately by default. To keep transitions in a modular chart, import `animate` from `@caelushq/ordinate/components` and call `Chart.use(animate)` before creating the chart. Explicit `animation: true` or an animation options object requires this registration. You can omit it when using `animation: false`.

### Scatter plots

Each point supplies a numeric X and Y. Use pairs for independent observations, including repeated X values.

```ts
new Chart('#chart', {
  type: 'scatter',
  data: [
    [1, 48],
    [2, 51],
    [2, 64],
    [4, 72],
    [5, 70],
  ],
  axes: { x: { title: 'Practice (hours)' }, y: { title: 'Score' } },
  style: { shape: 'circle', radius: 5, opacity: 0.8 },
  interaction: { selection: 'multiple' },
});
```

Both axes are linear. The default marker is a circle with a 4 px radius. Set `style.shape` to `'square'` or `'diamond'` for other outlines. The radius is half the marker width. Add several `type: 'scatter'` series to compare datasets. Hover shows one observation by default. Use `tooltip: { trigger: 'axis' }` to compare observations at the same X value.

For record data, set `encode: { x: 'hours', y: 'score', color: 'class' }` to map field names. The optional color field assigns palette colors by category. Set `dataKey` to a unique field to preserve selections when rows move. Modular users can import `scatter` from `@caelushq/ordinate/series` and register it with `Chart.use([scatter, canvas])`.

### Bubble charts

Map a third numeric field to `encode.size` on a scatter series. Doubling the value doubles the bubble’s area.

```ts
new Chart('#chart', {
  type: 'scatter',
  encode: { x: 'spend', y: 'leads', size: 'orders' },
  data: [
    { spend: 14, leads: 27, orders: 6 },
    { spend: 25, leads: 52, orders: 24 },
    { spend: 55, leads: 57, orders: 54 },
  ],
  style: { radius: 18, opacity: 0.68 },
});
```

The largest value across all datasets gets the maximum radius (20 px by default). Use the same `style.radius` across datasets to compare areas. Hiding a dataset keeps the size scale stable. Sizes must be finite and nonnegative. A zero keeps the row in the data and draws no marker.

### Zoom and pan

Set `zoom: true` to navigate a time or linear X axis. Specify `axes` to select other continuous axes. The initial chart bounds limit panning.

```ts
new Chart('#chart', {
  type: 'scatter',
  data: [
    [1, 8],
    [3, 5],
    [6, 12],
    [8, 9],
  ],
  zoom: { axes: ['x', 'y'], wheel: true, pan: true },
});
```

Scroll over the plot or pinch to zoom. Drag to pan and double-click to reset. With keyboard focus on the chart, use **+** and **−** to zoom, **Shift + Arrow** to pan and **0** to reset. Exports follow the visible range. The source data and options retain the full range.

For modular builds, import `zoom` from `@caelushq/ordinate/components` and register it with `Chart.use([zoom])` alongside the series and renderer.

### Heatmaps

Use one series per row. Shared labels run left to right, and rows follow the series order.

```ts
new Chart('#chart', {
  labels: ['08:00', '09:00', '10:00'],
  series: [
    { type: 'heatmap', name: 'Mon', data: [0, 12, 25] },
    { type: 'heatmap', name: 'Tue', data: [7, null, 18] },
  ],
});
```

Each cell takes a finite number or `null` for a missing reading. Zero and negative values count toward the shared range. Set `palette` to two or more colors ordered from low to high. Use `legend: false` to hide the scale or `legend: { position: 'top' }` to move it above the chart.

For modular builds, register `heatmap` from `@caelushq/ordinate/series` with your renderer.

### Radar charts

Use Radar to compare profiles on a common scale. Each label defines one spoke, starting at the top and moving clockwise.

```ts
new Chart('#chart', {
  labels: ['Quality', 'Design', 'Support', 'Value', 'Speed', 'Ease of use'],
  radar: { max: 100 },
  series: [
    { type: 'radar', name: 'Atlas', data: [86, 92, 54, 67, 90, 75], area: true },
    { type: 'radar', name: 'Nova', data: [68, 58, 93, 86, 52, 91], area: true },
  ],
});
```

Supply at least three labels and one finite, nonnegative score per label in every series. By default the highest score sets the maximum, even when its series is hidden. Set a positive `radar.max` for comparisons across charts. Scores above that maximum are rejected. Set `radar.grid` to `false` to hide the rings and spokes. Use `area: { style: { opacity: 0.2 } }` to adjust fill opacity.

Radar uses item tooltips and must occupy its own chart. Modular builds can import `radar` from `@caelushq/ordinate/series` and register it with `Chart.use([radar, canvas])`.

### Supported chart types & scales

All 13 registered series compilers are available from the root entry or individually via `@caelushq/ordinate/series`: `bar`, `boxplot`, `candlestick`, `gauge`, `heatmap`, `histogram`, `line` (with optional `area`), `pie` (and donut via `innerRadius`), `radar`, `rangeArea`, `rangeBar`, `scatter` (and bubble via `encode.size`), and `waterfall`. Axes support `category`, `linear`, `time`, and base-10 `log` scales (log scales apply to unstacked continuous series).

### Streaming data

Configure `stream: { maxPoints }` on `line`, `scatter`, or `bar` charts (defaulting `animation: false`) and push points via `chart.append(data)` or `chart.append(seriesId, data)`. Modular builds can register `stream` from `@caelushq/ordinate/components`.

### Server-side rendering & React

- `@caelushq/ordinate/server` exports DOM-free `renderToSVG`, `compileScene`, and `createApproximateMeasurer` (with optional `minimal` + `use` registration).
- `@caelushq/ordinate/react` exports `OrdinateChart` (with `ssrSvg` hydration and imperative `OrdinateChartRef`) and `useChart` (`react >= 18` optional peer dependency).

```ts
import { renderToSVG } from '@caelushq/ordinate/server';

const ssrSvg = renderToSVG(
  { type: 'bar', locale: 'en-US', labels: ['Jan', 'Feb'], data: [100, 200] },
  { width: 600, height: 320, background: '#ffffff' },
);
```

```tsx
import { OrdinateChart } from '@caelushq/ordinate/react';

export function SalesChart({ options, ssrSvg }) {
  return <OrdinateChart options={options} ssrSvg={ssrSvg} style={{ width: 600, height: 320 }} />;
}
```

Only pass trusted SVG from `renderToSVG` to `ssrSvg`. React inserts this markup directly. Use the same options and SVG for the server render and the first client render. The placeholder is removed when the chart mounts. Memoize `options` (reference changes trigger `replace()`) or use `ref.current.update()` / `append()`. See [`docs/guides/react-and-ssr.md`](https://github.com/caeluslabs/ordinate/blob/main/docs/guides/react-and-ssr.md) for Next.js, Remix, Vite SSR, and modular tree-shaking recipes.

### Modular subpath imports

For minimal bundles (`sideEffects: false`), register only what you use via `@caelushq/ordinate/core` + `Chart.use(...)`:

```ts
import { Chart } from '@caelushq/ordinate/core';
import { bar } from '@caelushq/ordinate/series';
import { canvas } from '@caelushq/ordinate/renderers';

Chart.use([bar, canvas]);
```

`Chart.use` is atomic across registrations and nested plugins. Built-in IDs are reserved across the root, `/core`, and `/all` entries; register the supplied definitions rather than overriding them. Re-registering the same definition is a no-op. A successful plugin is expanded once into shared registrations; chart instances receive those definitions, not repeated plugin installations. Failed installations roll back registry changes, not arbitrary external side effects of plugin code.

## Documentation

See the [repository README](https://github.com/caeluslabs/ordinate#readme) and [`docs/STATUS.md`](https://github.com/caeluslabs/ordinate/blob/main/docs/STATUS.md) for current implementation status, architecture, and design records.

## License

MIT
