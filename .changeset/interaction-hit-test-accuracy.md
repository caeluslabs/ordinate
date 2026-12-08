---
'@caelushq/ordinate': patch
---

Preserve hit-test accuracy for interaction-modified geometry (expanded/shrunk point markers, rounded bar corners, and transient markers) via an incremental paint-order-preserving overlay in `linkHitTestScene` without rebuilding the base spatial grid.

Preserve stable datum keys, retain hover across hover-induced rounded corners without expanding click targets, and defer target-position markerless selection overlays until animation settles.
