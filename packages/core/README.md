# @caeluslabs/ordinate

A zero-dependency TypeScript library for interactive charts on the web.

> **Status: pre-alpha.** The public `@caeluslabs/ordinate` entry is currently type-only. Experimental runtime exports live on the unstable `@caeluslabs/ordinate/internal` subpath until `0.1.0`.

## Planned API (`0.1.0`)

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
