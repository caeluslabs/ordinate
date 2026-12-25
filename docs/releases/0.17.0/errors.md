# Errors and troubleshooting

Inspect an `OrdinateError` by code. Its optional `path` identifies the field to fix, such as `series[0].encode.y`. Keep the message for diagnostic context.

## Handle a failure

```ts
import { Chart, OrdinateError } from '@caelushq/ordinate';

const chart = new Chart('#chart', { type: 'bar', data: [2, 4, 8] });
chart.on('error', ({ error }) => console.error(error));

function setMaximum(max: number) {
  try {
    chart.update({ axes: { y: { min: 0, max } } });
  } catch (error) {
    if (!(error instanceof OrdinateError)) throw error;
    console.error(error.code, error.path, error.message);
  }
}
```

Try `setMaximum(-1)`. The maximum is below zero, so the update fails and the previous options remain in place. Handle initialization and asynchronous exports at their call sites too.

## Error codes

| Code              | First check                                                                                              |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| `invalid-option`  | Check the option path, accepted values, tuple order and array lengths. Move grid settings under an axis. |
| `unknown-type`    | Check the spelling of the series type and its registration.                                              |
| `unknown-field`   | Match each encoded field to a record key, including case.                                                |
| `duplicate-id`    | Look for repeated series IDs, row keys, annotation IDs or conflicting registrations.                     |
| `invalid-binding` | Make sure a referenced axis exists and supports the series and channel.                                  |
| `unsupported`     | Verify the feature and format are available in this build and compatible with the chart family.          |
| `not-rendered`    | Wait for mount and a successful render before accessing output.                                          |
| `disposed`        | Drop stale refs and create a fresh instance when remounting.                                             |
| `render-failed`   | Inspect the underlying error, drawing context and requested encoder.                                     |

## Common symptoms

**The plot is empty.** Check that the selector resolves when the constructor runs. Give the host a nonzero height. After showing a hidden tab, call `resize()`. Check hidden legend items and the visible zoom range.

**Updates lose the current view.** Use `update()` for partial changes. `replace()` resets transient state. In React, keep the options reference stable while making imperative updates.

**An import works but the chart fails.** With `/core`, register each series, renderer and required component using [Chart.use](installation.md#modular-imports). Maps and WebGL require explicit registration even with the root entry. Check the installed package version against the docs.

**A downloaded file has fewer rows than the source.** [Data exports](export.md#visible-data) reflect visible marks. Hidden items, missing readings, expired samples and points outside the visible domain are excluded.
