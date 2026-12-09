# @caelushq/ordinate

A TypeScript library for interactive charts on the web.

> **Status: 0.x alpha.** Published on npm as [`@caelushq/ordinate`](https://www.npmjs.com/package/@caelushq/ordinate) (`0.1.0`). The public `@caelushq/ordinate` entry exports `Chart`, `OrdinateError`, `defineOptions`, and `token` along with the v0.4 TypeScript contract; lower-level engine helpers live on `@caelushq/ordinate/internal`. See [Status](#status) and [`docs/STATUS.md`](docs/STATUS.md).

## Install

```bash
npm install @caelushq/ordinate
```

## API

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  type: 'bar',
  labels: ['Jan', 'Feb', 'Mar'],
  data: [100, 200, 150],
});
```

### Modular tree-shakable imports

For minimal bundles, import from `@caelushq/ordinate/core` and register only the series, components, and renderers you use via `Chart.use(...)` (the package is `sideEffects: false`):

```ts
import { Chart } from '@caelushq/ordinate/core';
import { bar } from '@caelushq/ordinate/series';
import { canvas } from '@caelushq/ordinate/renderers';

Chart.use([bar, canvas]);
```

`Chart.use` is atomic across registrations and nested plugins. Built-in IDs are reserved across the root, `/core`, and `/all` entries; register the supplied definitions rather than overriding them. Re-registering the same definition is a no-op. A successful plugin is expanded once into shared registrations; chart instances receive those definitions, not repeated plugin installations. Failed installations roll back registry changes, not arbitrary external side effects of plugin code.

Named themes are registered once and then selected by ID:

```ts
import { Chart, type ThemeRegistration } from '@caelushq/ordinate';

const brand: ThemeRegistration = {
  kind: 'theme',
  id: 'brand',
  definition: { tokens: { 'accent-1': '#2563eb' }, palette: ['$accent-1'] },
};
Chart.use(brand);
const chart = new Chart('#chart', { type: 'bar', data: [1, 2, 3], theme: 'brand' });
chart.update({ theme: 'dark' });
```

Named themes extend light, are validated and snapshotted on registration, and cannot
replace the reserved light/dark IDs. A chart-level palette overrides the registered palette.

The contract lives in [`packages/core/src/api`](packages/core/src/api) and is checked by `pnpm typecheck`. The reasoning is in [`docs/`](docs/design/architecture.md).

## Design in one paragraph

Chart types are compositions of marks, coordinates and adjustments, not classes. A composition becomes a renderer-independent scene, which a graphics adapter draws (our own Canvas adapter first) or which is replayed as SVG. Zero runtime dependencies.

## Status

Full, verified status (module details, known gaps, bundle sizes, and prioritized roadmap) lives in [`docs/STATUS.md`](docs/STATUS.md). The public `@caelushq/ordinate` entry exports `Chart`, `OrdinateError`, `defineOptions`, `token`, and the v0.4 contract types; unstable engine building blocks remain on `@caelushq/ordinate/internal`.

- [x] API contract v0.4 (`ordinate-api.d.ts` + `check.ts`) including `OrdinateError` / `ErrorCode`
- [x] Public `@caelushq/ordinate` runtime exports (`Chart`, `OrdinateError`, `defineOptions`, `token`) with strict 3-arg contract typing and ESM/CJS/DTS smoke verification
- [x] End-to-end headless pipeline: normalization, composition model (`bar`, `line`/`area`, `pie`/donut), data engine, `linear`/`band`/`time` scales, box layout, theme tokens, scene compiler, Scene IR + `toSvg` replay + hit testing
- [x] `Chart` controller, microtask scheduler, Canvas 2D adapter, browser host, SVG/raster export
- [x] Interactive tooltip, interactive legend toggling, and pure Scene IR animation reconciler
- [x] Series `states` (`hover`, `selected`, `dimmed`) & `interaction.selection` (`'single' | 'multiple'`)
- [x] Accessibility (`aria` attributes, keyboard traversal, optional `dataTable`) & web-font reload invalidation (`document.fonts.ready`)
- [x] Automated Chromium Playwright smoke suite (`e2e/playground.spec.ts`, CI `browser-smoke` job)
- [x] `0.1.0` npm release ([`@caelushq/ordinate`](https://www.npmjs.com/package/@caelushq/ordinate))
- [x] Amendment A10 modular subpath exports (`/core`, `/series`, `/components`, `/renderers`, `/all`) + `Chart.use`, adaptive line `decimation`, spatial hit-test indexing, and cached interaction pipeline
- [ ] Playground deployment
- [ ] Post-`0.1.0`: additional chart families (`scatter`, etc.), log scale, live SVG renderer (`renderer: 'svg'`), zoom/pan, SSR/React entries (`/server`, `/react`)

## Development

```bash
pnpm install
pnpm test            # unit tests
pnpm typecheck       # includes src/api/check.ts, the API acceptance test
pnpm lint && pnpm format:check
pnpm build && pnpm size && pnpm check:dist
pnpm test:e2e        # Playwright Chromium smoke tests (run `pnpm exec playwright install chromium` once)
pnpm --filter playground dev    # live Chart demos in the browser
```

Requires Node `22.18+` (or `24.11+` LTS; see `.nvmrc`) and pnpm.

## Repository map

```
packages/core/       @caelushq/ordinate (src/adapter, animate, api, chart, compile, data,
                     diagnostics, layout, model, normalize, registry, scales, scene, scheduler,
                     text, theme)
apps/playground/     Vite app: 4 live new Chart() demos with Canvas/SVG toggle and SVG/PNG export
docs/design/         contract, architecture, v0.4 amendments
docs/decisions/      short architecture decision records (ADRs)
scripts/             zero-dependency bundle budget and built-artifact checks
```

## License

MIT
