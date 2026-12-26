# Introduction

Ordinate is a TypeScript charting library with zero runtime dependencies. Build interactive charts in any framework or plain JavaScript.

## Installation

Install the package in a project that bundles JavaScript or TypeScript.

```sh
npm install @caelushq/ordinate
```

The package includes its own types. Choose your installed version in the documentation menu for release-specific instructions. **Next** follows development and can be ahead of npm. For a plain HTML page, see the [standalone build](installation.md#without-a-bundler).

## Your first chart

Give the chart a container with a height. Put this element in the page before your module runs.

```html
<div id="chart" style="width: 100%; height: 320px"></div>
```

Import `Chart` and pass the selector and options. Each label pairs with the value at the same index. Here, March had 150 orders.

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart('#chart', {
  type: 'bar',
  name: 'Orders',
  labels: ['Jan', 'Feb', 'Mar'],
  data: [100, 200, 150],
  style: { borderRadius: 5 },
});
```

Ordinate draws on Canvas and observes the container for size changes. Hover over a bar or focus the chart and use the arrow keys to inspect values.

## Update and clean up

Keep the instance when April’s orders arrive. Pass the complete new arrays together so their lengths match. Other settings, including the corner radius, stay in place.

```ts
chart.update({
  labels: ['Jan', 'Feb', 'Mar', 'Apr'],
  data: [100, 200, 150, 240],
});
await chart.flush();
```

Call `chart.dispose()` when you remove the chart. This releases the drawing surface, observers and listeners. The [React adapter](react.md) handles this on unmount.

## Next steps

- [Choose a chart](charts.md) for a comparison, a distribution or a relationship.
- [Map records to series](data.md) to plot several measures from one table.
- [Explore the Chart API](chart.md) for updates, events and exports.
