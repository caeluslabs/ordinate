# Accessibility

Give readers a concise summary of the trend, a way to inspect individual values and an alternative to interpreting color or geometry alone.

## Describe the result

```ts
import { Chart } from '@caelushq/ordinate';

new Chart('#chart', {
  type: 'bar',
  title: 'Tickets resolved',
  labels: ['Mon', 'Tue', 'Wed'],
  data: [24, 32, 48],
  dataLabels: true,
  aria: {
    description: 'Resolved tickets doubled from 24 on Monday to 48 on Wednesday.',
    keyboard: true,
    dataTable: true,
  },
  animation: { reducedMotion: 'system' },
});
```

The root entry enables accessibility and keyboard navigation by default. Ordinate can generate a description from the data. Update custom summaries alongside changing values. In a modular build register `a11y` from `/components`.

## Keyboard controls

| Key            | Action                                                      |
| -------------- | ----------------------------------------------------------- |
| Tab            | Focus the chart or move between interactive legend controls |
| Arrow keys     | Move between observations                                   |
| Home or End    | Jump to the first or last point                             |
| Enter or Space | Activate a focused mark or toggle a legend item             |
| Escape         | Dismiss the tooltip or clear a selection                    |
| Backspace      | Go up in a drilled hierarchy                                |
| +, − or 0      | Zoom in, zoom out or reset on zoom-enabled charts           |
| Shift + Arrow  | Pan a zoomed chart                                          |

Use stable series IDs and a `dataKey` for pie slices that can change order. Keyboard focus follows the same legend entry when it moves. If the entry is removed, focus moves to a nearby toggle or back to the focusable chart when the legend disappears. Long legend labels can end in an ellipsis on screen. Their buttons keep the full accessible name.

## Data tables

`aria.dataTable` adds a semantic table. Up to 1,000 rows are created eagerly. Larger tables use an expandable disclosure. Opening it builds every row and closing it releases those elements. For large datasets, offer [CSV or JSON](export.md#visible-data) alongside the chart.

## Before publishing

- Tab through the chart, hide a series and verify that focus stays visible.
- Check labels at a narrow width and with enlarged text. Include units in titles and summaries.
- Use labels, different shapes or line patterns alongside color. Check the final palette against its background.
- Test reduced motion and listen to the description and values with a screen reader on the target device.
