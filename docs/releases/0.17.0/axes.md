# Axes and scales

Choose a scale that preserves the meaning of distance in your data. Configure scales in chart-level `axes` and bind each series through its singular `axis` option.

## Choose a scale

| Type       | Use it for                                    | Constraints                                                                 |
| ---------- | --------------------------------------------- | --------------------------------------------------------------------------- |
| `category` | Equally spaced names, numbers or dates        | Omit `min` and `max`. Dense axes may skip tick labels.                      |
| `linear`   | Numeric differences, such as miles or seconds | Use finite numeric bounds. Bars require a linear value scale.               |
| `time`     | Elapsed time, including irregular sampling    | Use Date objects or millisecond timestamps. Match bound types.              |
| `log`      | Ratios across orders of magnitude             | Values and bounds must be positive. Use an unstacked line for a log Y axis. |

For horizontal bar records, `encode.x` is the numeric measure and `encode.y` is the category. A pair still uses the input order `[category, value]`.

## Dates and formatting

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  type: 'line',
  locale: 'en-US',
  data: [
    [new Date('2026-01-01T00:00:00Z'), 30],
    [new Date('2026-01-02T00:00:00Z'), 55],
    [new Date('2026-01-08T00:00:00Z'), 42],
  ],
  axes: {
    x: { type: 'time', format: { date: { day: 'numeric', month: 'short', timeZone: 'UTC' } } },
    y: { min: 0, title: 'Orders', grid: { style: { lineDash: [4, 4] } } },
  },
  annotations: [{ id: 'goal', type: 'line', axis: 'y', value: 50, label: 'Goal' }],
});
```

Use an `Intl.NumberFormat` options object for numbers, `{ date: … }` for dates or a function returning a string. A bare format string requires formatter support and raises `unsupported` in the default setup. Set `grid` on an axis. A reference line uses a unique `id`, a bound axis and a numeric value.

## Two units

For measures in different units, create a named axis and reference its ID from a series. Give both scales clear titles. Percentage formatting multiplies a fraction by 100.

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  labels: ['Q1', 'Q2', 'Q3'],
  axes: {
    y: { title: 'Revenue ($k)', min: 0 },
    margin: { position: 'right', title: 'Margin', format: { style: 'percent' }, grid: false },
  },
  series: [
    { type: 'bar', name: 'Revenue', data: [80, 122, 105] },
    { type: 'line', name: 'Margin', axis: { y: 'margin' }, data: [0.28, 0.32, 0.3] },
  ],
});
```

Reserve extra width for the second scale. If the axes crowd a small screen, use [linked charts](zoom.md#linked-charts) in separate containers.
