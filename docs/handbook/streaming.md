# Streaming data

Keep a moving window of observations by enabling `stream` on a line, scatter or bar chart. Ordinate retains the most recent samples up to a fixed capacity.

## Append points

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart('#chart', {
  type: 'line',
  data: [],
  stream: { maxPoints: 500 },
  axes: { x: { type: 'linear', title: 'Sample' } },
  zoom: true,
});

chart.append([
  [1, 24],
  [2, 31],
  [3, 28],
]);
chart.append([4, 25]);
await chart.flush();
```

Use a positive integer for `maxPoints`. Append one item or a batch in the same form as the series. For multiple series, pass the ID first, as in `chart.append('cpu', [[5, 23]])`. Batch readings that arrive together to reduce redraws.

## Read the current window

Appends live in a ring buffer separate from the initial options. `getOption()` retains the original input. Use `await chart.export('json')` for visible readings. Store a separate history if expired readings matter to your application.

Streaming disables animation by default. While zoomed, the view stays on the inspected range. Reset zoom to follow the live window again. Stop timers or unsubscribe from the data source before disposing the chart.

## Dense lines

Automatic decimation reduces eligible dense line paths using screen-space buckets. It keeps extrema, and hover and keyboard navigation still use full-resolution anchors. Use `decimation: 'off'` on a line to retain the entire path. For a one-off vector export, use `chart.export('svg', { fullResolution: true })`.

Stacked lines can share samples on complete, aligned, monotone linear grids. Gaps, sign changes, curves or incompatible grids can require full paths. For very large point clouds, consider the [WebGL renderer](renderers.md#webgl).
