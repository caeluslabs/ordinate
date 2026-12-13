# @caelushq/ordinate

A zero-dependency TypeScript library for interactive charts on the web.

> **Status: 0.x alpha.** Exports `Chart`, `OrdinateError`, `defineOptions`, `token`, and the v0.4 TypeScript contract from `@caelushq/ordinate`. Unstable engine internals live on `@caelushq/ordinate/internal`.

## Install

```bash
npm install @caelushq/ordinate
```

## Usage

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  type: 'bar',
  labels: ['Jan', 'Feb', 'Mar'],
  data: [100, 200, 150],
});
```

### Scatter plots

Each point supplies a numeric X and Y. Use pairs for independent observations, including repeated X values.

```ts
new Chart('#chart', {
  type: 'scatter',
  data: [
    [1, 48],
    [2, 51],
    [2, 64],
    [4, 72],
    [5, 70],
  ],
  axes: { x: { title: 'Practice (hours)' }, y: { title: 'Score' } },
  style: { shape: 'circle', radius: 5, opacity: 0.8 },
  interaction: { selection: 'multiple' },
});
```

Both axes are linear. The default marker is a circle with a 4 px radius. Set `style.shape` to `'square'` or `'diamond'` for other outlines. The radius is half the marker width. Add several `type: 'scatter'` series to compare datasets. Hover shows one observation by default. Use `tooltip: { trigger: 'axis' }` to compare observations at the same X value.

For record data, set `encode: { x: 'hours', y: 'score', color: 'class' }` to map field names. The optional color field assigns palette colors by category. Set `dataKey` to a unique field to preserve selections when rows move. Modular users can import `scatter` from `@caelushq/ordinate/series` and register it with `Chart.use([scatter, canvas])`.

### Modular subpath imports

For minimal bundles (`sideEffects: false`), register only what you use via `@caelushq/ordinate/core` + `Chart.use(...)`:

```ts
import { Chart } from '@caelushq/ordinate/core';
import { bar } from '@caelushq/ordinate/series';
import { canvas } from '@caelushq/ordinate/renderers';

Chart.use([bar, canvas]);
```

`Chart.use` is atomic across registrations and nested plugins. Built-in IDs are reserved across the root, `/core`, and `/all` entries; register the supplied definitions rather than overriding them. Re-registering the same definition is a no-op. A successful plugin is expanded once into shared registrations; chart instances receive those definitions, not repeated plugin installations. Failed installations roll back registry changes, not arbitrary external side effects of plugin code.

## Documentation

See the [repository README](https://github.com/caeluslabs/ordinate#readme) and [`docs/STATUS.md`](https://github.com/caeluslabs/ordinate/blob/main/docs/STATUS.md) for current implementation status, architecture, and design records.

## License

MIT
