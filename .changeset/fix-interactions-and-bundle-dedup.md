---
"@caelushq/ordinate": patch
---

Fix interaction bugs (pointer capture on slider/Sankey drags, continuous zoom-slider dragging, clicks on draggable Sankey nodes, reversed Sankey link hover, legend-toggle zoom sync on linked charts, zoom-slider sparkline visibility and OHLC/range encoding fallback), harden validation/rendering (patch `remove` type check, unique bullet names, parallel `lineDash`, narrow drilldown breadcrumb truncation, stroke-only canvas text), and deduplicate shared series helpers to reduce bundle sizes.
