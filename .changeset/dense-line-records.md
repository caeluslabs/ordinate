---
'@caelushq/ordinate': patch
---

Speed up preparation of unkeyed line data with two numeric fields. Avoid building full row and key arrays on first hover and scanning every point for a single positional selection. Reduce the renderer bundle by keeping interaction updates in Chart.
