# Styling and themes

Use a palette for the whole chart, a series color for one measure and a style object to control how each mark is drawn.

## Themes and colors

Choose `theme: 'light'` or `'dark'`, supply an inline theme or register a named theme. Named themes extend light. A chart-level `palette` overrides the theme palette. Colors repeat in order.

```ts
import { Chart, token, type ThemeRegistration } from '@caelushq/ordinate';

const ocean: ThemeRegistration = {
  kind: 'theme',
  id: 'ocean',
  definition: {
    tokens: { 'accent-1': '#176dc2', 'accent-2': '#028371' },
    palette: ['$accent-1', '$accent-2'],
  },
};
Chart.use(ocean);

new Chart('#chart', {
  theme: 'ocean',
  type: 'line',
  data: [12, 30, 18, 45],
  style: { strokeWidth: 3 },
  area: { style: { fill: token('accent-1', 0.15) } },
});
```

Available tokens are `accent-1`, `accent-2`, `text`, `background` and `border`. The `token` helper accepts opacity from 0 to 1. For example, `token('text', 0.6)` produces `'$text/60'`. Register custom IDs before using them. The two built-in names are reserved.

## Series styles

Shared drawing properties include `stroke`, `strokeWidth`, `lineDash`, `opacity` and, for filled marks, `fill`. Put a line’s fill in `area.style`. Use `borderRadius` for bars and pie slices. Set `shape` and `radius` for scatter points. Lengths here are CSS pixels.

For record-based lines, `encode.color` assigns each segment the color of its ending observation. This preserves a single connected path through status changes. Provide multiple series for separate lines.

## Labels and legends

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  type: 'pie',
  innerRadius: '55%',
  data: [
    { name: 'Web', value: 57 },
    { name: 'App', value: 43 },
  ],
  dataLabels: {
    position: 'inside',
    show: 'both',
    style: { fontSize: 13, fontWeight: 600, color: '$text', background: '$background' },
  },
  legend: { position: 'bottom', interactive: true },
});
```

Bar, line, scatter and pie series accept `dataLabels: true` or an object. Choose `auto`, `top`, `inside` or `outside` placement. Set `show` to `value`, `percent` or `both` and supply a [format](axes.md#dates-and-formatting) for values. Percentages use the visible pie total, category stack total or series total. Colliding labels can be skipped.

Legends default to automatic visibility at the top. Set `legend: false` to hide one. Use `interactive: false` to keep a fixed comparison. Static color scales, such as maps, have no toggles.

## Animation

The root entry defaults to 400 ms and `cubicOut` easing outside streams. Override `enter`, `update` and `exit` with individual durations, delays and easing. `stagger` delays consecutive entering marks in milliseconds.

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  type: 'bar',
  data: [4, 8, 6],
  animation: {
    enter: { duration: 320, easing: 'cubicOut' },
    update: { duration: 160, easing: 'quadInOut' },
    exit: { duration: 100 },
    stagger: 20,
    reducedMotion: 'system',
  },
});
```

Use `animation: false` to draw immediately. Keep the default `reducedMotion: 'system'` to honor user preferences. Modular builds require [animate registration](installation.md#modular-imports) for transitions.
