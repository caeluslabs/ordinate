# Chart options

Pass chart content and behavior to the second argument of `new Chart`. Keep renderer, pixel ratio and fixed dimensions in the [third argument](chart.md#constructor).

## Structure

| Field     | Meaning                                                                                    |
| --------- | ------------------------------------------------------------------------------------------ |
| `type`    | One series in shorthand form. Pair with local `data` and series settings.                  |
| `series`  | Nonempty array for one or more series. Omit top-level `type`.                              |
| `data`    | Series-specific input in shorthand. In the full form, an optional shared array of records. |
| `labels`  | Aligned categories for positional values. Required for radar and heatmap.                  |
| `dataKey` | Stable field on records. Each value must be a unique string or finite number.              |

See [data and series](data.md) for examples. The [chart catalog](charts.md) lists individual data shapes and family-specific settings.

## Layout and appearance

| Option              | Meaning                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `title`, `subtitle` | Text or `{ text, align }`. Align left, center or right. Defaults to left.                                              |
| `locale`            | Locale tag used for formatting, such as `'en-GB'`.                                                                     |
| `axes`              | Map of axis IDs to `type`, `position`, `title`, `min`, `max`, `format` and `grid`. See [scales](axes.md).              |
| `annotations`       | Line array with unique `id`, `type: 'line'`, `axis`, numeric `value` and optional `label`.                             |
| `radar`             | Positive `max` and boolean `grid` for a radar chart.                                                                   |
| `legend`            | Boolean, `'auto'` or `{ enabled, position, interactive }`. Position can be top, bottom, left or right where supported. |
| `responsive`        | On by default. Set `false` for manual sizing or provide `aspectRatio` and `minHeight`.                                 |
| `theme`, `palette`  | Theme ID or inline tokens, palette and background. Chart palette overrides theme colors.                               |
| `animation`         | Boolean or [transition settings](styling.md#animation) with milliseconds, easing and reduced motion.                   |

## Interaction and access

| Option        | Meaning                                                                                                                                       |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `tooltip`     | Boolean or `{ enabled, trigger, formatter }`. Automatic trigger by default.                                                                   |
| `interaction` | `hover` defaults to true. `selection` accepts `none`, `single` or `multiple`.                                                                 |
| `axisPointer` | Cartesian guide in `x`, `y` or `cross` mode.                                                                                                  |
| `brush`       | Cartesian selection along `x`, `y` or `xy`. See [brushing](interactions.md#crosshairs-and-brushing).                                          |
| `zoom`        | Boolean or `{ axes, wheel, pan, slider }`. [Zoom](zoom.md) is off by default.                                                                 |
| `stream`      | `{ maxPoints }` enables [bounded appends](streaming.md).                                                                                      |
| `aria`        | Boolean or `{ description, keyboard, dataTable }`. [Keyboard access](accessibility.md) is on and tables are off by default in the root entry. |

## Series fields

| Field                       | Meaning                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `id`, `name`                | Unique string identity for updates and event selectors, and a human-readable display name.              |
| `data`, `dataKey`, `encode` | Local data, optional row identity and field mappings for supported record series.                       |
| `axis`                      | Bind physical channels by axis ID, such as `{ y: 'margin' }`.                                           |
| `color`, `style`            | Series color and family-specific mark styles where supported.                                           |
| `states`                    | Partial styles for `hover`, `selected` and `dimmed`. State properties can be narrower than base styles. |
| `dataLabels`                | Boolean or `{ position, show, format, style }` on bar, line, scatter and pie.                           |
| `stack`, `stackMode`        | Group ID and `normal` or `percent` adjustment on bar and line.                                          |
| `drilldown`, `draggable`    | Enable branch navigation on treemap or sunburst, or node dragging on Sankey, respectively.              |

Put series fields directly beside `type`. For example, an area chart uses `type: 'line'` and `area: true`, a donut uses `type: 'pie'` and `innerRadius`, and a bubble chart uses `type: 'scatter'` and `encode.size`.
