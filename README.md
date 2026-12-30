# @caelushq/ordinate

A TypeScript library for interactive charts on the web.

**[Documentation](https://ordinate-playground.pages.dev/docs/)** · [Published releases](docs/README.md#published-releases) · [Quickstart](docs/handbook/introduction.md) · [Chart types](https://ordinate-playground.pages.dev/docs/charts/) · [API reference](https://ordinate-playground.pages.dev/docs/chart/) · [Live playground](https://ordinate-playground.pages.dev/)

Run `pnpm dev` and open **Documentation** in the playground for a searchable handbook with live examples at `/docs/`. You can also [read the guides on GitHub](docs/README.md).

> **1.0 release candidate.** Installable as [`@caelushq/ordinate`](https://www.npmjs.com/package/@caelushq/ordinate). See the [package manifest](packages/core/package.json) for the repository version (which may be ahead of npm). The public `@caelushq/ordinate` entry exports `Chart`, `OrdinateError`, `defineOptions`, `linkCharts`, and `token` along with the v0.4 TypeScript contract; lower-level engine helpers live on `@caelushq/ordinate/internal`. See [Status](#status) and [`docs/STATUS.md`](docs/STATUS.md).

## Install

To try this release candidate, install the exact version.

```bash
npm install @caelushq/ordinate@1.0.0-rc.1
```

Use `npm install @caelushq/ordinate@rc` to follow release candidates. An unversioned install continues to use the stable `latest` tag.

## API

Give the chart a container before creating the instance.

```html
<div id="chart" style="height: 320px"></div>
```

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

### Modular tree-shakable imports

For minimal bundles, import from `@caelushq/ordinate/core` and register only the series, components, and renderers you use via `Chart.use(...)` (the package is `sideEffects: false`):

```ts
import { Chart } from '@caelushq/ordinate/core';
import { bar } from '@caelushq/ordinate/series';
import { canvas } from '@caelushq/ordinate/renderers';

Chart.use([bar, canvas]);
const chart = new Chart('#chart', { type: 'bar', labels: ['Jan', 'Feb'], data: [100, 200] });
```

The root and `/all` entries include transitions. Starting in 0.7.3, `/core` renders immediately by default. To keep transitions in a modular chart, import `animate` from `@caelushq/ordinate/components` and call `Chart.use(animate)` before creating the chart. Explicit `animation: true` or an animation options object requires this registration. You can omit it when using `animation: false`.

For live SVG, import `svg` from `@caelushq/ordinate/renderers`, call `Chart.use([bar, svg])` and pass `{ renderer: 'svg' }`. To use `chart.export('svg')` on a Canvas chart, register both `canvas` and `svg`.

With `/core`, register `tooltip`, `zoom` and `a11y` from `/components` when explicitly enabling those options. Tooltip and ARIA registrations include their browser overlays, which are tree-shaken when omitted. Axis, legend, title and annotation registrations are compatibility descriptors: these features remain core behavior even without registration, so omitting those descriptors does not remove their implementations. See [component boundaries](docs/decisions/component-boundaries.md).

`Chart.use` is atomic across registrations and nested plugins. Built-in IDs are reserved across the root, `/core`, and `/all` entries; register the supplied definitions rather than overriding them. Re-registering the same definition is a no-op. A successful plugin is expanded once into shared registrations; chart instances receive those definitions, not repeated plugin installations. Failed installations roll back registry changes, not arbitrary external side effects of plugin code.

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

### Data labels, crosshairs and brush selection

```ts
const chart = new Chart('#sales', {
  type: 'bar',
  labels: ['Jan', 'Feb', 'Mar'],
  data: [100, 200, 150],
  dataLabels: true,
  axisPointer: 'cross',
  brush: 'x',
});

chart.on('brush', ({ bounds, items }) => {
  console.log(
    bounds,
    items.map(({ seriesId, key }) => [seriesId, key]),
  );
});

const csv = await chart.export('csv');
const rows = JSON.parse(await chart.export('json'));
```

Set `dataLabels: true` on individual bar, line, scatter or pie series. Labels that would overlap are skipped. Labels appear in image exports and server SVG.

On charts with Cartesian axes, `axisPointer` draws a vertical guide for `'x'`, a horizontal guide for `'y'` or both for `'cross'`. Drag to select along `'x'`, `'y'` or both (`'xy'`). When panning is enabled, use Shift-drag to select. Press Escape to clear. With `/core`, register the enabled components from `@caelushq/ordinate/components` using `Chart.use([axisPointer, brush])`.

The `brush` event (React `onBrush`) reports chart-relative bounds in CSS pixels and the `seriesId`, `dataIndex` and `key` of each enclosed datum. Clearing sends `bounds: null` and an empty list. A layout change resets the overlay. Brushing leaves the visible data unchanged.

### Downloading visible data

Both data formats return a promise for a string. Each row includes `seriesId`, `seriesName`, `dataIndex`, `key`, `value` and the series' encoded channels, such as `x` and `y` or a pie slice's `label`. Dates use ISO strings. CSV quotes fields as needed and prefixes formula-like strings with an apostrophe.

Exports include data whose anchor falls inside the visible plot, including line samples skipped by visual decimation. They exclude hidden series and slices, missing marks, expired stream samples and unrelated record fields. Hierarchy charts export visible leaves or sectors. Sankey exports node totals. The playground download menu saves either format directly.

### Hierarchies and flows

```ts
const data = {
  name: 'Sales',
  children: [
    { name: 'Retail', value: 35 },
    {
      name: 'Online',
      children: [
        { name: 'Web', value: 45 },
        { name: 'App', value: 20 },
      ],
    },
  ],
};
new Chart('#areas', { type: 'treemap', data });
new Chart('#rings', { type: 'sunburst', data });

new Chart('#flows', {
  type: 'sankey',
  data: {
    nodes: [
      { id: 'solar', name: 'Solar' },
      { id: 'grid', name: 'Grid' },
    ],
    links: [{ source: 'solar', target: 'grid', value: 80 }],
  },
});
```

Give each branch at least one child and each leaf a finite nonnegative value. Sankey links must have positive weights, refer to unique node IDs and form an acyclic graph. Every node needs a link. Keep each family in its own chart and supply data on the series. The three series are available individually from `@caelushq/ordinate/series`.

### WebGL for dense scatter plots

```ts
import { webgl } from '@caelushq/ordinate/webgl';

Chart.use(webgl);
const points = Array.from({ length: 100_000 }, (_, i) => [i, Math.sin(i / 20)] as const);
new Chart('#cloud', { type: 'scatter', data: points, animation: false }, { renderer: 'webgl' });
```

Register WebGL explicitly even with the root entry. This hybrid adapter batches solid circular markers with WebGL 2 and uses Canvas 2D for compositing, text, paths, outlined markers and raster exports. It reports an error if WebGL 2 is unavailable. Performance depends on the device and marker styles. The default remains Canvas.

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

### Pie and donut charts

Set `innerRadius` to open a hole in a pie chart. Use `style.borderRadius` to round the slice corners in CSS pixels. Ordinate reduces the radius where needed to fit narrow slices and thin rings.

```ts
new Chart('#chart', {
  type: 'pie',
  innerRadius: '60%',
  style: { borderRadius: 12 },
  data: [
    { name: 'Desktop', value: 48 },
    { name: 'Mobile', value: 36 },
    { name: 'Tablet', value: 16 },
  ],
});
```

### Streaming data

Configure `stream: { maxPoints }` on `line`, `scatter`, or `bar` charts (defaulting `animation: false`) and push live observations via `chart.append(data)` (single-series) or `chart.append(seriesId, data)` (single item or batch array):

```ts
const chart = new Chart('#chart', {
  type: 'line',
  data: [],
  axes: { x: { type: 'linear' } },
  stream: { maxPoints: 500 },
});
chart.append([
  [1, 24],
  [2, 31],
]);
```

Appended points live in a bounded columnar ring buffer separate from your initial `data` array (`getOption()` never reflects appended points). Modular builds can import `stream` from `@caelushq/ordinate/components` and register it with `Chart.use([stream])`.

### Server-side rendering (SSR)

Generate deterministic vector SVG on the server with zero DOM globals via `@caelushq/ordinate/server`:

```ts
import { renderToSVG, compileScene } from '@caelushq/ordinate/server';

const svg = renderToSVG(
  { type: 'bar', locale: 'en-US', labels: ['Jan', 'Feb', 'Mar'], data: [100, 200, 150] },
  { width: 600, height: 320, background: '#ffffff' },
);
```

Pass `minimal: true` with `use: [bar]` for smaller server bundles, or provide a custom `measurer` for exact font metrics. See the full [React and SSR integration guide](docs/guides/react-and-ssr.md).

### React adapter

Use `@caelushq/ordinate/react` (`react >= 18` optional peer dependency) for declarative lifecycle management, imperative refs (`OrdinateChartRef`), `useChart`, and SSR hydration:

```tsx
import { OrdinateChart, useChart } from '@caelushq/ordinate/react';

export function SalesChart({ options, ssrSvg }) {
  return <OrdinateChart options={options} ssrSvg={ssrSvg} style={{ width: 600, height: 320 }} />;
}
```

Only pass trusted SVG from `renderToSVG` to `ssrSvg`. React inserts this markup directly. Use the same options and SVG for the server render and the first client render. The placeholder is removed when the chart mounts. Memoize `options` (reference changes call `replace()`) or use `ref.current.update()` / `append()`. See the [React and SSR integration guide](docs/guides/react-and-ssr.md) for Next.js, Remix, Vite SSR, and modular tree-shaking recipes.

### Colors and themes

The default light theme cycles through ten colors in order for series, pie slices and color categories. Set `palette` to supply your own colors. The light theme’s `$accent-1` and `$accent-2` tokens match the first two default colors.

```ts
[
  '#5AA5FF',
  '#F06565',
  '#FFB454',
  '#F5D76E',
  '#65C98A',
  '#45C4C4',
  '#A78BFA',
  '#F08AB5',
  '#7895B2',
  '#A3A3A3',
];
```

Named themes are registered once and then selected by ID:

```ts
import { Chart, type ThemeRegistration } from '@caelushq/ordinate';

const brand: ThemeRegistration = {
  kind: 'theme',
  id: 'brand',
  definition: { tokens: { 'accent-1': '#2563eb' }, palette: ['$accent-1'] },
};
Chart.use(brand);
const chart = new Chart('#chart', { type: 'bar', data: [1, 2, 3], theme: 'brand' });
chart.update({ theme: 'dark' });
```

Named themes extend light, are validated and snapshotted on registration, and cannot
replace the reserved light/dark IDs. A chart-level palette overrides the registered palette.

The contract lives in [`packages/core/src/api`](packages/core/src/api) and is checked by `pnpm typecheck`. The reasoning is in [`docs/`](docs/design/architecture.md).

## Design in one paragraph

Chart types are compositions of marks, coordinates and adjustments, not classes. Canvas, live SVG, optional WebGL and the SVG exporter draw from the same renderer-independent scene. Zero runtime dependencies.

## Status

Full, verified status (module details, known gaps, bundle sizes, and prioritized roadmap) lives in [`docs/STATUS.md`](docs/STATUS.md). The public `@caelushq/ordinate` entry exports `Chart`, `OrdinateError`, `defineOptions`, `linkCharts`, `token`, and the v0.4 contract types; unstable engine building blocks remain on `@caelushq/ordinate/internal`.

- [x] API contract v0.4 (`ordinate-api.d.ts` + `check.ts`) including `OrdinateError` / `ErrorCode`
- [x] Public `@caelushq/ordinate` runtime exports (`Chart`, `OrdinateError`, `defineOptions`, `linkCharts`, `token`) with strict 3-arg contract typing and ESM/CJS/DTS smoke verification
- [x] End-to-end headless pipeline: normalization, composition model ([40 built-in types and the optional map](docs/handbook/charts.md)), data engine, `linear`/`log`/`band`/`time` scales, box layout, theme tokens, scene compiler, Scene IR + `toSvg` replay + hit testing
- [x] `Chart` controller, microtask scheduler, Canvas 2D, live SVG and optional WebGL adapters, browser host, SVG/raster and CSV/JSON export
- [x] Interactive tooltip, interactive legend toggling, zoom/pan, streaming (`stream` + `chart.append()`), and pure Scene IR animation reconciler
- [x] Series `states` (`hover`, `selected`, `dimmed`) & `interaction.selection` (`'single' | 'multiple'`)
- [x] Accessibility (`aria` attributes, keyboard traversal, optional `dataTable`) & web-font reload invalidation (`document.fonts.ready`)
- [x] Automated Chromium, Firefox and WebKit suite (`e2e/*.spec.ts`, CI `browser` job: full suite on Chromium; engine specs on WebKit (PRs) and Firefox (main))
- [x] npm distribution with ESM, CJS and declaration files
- [x] Built-artifact Chromium pixel regressions at DPR 1 and 2; opt-in real-browser performance benchmarks (including streaming stress, 30-min memory soak, and zoom/pan FPS)
- [x] Amendment A10 modular subpath exports (`/core`, `/series`, `/components`, `/renderers`, `/all`, `/server`, `/react`, `/webgl`, `/geo`) + `Chart.use`, adaptive line `decimation`, spatial hit-test indexing, and cached interaction pipeline
- [x] Dense category axes thin overlapping labels (#59). Stacked lines and areas share decimation samples on compatible linear grids (#70).
- [x] Tooltip and accessibility DOM overlays load through their registered components (#60). Accessible tables above 1,000 rows expand on demand (#98).
- [x] Playground deployment ([live demo](https://ordinate-playground.pages.dev/), 54 interactive examples in this checkout)
- [ ] additional A5 chart families

## Development

```bash
pnpm install
pnpm test            # unit tests
pnpm typecheck       # includes src/api/check.ts, the API acceptance test
pnpm lint && pnpm format:check
pnpm build && pnpm size && pnpm check:dist
pnpm exec playwright install --with-deps --only-shell chromium
pnpm exec playwright install --with-deps firefox webkit
pnpm test:e2e        # after pnpm build, all three browser engines
pnpm test:visual     # built-artifact Canvas/SVG pixel tests
pnpm build:standalone  # single browser module with Brotli and gzip copies
pnpm bench --json    # headless correctness and CPU-side measurements
pnpm bench:browser   # opt-in Chromium profile
pnpm bench:stream    # streaming throughput benchmark (add --browser for DPR 2 rAF)
pnpm bench:stream:memory  # 30-minute equivalent streaming memory & disposal audit
pnpm bench:zoom      # zoom/pan FPS benchmark (add --browser for DPR 2 gestures)
pnpm --filter playground dev    # live Chart demos in the browser
```

For a page without a bundler, run `pnpm build:standalone` or download the `ordinate-standalone` artifact from a successful [CI run](https://github.com/caeluslabs/ordinate/actions/workflows/ci.yml). Copy `dist/standalone/ordinate.min.js` and its license to your site, then use `import { Chart } from './ordinate.min.js'` in a module script. It includes the 40 built-in types and the same runtime exports as the package root. For the optional map, use the `/geo` package entry. For precompressed delivery, serve the `.br` or `.gz` copy at the same JavaScript URL when the client accepts it. Set `Content-Encoding` to `br` or `gzip` respectively. Serve the original file without that header for clients that accept neither. Use `Content-Type: text/javascript` and `Vary: Accept-Encoding` for all variants. Use a single copy of the library on the page so registrations share the same chart class.

Open any of the 54 examples to edit its live preview. In **Basic line**, switch between **Category** and **Time** to compare the same measurements. Category spaces the runs evenly. Time uses the elapsed time between runs. Scroll or pinch on the Canvas preview to zoom, drag to pan and select **Reset zoom** to return to the full range. You can edit category labels and UTC timestamps independently.

In **Treemap** and **Sunburst**, the Data tab shows each leaf's path and value. Add or remove a top-level branch with the dataset buttons. In **Sankey**, the buttons add or remove a flow. Removing a flow also removes nodes left without connections. **Randomize data** changes weights while keeping the current structure.

In **Basic scatter** and **Multiple scatter**, edit X and Y separately for each dataset. Change the marker shape below the plot and adjust point radius and opacity under **Display**. In **Bubble**, edit Orders to resize a bubble and use **Max radius** to scale the whole chart. In **Radar**, edit the scores and set **Scale maximum** under **Display**. Clear the field to restore automatic scaling.

Use the controls below the plot to rotate bars, change line curves or switch area fill on and off. In **Stacked bars** and **Stacked areas**, switch from **Normal** to **100%** to compare shares. The table and tooltips keep the original counts. Hide a series in the legend to recalculate the shares.

- **Data** lets you edit labels and values, randomize data, and add or remove datasets. Try filling the blank cells for 5 and 7 June in **Line with gaps**. Clear them to see how missing readings break the line. In the device chart, add or remove slices, switch between **Pie** and **Donut** and adjust **Corner radius**.
- **Display** controls the legend, grid lines, animation, bar corners and number of data points where applicable. With **Area fill** enabled, adjust **Area opacity** from 0% to 100% for all filled lines. The line strokes and markers keep their own opacity. Lower the point count to hide trailing rows and raise it to bring them back. The code and exports include only the visible rows.
- **Palette** lets you pick colors or enter six-digit hex values. Heatmap uses a shared scale across all rows. In other examples, each new dataset uses the next palette color.
- **Code** accepts a chart options object or the displayed `new Chart(...)` example. Use literal values, arrays, objects and `new Date(value)`. The editor highlights syntax and chart option errors and keeps the last valid preview. It does not run arbitrary JavaScript. Editing through the other controls regenerates the example code.

Use **Undo** (`Ctrl/Cmd+Z`) and **Redo** (`Ctrl/Cmd+Shift+Z`) to step through changes, or **Reset** to restore the example. Each chart keeps up to 50 edits until you reload the page.

Requires Node `^22.23.4 || ^24.11.0 || >=26.0.0` (see `.nvmrc` and root `package.json`) and pnpm `12.26.0` (see `packageManager`).

## Repository map

```
packages/core/       @caelushq/ordinate (src/adapter, animate, api, chart, compile, data,
                     diagnostics, layout, model, normalize, registry, scales, scene, scheduler,
                     text, theme)
apps/playground/     Interactive handbook and chart gallery with live demos, copyable code and SVG/PNG/CSV/JSON export
docs/handbook/       User guides and API reference for the documentation site
docs/design/         contract, architecture, v0.4 amendments
docs/decisions/      short architecture decision records (ADRs)
scripts/             bundle checks, headless/browser benchmarks and pixel regressions
```

## License

MIT
