---
'@caelushq/ordinate': patch
---

Optimize `@caelushq/ordinate/webgl` dense scatter rendering to hit 60 FPS on the 100k-point benchmark (7.8 ms submit / 15.6 ms update / 16.3 ms frame interval p50) via 16-byte packed vertex attributes, persistent `gl.bufferSubData` reuse, inline color/opacity caching, fragment `discard`, and adaptive opaque stamp-grid deduplication for dense runs (`>= 1024` marks).
