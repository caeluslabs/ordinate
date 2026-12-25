# Exporting

Use `chart.export()` to capture the current view. It waits for pending updates and returns a promise. Choose an image for visual fidelity or a data format for analysis.

## Formats

| Format             | Result                 | Options                                       |
| ------------------ | ---------------------- | --------------------------------------------- |
| `'svg'`            | SVG string             | `background`, `fullResolution`                |
| `'png'`            | Image Blob             | `scale`, `background`, `fullResolution`       |
| `'jpeg'`, `'webp'` | Image Blob             | Raster options plus `quality` between 0 and 1 |
| `'csv'`            | Text with a header     | No options                                    |
| `'json'`           | JSON array as a string | No options                                    |

Image exports use the target scene during transitions. Data labels appear in the image. Transient pointers and brushes stay out. `fullResolution: true` bypasses line simplification within the current viewport. A positive `scale` multiplies raster dimensions and defaults to 1.

## Download an image

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart('#chart', { type: 'bar', data: [30, 54, 42] });

async function download() {
  const blob = await chart.export('png', { scale: 2, background: '#ffffff' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'orders.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.querySelector('#download')?.addEventListener('click', download);
```

Add a button with ID `download` beside the container. Handle rejected promises if an encoder is unavailable. For modular Canvas charts, register `svg` as well to export SVG. For reports without a browser use [server rendering](server.md).

## Visible data

```ts
import { Chart } from '@caelushq/ordinate';

const chart = new Chart('#chart', {
  type: 'line',
  id: 'orders',
  data: [8, null, 12],
});
const rows = JSON.parse(await chart.export('json'));
const csv = await chart.export('csv');
```

Here the missing observation has no mark, so the export contains two rows. Each row has `seriesId`, `seriesName`, `dataIndex`, `key`, `value` and applicable encoded channels. A name channel becomes `label`. Dates use ISO strings.

Hidden items, expired samples, unrelated record fields and anchors outside the plot are excluded. Visible samples omitted by line decimation are included. Brushing leaves the row set unchanged. Sankey exports node totals. Hexbin and contour return aggregated bins and levels.

CSV quotes special fields and prefixes formula-like strings with an apostrophe. An empty view produces a header alone or `[]` for JSON.
