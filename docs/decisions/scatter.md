# Scatter series

**Status** — accepted

## Context

A5 assigns Scatter its own series type because every observation supplies two independent numeric coordinates. Line series also accept pairs but draw connections, handle gaps and can decimate an ordered sequence. A scatter plot must retain each observation, including repeated X values and overlapping points.

## Decision

1. Accept finite numeric pairs or records with `encode.x` and `encode.y`. Optional `encode.color` groups records by palette color. Both bound axes are linear and use the ordinary numeric domain calculation.
2. Compose one Cartesian point mark. Reuse the center and radius of the existing circle scene node for three outlines. The default circle has a 4 CSS pixel radius. For squares and diamonds, the radius is half the width and height. Canvas and SVG share the polygon paths. The hit index uses their exact outlines before the existing nearest-point fallback.
3. Use series-level `style.shape`, `style.radius` and graphic styles including opacity. Interaction states override graphic styles. Keep size and shape encodings outside this contract.
4. Use item tooltips for a scatter-only plot with any number of series. Explicit axis tooltips group matching X values. Mixed Cartesian charts retain their existing automatic trigger rules.

## Consequences

Point order determines paint order and hit priority at exact overlaps. Keyed records retain identity across updates. Rendering and export scale with the number of observations. A separate decision would be needed to introduce sampling or variable-size points.

## Supersedes

None.
