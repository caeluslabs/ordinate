# Events

Subscribe with `chart.on(name, handler)`. Each subscription returns a function you can call repeatedly to remove that handler. Keep the function for cleanup.

## Mark events

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart('#chart', {
  type: 'bar',
  id: 'sales',
  labels: ['Jan', 'Feb'],
  data: [100, 120],
});

const unsubscribe = chart.on('click', { series: 'sales' }, ({ key, value, position }) => {
  console.log(key, value, position.x, position.y);
});
```

`click`, `pointerenter` and `pointerleave` accept the optional selector `{ series, key? }` before the handler. Omit the selector to listen across the chart. Call `unsubscribe()` to stop listening.

Each payload includes `seriesId`, the current `dataIndex`, `key`, `datum`, `value`, a chart-relative `position` and an optional browser `event`. Prefer `key` for identity across reordering with `dataKey`.

## View events

| Name        | Payload                                                                       |
| ----------- | ----------------------------------------------------------------------------- |
| `brush`     | `bounds` in CSS pixels or null and `items` with series ID, data index and key |
| `zoom`      | `ranges` keyed by axis ID with numeric limits and a `reset` flag              |
| `drilldown` | `seriesId`, branch `path` and the current hierarchy `node`                    |

## Lifecycle events

| Name       | Payload                                                                             |
| ---------- | ----------------------------------------------------------------------------------- |
| `rendered` | Committed `revision` number                                                         |
| `resize`   | New `width` and `height`                                                            |
| `error`    | An `error` object for reported runtime failures, including tooltip formatter errors |
| `dispose`  | `{ type: 'dispose' }` when the instance releases resources                          |

Use `try/catch` for [synchronous validation errors](errors.md). Handle promise rejections when awaiting exports. The React adapter exposes [callback props](react.md#props-and-refs) for mark, view and rendering events.
