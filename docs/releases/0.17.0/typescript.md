# TypeScript

Use inference for inline options. When configuration lives in another module, keep the series type and field names narrow with `defineOptions`.

## Infer fields

`defineOptions` returns the same object. It checks the shape at compile time. The constructor validates the actual values, including bounds and duplicate keys.

```ts
import { Chart, defineOptions } from '@caelushq/ordinate';

const options = defineOptions({
  data: [
    { month: 'Jan', orders: 36 },
    { month: 'Feb', orders: 41 },
  ],
  series: [{ id: 'sales', type: 'bar', encode: { x: 'month', y: 'orders' } }],
});

const chart = new Chart('#chart', options);
chart.on('click', { series: 'sales' }, ({ key, value }) => {
  console.log(key, value);
});
```

A misspelled field such as `order` fails the type check. For data local to a series, supply the row type explicitly.

## Declare a reusable model

`Chart<Row, A, I>` uses the record type, extra axis IDs and series IDs in that order. The standard `x` and `y` axes are always available. Use `never` for no extra axes.

```ts
import { Chart, type FullOptions } from '@caelushq/ordinate';

type Reading = { time: Date; ms: number };
const options: FullOptions<Reading, never, 'latency'> = {
  series: [
    {
      id: 'latency',
      type: 'line',
      data: [
        { time: new Date(0), ms: 14 },
        { time: new Date(1000), ms: 22 },
      ],
      encode: { x: 'time', y: 'ms' },
    },
  ],
  axes: { x: { type: 'time' } },
};

new Chart<Reading, never, 'latency'>('#chart', options);
```

## Pick an option type

| Type                    | Use                                                                             |
| ----------------------- | ------------------------------------------------------------------------------- |
| `ShorthandOptions<Row>` | One series expressed with a top-level `type` and its data                       |
| `FullOptions<Row>`      | A nonempty `series` tuple, optionally with shared records                       |
| `ChartOptions<Row>`     | Either shape. Narrow on `options.series` when selecting a constructor overload. |
| `SeriesOption<Row>`     | One entry of a series list. Narrow on `type` before reading family options.     |
| `ChartPatch<Row, A>`    | An incremental change for [update](chart.md#updates)                            |
| `EventMap<Row>`         | Payloads indexed by [event name](events.md)                                     |

Use `as const` for stored coordinate pairs so TypeScript preserves tuple length. Treat data as immutable even when a mutable array satisfies the contract.
