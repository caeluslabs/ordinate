# Data and series

Start with a list of values for one measure. Move to records when rows have meaningful IDs or multiple measures. Both forms use the same rendering pipeline.

## One series

A top-level `type` selects shorthand. With numeric data, each label corresponds to one position. Pair each value with its own X coordinate when spacing matters. For lines, `null` leaves a gap and `0` draws a real zero.

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  type: 'line',
  data: [
    [0, 14],
    [5, 19],
    [10, null],
    [14, 26],
    [25, 30],
  ],
  axes: { x: { type: 'linear', title: 'Minutes' } },
});
```

## Shared records

Use a nonempty `series` array in place of the top-level `type`. Each series reads the same records here. Map field names through `encode`. Use `id` for programmatic access and `name` for the reader.

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart('#chart', {
  data: [
    { week: 'W1', shipped: 82, returned: 8 },
    { week: 'W2', shipped: 96, returned: 4 },
    { week: 'W3', shipped: 73, returned: 7 },
  ],
  dataKey: 'week',
  series: [
    { type: 'bar', id: 'out', name: 'Shipped', encode: { x: 'week', y: 'shipped' } },
    { type: 'bar', id: 'back', name: 'Returned', encode: { x: 'week', y: 'returned' } },
  ],
});

chart.update({ series: [{ id: 'back', color: '#ce5945' }] });
```

`dataKey` names a field containing a unique string or finite number per row. It keeps selections and individual marks associated with records during reordering. Events still report the current `dataIndex`. Without a key, positional identity follows the index.

## Local data

Put `data` inside the series when observations differ between datasets. Use local data for structured series such as trees, networks and maps. Replace those objects as a whole on updates. See the [chart catalog](charts.md) for the required fields of each family.

## Grouping and stacking

Bars sharing categories appear side by side. A common `stack` adds the members. A percent stack normalizes nonnegative values within each visible category. A category with a zero total stays empty.

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  labels: ['Jan', 'Feb', 'Mar'],
  series: [
    { type: 'bar', name: 'Web', stack: 'orders', stackMode: 'percent', data: [72, 81, 65] },
    { type: 'bar', name: 'App', stack: 'orders', stackMode: 'percent', data: [28, 39, 35] },
  ],
});
```

Hide Web in the legend to recalculate the shares. Counts remain available in the tooltip. For stacked areas, use `type: 'line'` with `area: true` and the same stack settings.
