# React and Server-Side Rendering (SSR) Guide

Use the [React adapter](../handbook/react.md) for a live chart or [server rendering](../handbook/server.md) for an SVG. You can combine them to show a chart before hydration.

- **`@caelushq/ordinate/react`** — declarative `<OrdinateChart>` component, `useChart` hook, imperative `OrdinateChartRef`, and SSR hydration placeholder support (`react >= 18` optional peer dependency, zero JSX runtime coupling).
- **`@caelushq/ordinate/server`** — pure, DOM-free `renderToSVG`, `compileScene`, and `createApproximateMeasurer` with the 40 built-in series. Pass `use: [map]` for geographic charts.

The core package remains zero-runtime-dependency and `sideEffects: false`. Non-React callers never download React code.

---

## 1. Quick Start: `<OrdinateChart>`

```tsx
import { useMemo } from 'react';
import { OrdinateChart, defineOptions } from '@caelushq/ordinate/react';

export function RevenueChart({ values }: { values: number[] }) {
  // Memoize `options` so unrelated parent re-renders do not call `chart.replace()`.
  const options = useMemo(
    () =>
      defineOptions({
        type: 'bar',
        labels: ['Q1', 'Q2', 'Q3', 'Q4'],
        data: values,
        axes: { y: { min: 0 } },
      }),
    [values],
  );

  return (
    <OrdinateChart<number, 'y'>
      options={options}
      style={{ width: '100%', height: 320 }}
      onClick={(e) => console.log('Clicked:', e.datum)}
    />
  );
}
```

### Key props (`OrdinateChartProps`)

| Prop                                                                                                                              | Type                      | Behavior                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `options`                                                                                                                         | `ChartOptions<Row, A, I>` | Chart configuration. Reference changes trigger `chart.replace(options)` (resetting zoom/legend/selection). Memoize it, or use `ref.current.update(patch)`.   |
| `init`                                                                                                                            | `InitOptions`             | Renderer/sizing/DPR config. Changing `renderer`, `width`, `height`, or `devicePixelRatio` tears down and recreates the `Chart` instance.                     |
| `chartClass`                                                                                                                      | Constructor               | Pass `Chart` from `@caelushq/ordinate/core` for tree-shaken modular builds. Changing it recreates the instance.                                              |
| `ssrSvg`                                                                                                                          | `string`                  | **Trusted** pre-rendered SVG markup from `@caelushq/ordinate/server`. Rendered in a sibling placeholder removed on mount without reparenting the live chart. |
| `className`, `style`, `id`                                                                                                        | standard                  | Applied to the outer container `<div>`. Give it an explicit height (or configure `responsive.aspectRatio`).                                                  |
| `onClick`, `onPointerEnter`, `onPointerLeave`, `onRendered`, `onResize`, `onZoom`, `onBrush`, `onDrilldown`, `onError`, `onReady` | callbacks                 | Stored in a ref so inline arrow functions **never** recreate the chart. If `onReady` throws, the chart cleans up and disposes immediately.                   |

### Imperative ref (`OrdinateChartRef`)

Use a ref for high-frequency updates, streaming, programmatic zoom, or exports without triggering React re-renders:

```tsx
import { useRef } from 'react';
import { OrdinateChart, type OrdinateChartRef } from '@caelushq/ordinate/react';

const INITIAL_OPTIONS = {
  type: 'line',
  data: [],
  axes: { x: { type: 'time' } },
  stream: { maxPoints: 120 },
} as const;

export function LiveMetricsChart() {
  const chartRef = useRef<OrdinateChartRef>(null);

  const pushSample = (x: number, y: number) => {
    chartRef.current?.append([x, y]);
  };

  const downloadSvg = async () => {
    const svg = await chartRef.current?.export('svg', { fullResolution: true });
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'metrics.svg';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <button onClick={() => pushSample(Date.now(), Math.random() * 100)}>Append</button>
      <button onClick={downloadSvg}>Export SVG</button>
      <OrdinateChart<never>
        ref={chartRef}
        options={INITIAL_OPTIONS}
        style={{ width: '100%', height: 300 }}
      />
    </>
  );
}
```

Available ref members: `chart`, `update(patch)`, `replace(options)`, `getOption()`, `resize()`, `setZoom(ranges)`, `resetZoom()`, `drillTo(path, seriesId?)`, `drillUp(seriesId?)`, `append(data)`, `append(seriesId, data)`, `flush()`, `export(format, options)`. Methods throw `OrdinateError('not-rendered')` if invoked before mount or after unmount.

---

## 2. Fine-Grained Control: `useChart`

`useChart` returns `{ ref, chart }`. Its `ref` type (`{ readonly current: HTMLDivElement | null }`) works cleanly with both React 18 and React 19 JSX types.

```tsx
import { useMemo } from 'react';
import { useChart } from '@caelushq/ordinate/react';

export function CustomHookChart({ threshold }: { threshold: number }) {
  const options = useMemo(
    () =>
      ({
        type: 'line' as const,
        data: [
          { x: 'Mon', y: 42, status: 42 > threshold ? 'Alert' : 'Normal' },
          { x: 'Tue', y: 78, status: 78 > threshold ? 'Alert' : 'Normal' },
        ],
        encode: { x: 'x', y: 'y', color: 'status' },
      }) as const,
    [threshold],
  );

  const { ref } = useChart<{ x: string; y: number; status: string }>(options);

  return <div ref={ref} style={{ width: '100%', height: 300 }} />;
}
```

---

## 3. Tree-Shaken Modular React Bundles

In JavaScript, import `Chart` from `@caelushq/ordinate/core`, register only what you need once and pass `chartClass={Chart}`. In strict TypeScript, the current React prop expects a single constructor signature that accepts both option shapes. The public `Chart` has separate overloads. Omit `chartClass` for the default adapter in TSX.

```jsx
import { Chart } from '@caelushq/ordinate/core';
import { bar } from '@caelushq/ordinate/series';
import { canvas } from '@caelushq/ordinate/renderers';
import { tooltip } from '@caelushq/ordinate/components';
import { OrdinateChart } from '@caelushq/ordinate/react';

Chart.use([bar, canvas, tooltip]);

const options = { type: 'bar', data: [12, 25, 18], tooltip: true };
export function MinimalBarChart() {
  return <OrdinateChart chartClass={Chart} options={options} style={{ width: 600, height: 320 }} />;
}
```

For a live SVG chart, import `svg` from `@caelushq/ordinate/renderers`, register `Chart.use([bar, svg, tooltip])` and pass `init={{ renderer: 'svg' }}` to `<OrdinateChart>`. The optional `ssrSvg` placeholder works with either renderer.

`/core` renders immediately unless you also register `animate` from `@caelushq/ordinate/components`.

---

## 4. Server-Side Rendering (`@caelushq/ordinate/server`)

`@caelushq/ordinate/server` runs in Node.js, Deno, Bun, Cloudflare Workers, and edge runtimes with zero DOM globals.

```ts
import { renderToSVG, compileScene, createApproximateMeasurer } from '@caelushq/ordinate/server';

const svg = renderToSVG(
  {
    type: 'line',
    labels: ['Jan', 'Feb', 'Mar'],
    data: [120, 185, 160],
    locale: 'en-US', // Always set explicitly for deterministic SSR across regions
    axes: { y: { min: 0 } },
  },
  {
    width: 640,
    height: 360,
    background: '#ffffff',
  },
);
```

### `ServerRenderOptions`

| Option           | Default                       | Description                                                                                                |
| ---------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `width`          | `600`                         | Positive SVG width in CSS pixels.                                                                          |
| `height`         | `400`                         | Positive SVG height in CSS pixels.                                                                         |
| `background`     | theme bg                      | CSS color or `$token` (validated eagerly).                                                                 |
| `fullResolution` | `false`                       | Set `true` to bypass screen-space line decimation for archival SVG exports.                                |
| `measurer`       | `createApproximateMeasurer()` | Custom `{ measure(text, font), measureMax?(labels, font) }` for exact font metrics.                        |
| `minimal`        | `false`                       | Set `true` with `use: [bar]` to register only the bar series.                                              |
| `use`            | `undefined`                   | Registrations or plugins (e.g. custom named `ThemeRegistration` or series compilers when `minimal: true`). |

Use `compileScene(options, config)` when you need the plain-data Scene IR (`scene.width`, `scene.height`, `scene.root`) or want to call `scene.toSvg({ background })` multiple times without recompiling.

### Security & Hydration Rules

> [!IMPORTANT]
> Only pass **trusted** SVG markup produced by `renderToSVG` / `scene.toSvg()` into `ssrSvg`. React injects `ssrSvg` via `dangerouslySetInnerHTML`. Never pass unsanitized user-provided markup.

1. **Match initial options and dimensions** between server `renderToSVG()` and client `<OrdinateChart options={...} ssrSvg={svg} />` to prevent visual flash or layout shift during hydration.
2. **Sibling placeholder lifecycle:** `<OrdinateChart>` latches whether `ssrSvg` was provided on first render and renders it inside an absolute-positioned sibling `<div>` (`pointer-events: none`) that unmounts once the live chart mounts. Adding or removing `ssrSvg` on later renders never reparents or destroys the live chart.
3. **Direct-child SVG CSS selector:** Exported/SSR SVGs use nested `<svg>` elements for plot clipping. When styling an inline SVG in CSS, target `.chart-host > svg` (not `.chart-host svg`).
4. **Deterministic dates and numbers:** Always pass `locale` and UTC formatting (`timeZone: 'UTC'`) on time axes so server and client render identical labels.

---

## 5. Framework Recipes

### Next.js App Router (React Server Components)

Render SVG on the server inside the RSC, then pass both `options` and `ssrSvg` to a `'use client'` component:

```tsx
// app/dashboard/page.tsx (Server Component)
import { renderToSVG } from '@caelushq/ordinate/server';
import { ClientSalesChart } from './ClientSalesChart';

export default async function DashboardPage() {
  const options = {
    type: 'bar' as const,
    locale: 'en-US',
    labels: ['Jan', 'Feb', 'Mar'],
    data: [120, 210, 185],
    axes: { y: { min: 0 } },
  };
  const ssrSvg = renderToSVG(options, { width: 640, height: 320, background: '#ffffff' });
  return <ClientSalesChart options={options} ssrSvg={ssrSvg} />;
}
```

```tsx
// app/dashboard/ClientSalesChart.tsx (Client Component)
'use client';
import { OrdinateChart, type ChartOptions } from '@caelushq/ordinate/react';

export function ClientSalesChart({ options, ssrSvg }: { options: ChartOptions; ssrSvg: string }) {
  return <OrdinateChart options={options} ssrSvg={ssrSvg} style={{ width: '100%', height: 320 }} />;
}
```

### Remix / React Router

Generate `ssrSvg` inside your `loader` and pass it through `useLoaderData()`:

```tsx
import { useLoaderData } from '@remix-run/react';
import { renderToSVG } from '@caelushq/ordinate/server';
import { OrdinateChart } from '@caelushq/ordinate/react';

export async function loader() {
  const options = { type: 'line' as const, locale: 'en-US', labels: ['A', 'B'], data: [10, 25] };
  return { options, ssrSvg: renderToSVG(options, { width: 600, height: 300 }) };
}

export default function MetricsRoute() {
  const { options, ssrSvg } = useLoaderData<typeof loader>();
  return <OrdinateChart options={options} ssrSvg={ssrSvg} style={{ width: 600, height: 300 }} />;
}
```

### Vite SSR / Node HTTP

Render raw SVG directly for emails, OG images, or SSR HTML endpoints:

```ts
import http from 'node:http';
import { renderToSVG } from '@caelushq/ordinate/server';

http
  .createServer((_req, res) => {
    const svg = renderToSVG(
      { type: 'gauge', data: [{ name: 'Uptime', value: 99.4 }], min: 0, max: 100 },
      { width: 320, height: 240, background: '#ffffff' },
    );
    res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
    res.end(svg);
  })
  .listen(3000);
```

---

## 6. Troubleshooting

- **Chart renders at 0 height:** Ensure the outer container has an explicit CSS height (`style={{ height: 320 }}`) or pass `init={{ height: 320 }}` / `responsive: { aspectRatio: 16 / 9 }`.
- **Zoom, selection, or legend resets unexpectedly on state updates:** Check that `options` is memoized (`useMemo`). Creating a fresh object literal on each render calls `chart.replace(options)`.
- **`chart` is `null` in `useChart` on first render:** Expected during SSR and before mount. Guard imperative calls with `if (!chart) return;` inside `useEffect` or event handlers.
- **React 18/19 `<StrictMode>` double mount:** `<OrdinateChart>` and `useChart` cleanly unsubscribe all listeners and call `chart.dispose()` on effect teardown, verified in CI against both React 18.3.1 and React 19.3.1 in Chromium.
- **Missing font metrics on server:** Pass a custom `measurer` in `ServerRenderOptions` if your axis labels use a font whose width differs sharply from the default approximate measurer.
