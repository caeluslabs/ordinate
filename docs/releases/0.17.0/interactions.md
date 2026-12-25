# Interactions

Use tooltips to inspect a value, selection to mark individual observations and brushing to collect a group of points in a rectangle.

## Tooltips and selection

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart('#chart', {
  type: 'bar',
  id: 'orders',
  labels: ['Mon', 'Tue', 'Wed'],
  data: [81, 95, 73],
  interaction: { hover: true, selection: 'multiple' },
  states: {
    hover: { stroke: '$text', strokeWidth: 1 },
    selected: { fill: '#146c60' },
    dimmed: { opacity: 0.35 },
  },
  tooltip: {
    trigger: 'item',
    formatter: (items) => items.map((item) => String(item.value) + ' orders').join(', '),
  },
});

chart.on('click', { series: 'orders' }, ({ key, value }) => console.log(key, value));
```

Set `tooltip.trigger` to `'item'` for one observation, `'axis'` for comparison at a shared coordinate or `'auto'` for the family default. The formatter returns plain text. Use item tooltips on radial and hierarchy charts.

Choose `selection` from `'none'`, `'single'` or `'multiple'`. Hover styling takes priority over selected styling. Press Escape to clear. These states stay out of `getOption()`.

## Crosshairs and brushing

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart('#chart', {
  type: 'scatter',
  data: [
    [1, 4],
    [2, 3],
    [3, 6],
    [4, 8],
  ],
  axisPointer: 'cross',
  brush: 'xy',
});

chart.on('brush', ({ bounds, items }) => {
  console.log(
    bounds,
    items.map((item) => item.key),
  );
});
```

For Cartesian charts, `axisPointer: 'x'` draws a vertical guide, `'y'` a horizontal one and `'cross'` both. Choose `brush: 'x'`, `'y'` or `'xy'`. Drag at least four CSS pixels along each selected dimension. Hold Shift while dragging if pan is enabled.

Bounds use chart-relative CSS pixels. Clearing sends `null` bounds and an empty item list. Layout changes reset the overlay. Brushing leaves the [exported data](export.md) intact.

## Drill-down

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart('#chart', {
  type: 'sunburst',
  id: 'sales',
  drilldown: true,
  data: {
    name: 'All',
    children: [
      {
        name: 'Online',
        children: [
          { name: 'App', value: 30 },
          { name: 'Web', value: 20 },
        ],
      },
      { name: 'Store', value: 50 },
    ],
  },
});

chart.on('drilldown', ({ path }) => console.log(path));
chart.drillTo(['Online'], 'sales');
```

In treemap and sunburst, pass branch names below the root. Leaf targets are invalid. Use `chart.drillUp()` to go back one level or `chart.drillTo([])` to return to the root. Breadcrumbs and Backspace also move up.

## Flow diagrams

On [Sankey charts](charts.md#sankey) enable `draggable: true` to move nodes inside the plot. Links follow the node. Hover over a link to inspect the endpoints and weight. Replacing options resets positions.
