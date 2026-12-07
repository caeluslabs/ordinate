# ordinate

A TypeScript library for interactive charts on the web.

> **Status: pre-alpha.** The API is specified and compile-checked, and the rendering engine's building blocks exist. There is no `Chart` class yet, so nothing is installable. See [Status](#status).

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

- [x] API contract v0.4 with compile-time acceptance tests
- [x] Composition model and the bar, line and pie recipes
- [x] Scene IR, SVG replay, hit testing
- [x] Canvas adapter with pixel-density scaling and export
- [x] Linear scale, nice ticks and domains
- [x] Registry, diagnostics with "did you mean", text measurement
- [x] Option validation and normalization
- [x] Data engine, category/band and time scales
- [x] Layout engine
- [x] `Chart` class, scheduler, theme tokens, and scene compiler (line, area, bar, pie) in `ordinate/internal`
- [ ] Tooltip, animation reconciler, public `ordinate` runtime export (`0.1.0`)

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
