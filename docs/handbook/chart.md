# Chart API

The root entry exports `Chart`, `defineOptions`, `token`, `linkCharts` and `OrdinateError`. Keep one chart instance per mounted container.

## Constructor

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart(
  '#chart',
  {
    labels: ['Jan', 'Feb', 'Mar'],
    series: [{ id: 'units', type: 'bar', data: [10, 28, 14] }],
  },
  { renderer: 'canvas' },
);
```

`new Chart(container, options, init?)` accepts a selector or an HTMLElement. Pass [chart options](options.md) as the second argument. The optional third argument fixes the renderer and initial sizing policy.

| Init option        | Accepted values                                                      |
| ------------------ | -------------------------------------------------------------------- |
| `renderer`         | `'canvas'` by default, `'svg'` or registered `'webgl'`               |
| `width`, `height`  | `'auto'` by default, or positive CSS pixel dimensions                |
| `devicePixelRatio` | Positive ratio for the raster surface. Omit it to follow the device. |

## Updates

`update(patch)` validates synchronously and returns the chart. An invalid patch leaves the previous configuration in place. Plain objects merge recursively. Arrays, dates, functions and data are replaced as units. Omitted or undefined fields stay unchanged. Use `null` to reset an optional setting. Nulls inside data retain their meaning.

The `series` list has special semantics. Patch by an explicit `id`. Give a new series its type and required fields. Use `remove: true` to delete an existing series. At least one must remain.

```ts
chart.update({
  title: 'Monthly units',
  series: [
    { id: 'units', data: [14, 29, 21] },
    { id: 'plan', type: 'line', data: [15, 25, 25] },
  ],
});
chart.update({ title: null, series: [{ id: 'plan', remove: true }] });
await chart.flush();
```

`replace(options)` accepts an entire configuration and resets transient state, including legend visibility, selections, drill paths and zoom. Use it to change a series type or switch between shorthand and a series list. The host and renderer stay mounted.

`getOption()` returns a snapshot of the public options without defaults, transient changes or appended samples. Data and callback references may be shared. Treat them as immutable.

## Instance methods

| Signature                                        | Result                                                                                          |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `update(patch)`, `replace(options)`              | Return this chart. Rendering is scheduled.                                                      |
| `getOption()`                                    | Current `ChartOptions` snapshot                                                                 |
| `resize()`                                       | Remeasure the host and schedule layout. Returns this chart.                                     |
| `on(event, handler)`                             | [Unsubscribe function](events.md). Data events also accept a selector before the handler.       |
| `append(data)`, `append(seriesId, data)`         | Append one sample or a batch to a [stream](streaming.md). Returns this chart.                   |
| `setZoom(ranges)`, `resetZoom()`                 | Adjust enabled [zoom axes](zoom.md). Return this chart.                                         |
| `drillTo(path, seriesId?)`, `drillUp(seriesId?)` | Navigate a [drillable hierarchy](interactions.md#drill-down). Return this chart.                |
| `flush()`                                        | A promise for the pending render revision. It can resolve during an animation.                  |
| `export(format, options?)`                       | A promise for a Blob or string depending on [format](export.md). Omit options for data exports. |
| `dispose()`                                      | Release observers, listeners and drawing resources. Safe to call again.                         |

## Registration and helpers

- `Chart.use(items)` registers one feature or a batch. See [modular imports](installation.md#modular-imports).
- `defineOptions(options)` preserves the input with [inferred TypeScript types](typescript.md).
- `token(name, opacity?)` creates a [theme color reference](styling.md#themes-and-colors).
- `linkCharts(charts, options?)` connects [zoom, pointers and brushes](zoom.md#linked-charts) and returns an unlink function.
- `OrdinateError` exposes a machine-readable [error code and path](errors.md).
