# Zoom and pan

Use zoom to inspect part of a continuous domain while keeping the original data available. The viewport controls which samples are in view for exports.

## Choose axes

`zoom: true` enables wheel zoom and drag panning on the X axis. Select bound linear, log or time axes. A category axis has no continuous range to zoom.

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart('#chart', {
  type: 'line',
  data: Array.from({ length: 500 }, (_, x) => [x, Math.sin(x / 12)] as const),
  axes: { x: { type: 'linear' } },
  zoom: { axes: ['x'], wheel: true, pan: true, slider: { height: 32 } },
});

chart.on('zoom', ({ ranges, reset }) => console.log(ranges.x, reset));
chart.setZoom({ x: [100, 200] });
```

Use `chart.resetZoom()` to restore the full view. Ranges are limited to the original domain. For time axes, pass Date objects or timestamps. Events report numeric bounds.

## Gestures and slider

Scroll or pinch to zoom. Drag a zoomed view to pan. Double-click to reset. With keyboard focus, use **+** and **−** to zoom, **Shift + Arrow** to pan and **0** to reset.

The slider requires a horizontal continuous zoom axis. Use `slider: true` for the 28 px default. Drag a handle to resize, drag the window to pan or click the track to recenter.

A resize or appearance-only update preserves the view. Replacing the options, other updates and legend toggles reset it. [Appending samples](streaming.md) keeps a zoomed view on the inspected range.

## Linked charts

Mount two containers with IDs `traffic` and `latency`. Give both charts matching time or numeric domains to align their ranges.

```ts
import { Chart, linkCharts } from '@caelushq/ordinate';

function plot(host: string, values: number[]) {
  return new Chart(host, {
    type: 'line',
    data: values.map((value, x) => [x, value] as const),
    axes: { x: { type: 'linear' } },
    zoom: true,
    axisPointer: 'x',
  });
}

const traffic = plot('#traffic', [100, 150, 260, 115, 120]);
const latency = plot('#latency', [42, 58, 91, 33, 39]);
const unlink = linkCharts([traffic, latency], { brush: false });
traffic.setZoom({ x: [1, 3] });
```

`linkCharts` synchronizes matching enabled zoom axes by domain. Axis pointers and brushes follow relative plot positions, even across different chart sizes. All three links default to enabled. Call `unlink()` to disconnect the group. Disposed charts detach automatically.
