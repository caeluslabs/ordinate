---
'@caelushq/ordinate': patch
---

Decouple markerless line hit testing from optional tooltip component registration by moving full-resolution point-anchor indexing into core hit testing (`createPointHitIndex` / `findNearestPointHit`).
