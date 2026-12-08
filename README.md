# ordinate

A TypeScript library for interactive charts on the web.

> **Status: pre-alpha.** The API is specified and compile-checked, and `Chart` plus the rendering pipeline exist on the unstable `ordinate/internal` entry. The public `ordinate` entry is currently type-only, and nothing is published to npm yet. See [Status](#status) and [`docs/STATUS.md`](docs/STATUS.md).

## Planned API

```ts
import { Chart } from 'ordinate';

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

Full, verified status lives in [`docs/STATUS.md`](docs/STATUS.md) (the public `ordinate` entry is currently **type-only**; runtime exports live on unstable `ordinate/internal`).

- [x] API contract v0.4 with compile-time acceptance tests
- [x] Composition model and the bar, line and pie recipes
- [x] Scene IR (including per-corner rounded rects and rotated text), SVG replay, hit testing
- [x] Canvas adapter with pixel-density scaling, browser host, and SVG/raster export
- [x] Linear, category/band, and time scales with nice ticks and domains
- [x] Registry (instance-based; not yet wired to `Chart.use`), diagnostics with "did you mean", text measurement
- [x] Option validation and normalization
- [x] Data engine (`sort`, `bin`, `normalize`, `cumulative`, axis inference, hidden-series rescaling)
- [x] Layout engine (box layout, rotated vertical axis title positions, legend hit-testing)
- [x] `Chart` class, scheduler, theme tokens, and scene compiler (`bar`, `line`/`area`, `pie`/donut) in `ordinate/internal`
- [x] Interactive tooltip (pure resolver tested headlessly; DOM overlay untested in automated browser suite)
- [x] Interactive legend toggling for series and pie slices
- [x] Scene IR reconciler and animator (7 easings, per-phase timing, stagger, reduced motion)
- [ ] Series `states` (`hover`, `selected`, `dimmed`) & `interaction.selection`
- [ ] Accessibility (`aria`) & automatic web-font reload invalidation (`document.fonts.ready`)
- [ ] Public `ordinate` runtime export (`src/index.ts`), playground deployment, and `0.1.0` release
- [ ] Log scale, live SVG renderer (`renderer: 'svg'`), zoom/pan, SSR/React entries, additional chart families

## Development

```bash
pnpm install
pnpm test            # unit tests
pnpm typecheck       # includes src/api/check.ts, the API acceptance test
pnpm lint && pnpm format:check
pnpm build && pnpm size
pnpm --filter playground dev    # see scenes drawn by the Canvas adapter
```

Requires Node 22+ and pnpm.

## Repository map

```
packages/core/       the library (src/api, model, scene, adapter, scales, text, registry, diagnostics)
apps/playground/     Vite app: hand-built scenes drawn on Canvas, replayed as SVG, exported as PNG
docs/design/         contract, architecture, v0.4 amendments
docs/decisions/      short decision records
```

## License

MIT
