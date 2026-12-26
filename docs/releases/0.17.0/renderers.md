# Renderers

Select a renderer in the third argument to `new Chart`. Canvas and SVG share the same geometry, events, animations and export formats.

## Canvas

Canvas is the default. It suits frequent redraws and charts with many marks. The browser adapter follows device pixel ratio changes unless you pass a fixed `devicePixelRatio`.

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  type: 'line',
  data: [4, 6, 3, 8],
  responsive: { aspectRatio: 2, minHeight: 220 },
});
```

Give each container a measurable width and height. When revealing a hidden panel, call `chart.resize()` if a fresh measurement is needed. Use `responsive: false` for manual resize control.

## Live SVG

```ts
import { Chart } from '@caelushq/ordinate';

new Chart(
  '#chart',
  { type: 'bar', data: [10, 14, 9] },
  { renderer: 'svg', width: 600, height: 320 },
);
```

Live SVG creates DOM elements for the marks. It works well for smaller plots. Both browser renderers use Canvas 2D for text measurement and raster export. For a static vector without a DOM, use [server rendering](server.md). To change renderers, dispose the instance and construct a new one.

## WebGL

Use the optional adapter for large batches of solid circular markers. Register it explicitly, including with the root entry.

```ts
import { Chart } from '@caelushq/ordinate';
import { webgl } from '@caelushq/ordinate/webgl';

Chart.use(webgl);
const points = Array.from({ length: 100000 }, (_, i) => [i, Math.sin(i / 20)] as const);
new Chart('#chart', { type: 'scatter', data: points, animation: false }, { renderer: 'webgl' });
```

WebGL 2 draws supported marker batches. Canvas 2D composites the results and draws text, paths and outlined markers. An unavailable or lost context produces an error. If your product supports another renderer, surface that choice to the reader.
