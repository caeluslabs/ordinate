# React

Use the optional React adapter with React 18 or newer. It creates the chart after mount, keeps event handlers current and disposes the instance on unmount.

## Component

```tsx
import { useMemo } from 'react';
import { OrdinateChart } from '@caelushq/ordinate/react';

export function Orders({ values }: { values: number[] }) {
  const options = useMemo(
    () => ({
      type: 'bar' as const,
      name: 'Orders',
      data: values,
    }),
    [values],
  );

  return (
    <OrdinateChart
      options={options}
      style={{ width: '100%', height: 320 }}
      onClick={({ value }) => console.log(value)}
    />
  );
}
```

A new `options` reference calls `replace()` and resets the view. Memoize the options and pass stable data when the view should persist. A change to renderer, dimensions, device pixel ratio or `chartClass` recreates the instance.

## Props and refs

| Prop                                          | Purpose                                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------ |
| `options`, `init`                             | Chart configuration and optional constructor settings                          |
| `style`, `id`, `className`                    | Outer container styling and identity                                           |
| `chartClass`                                  | In JavaScript, pass the registered `Chart` from `/core` for a modular build.   |
| `onReady`                                     | Receive the chart instance after setup                                         |
| `onClick`, `onPointerEnter`, `onPointerLeave` | Receive mark events                                                            |
| `onZoom`, `onBrush`, `onDrilldown`            | Observe changes to the current view                                            |
| `onRendered`, `onResize`, `onError`           | Follow the chart lifecycle                                                     |
| `ssrSvg`                                      | Trusted [server-rendered SVG](server.md#hydration) for the initial placeholder |

In strict TypeScript, omit `chartClass` to use the default chart. The React prop currently expects a single constructor signature that accepts both option shapes. TypeScript rejects the separate overloads on the public `Chart` class here.

Use an `OrdinateChartRef` for frequent changes. Its `chart` member can be null. After mount you can call `update`, `replace`, `getOption`, `resize`, `append`, `setZoom`, `resetZoom`, `drillTo`, `drillUp`, `flush` or `export`.

```tsx
import { useRef } from 'react';
import { OrdinateChart, type OrdinateChartRef } from '@caelushq/ordinate/react';

const options = { type: 'line', data: [10, 25, 15] } as const;

export function Trend() {
  const ref = useRef<OrdinateChartRef>(null);
  return (
    <>
      <OrdinateChart<never> ref={ref} options={options} style={{ height: 260 }} />
      <button onClick={() => ref.current?.update({ data: [23, 17, 41] })}>Refresh</button>
    </>
  );
}
```

## Hook

Use `useChart` to own the host element. Attach its `ref` to an empty div and wait for a non-null `chart` before calling methods.

```tsx
import { useChart } from '@caelushq/ordinate/react';

const options = { type: 'line', data: [3, 8, 5] } as const;

export function CustomHost() {
  const { ref, chart } = useChart(options);
  return (
    <section>
      <div ref={ref} style={{ height: 320 }} />
      <button disabled={!chart} onClick={() => chart?.resize()}>
        Measure again
      </button>
    </section>
  );
}
```

Try the [React playground](https://ordinate-playground.pages.dev/react.html) for examples of updates, streaming and hydration.
