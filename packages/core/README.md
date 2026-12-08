# @caeluslabs/ordinate

A zero-dependency TypeScript library for interactive charts on the web.

> **Status: pre-alpha.** Exports `Chart`, `OrdinateError`, `defineOptions`, `token`, and the v0.4 TypeScript contract from `@caeluslabs/ordinate` (not yet published to npm). Unstable engine internals live on `@caeluslabs/ordinate/internal`.

## Usage

```ts
import { Chart } from '@caeluslabs/ordinate';

new Chart('#chart', {
  type: 'bar',
  labels: ['Jan', 'Feb', 'Mar'],
  data: [100, 200, 150],
});
```

## Documentation

See the [repository README](https://github.com/caeluslabs/ordinate#readme) and [`docs/STATUS.md`](https://github.com/caeluslabs/ordinate/blob/main/docs/STATUS.md) for current implementation status, architecture, and design records.

## License

MIT
