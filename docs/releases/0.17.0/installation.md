# Package setup

Start with the root entry for a browser application. Use the modular entry when you know which features you need and want your bundler to remove the rest.

## Package entries

```sh
npm install @caelushq/ordinate
```

Append a subpath to `@caelushq/ordinate`. The package ships ES modules, CommonJS and TypeScript declarations. React is an optional peer for the React entry.

| Import         | What it provides                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Root or `/all` | `Chart` with 40 built-in series, Canvas, SVG and built-in components, plus `defineOptions`, `token`, `linkCharts` and `OrdinateError` |
| `/core`        | The same public signatures with explicit registration                                                                                 |
| `/series`      | Individual built-in series, named by their exact type                                                                                 |
| `/components`  | Interaction, animation, streaming and accessibility registrations                                                                     |
| `/renderers`   | `canvas` and `svg`                                                                                                                    |
| `/geo`         | Optional `map` series for GeoJSON regions                                                                                             |
| `/webgl`       | Optional `webgl` renderer for dense scatter plots                                                                                     |
| `/react`       | [React component and hook](react.md)                                                                                                  |
| `/server`      | [Server-side SVG and scene compilation](server.md)                                                                                    |
| `/internal`    | Unstable engine internals. Avoid in application code.                                                                                 |

## Modular imports

Register features once, before creating charts. Importing a registration alone has no effect. This example includes keyboard navigation, tooltips and a single series type.

```ts
import { Chart } from '@caelushq/ordinate/core';
import { bar } from '@caelushq/ordinate/series';
import { canvas } from '@caelushq/ordinate/renderers';
import { a11y, tooltip } from '@caelushq/ordinate/components';

Chart.use([bar, canvas, a11y, tooltip]);

new Chart('#chart', {
  type: 'bar',
  labels: ['Mon', 'Tue', 'Wed'],
  data: [12, 26, 18],
  aria: { keyboard: true },
  tooltip: true,
});
```

| Feature                              | Registration with `/core`                                                                                            |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Rendering                            | `canvas` for the default renderer, `svg` for live SVG or SVG export. Register both for Canvas with vector downloads. |
| Transitions                          | `animate` for `animation: true` or an options object. Without it the modular chart draws immediately.                |
| Overlays                             | `tooltip` for tooltips and `a11y` for the `aria` option                                                              |
| Inspection                           | `axisPointer` and `brush` for their respective options                                                               |
| Navigation and live data             | `zoom` for gestures and the slider, `stream` for bounded appends                                                     |
| Axes, legend, titles and annotations | Included in core. Their registration descriptors are optional.                                                       |

`Chart.use()` accepts a single registration or a batch. Registering the same definition again is safe. Built-in IDs are reserved. A failed batch rolls back registry changes. Use one copy of the package so registrations reach the intended chart class.

## Without a bundler

From a repository checkout, run `pnpm install` and `pnpm build:standalone`. Copy `dist/standalone/ordinate.min.js` and its license to your site. Serve the page and module over HTTP.

```html
<div id="chart" style="height: 320px"></div>
<script type="module">
  import { Chart } from './ordinate.min.js';
  new Chart('#chart', { type: 'line', data: [4, 9, 7, 12] });
</script>
```

The standalone module uses the root entry. Use the package subpaths for optional [WebGL](renderers.md#webgl) or [maps](charts.md#map).
