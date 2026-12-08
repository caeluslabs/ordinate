# @caeluslabs/ordinate

A TypeScript library for interactive charts on the web.

> **Status: pre-alpha.** The API is specified and compile-checked, and `Chart` plus the rendering pipeline exist on the unstable `@caeluslabs/ordinate/internal` entry. The public `@caeluslabs/ordinate` entry is currently type-only, and nothing is published to npm yet. See [Status](#status) and [`docs/STATUS.md`](docs/STATUS.md).

## Planned API

```ts
import { Chart } from '@caeluslabs/ordinate';

new Chart('#chart', {
  type: 'bar',
  labels: ['Jan', 'Feb', 'Mar'],
  data: [100, 200, 150],
});
```

The contract lives in [`packages/core/src/api`](packages/core/src/api) and is checked by `pnpm typecheck`. The reasoning is in [`docs/`](docs/design/architecture.md).

## Design in one paragraph

Chart types are compositions of marks, coordinates and adjustments, not classes. A composition becomes a renderer-independent scene, which a graphics adapter draws (our own Canvas adapter first) or which is replayed as SVG. Zero runtime dependencies.

## Status

Full, verified status (module details, known gaps, bundle sizes, and prioritized roadmap) lives in [`docs/STATUS.md`](docs/STATUS.md). The public `@caeluslabs/ordinate` entry is currently **type-only**; unstable runtime exports live on `@caeluslabs/ordinate/internal`.

- [x] API contract v0.4 (`ordinate-api.d.ts` + `check.ts`) including `OrdinateError` / `ErrorCode`
- [x] End-to-end headless pipeline: normalization, composition model (`bar`, `line`/`area`, `pie`/donut), data engine, `linear`/`band`/`time` scales, box layout, theme tokens, scene compiler, Scene IR + `toSvg` replay + hit testing
- [x] `Chart` controller, microtask scheduler, Canvas 2D adapter, browser host, SVG/raster export
- [x] Interactive tooltip, interactive legend toggling, and pure Scene IR animation reconciler
- [x] Series `states` (`hover`, `selected`, `dimmed`) & `interaction.selection` (`'single' | 'multiple'`)
- [x] Accessibility (`aria` attributes, keyboard traversal, optional `dataTable`) & web-font reload invalidation (`document.fonts.ready`)
- [ ] Public `@caeluslabs/ordinate` runtime export (`src/index.ts`), browser smoke suite, and `0.1.0` release
- [ ] Post-`0.1.0`: log scale, live SVG renderer (`renderer: 'svg'`), zoom/pan, SSR/React entries, additional chart families

## Development

```bash
pnpm install
pnpm test            # unit tests
pnpm typecheck       # includes src/api/check.ts, the API acceptance test
pnpm lint && pnpm format:check
pnpm build && pnpm size && pnpm check:dist
pnpm --filter playground dev    # live Chart demos in the browser
```

Requires Node `22.18+` (or `24.11+` LTS; see `.nvmrc`) and pnpm.

## Repository map

```
packages/core/       @caeluslabs/ordinate (src/adapter, animate, api, chart, compile, data,
                     diagnostics, layout, model, normalize, registry, scales, scene, scheduler,
                     text, theme)
apps/playground/     Vite app: 4 live new Chart() demos with Canvas/SVG toggle and SVG/PNG export
docs/design/         contract, architecture, v0.4 amendments
docs/decisions/      short architecture decision records (ADRs)
scripts/             zero-dependency bundle budget and built-artifact checks
```

## License

MIT
