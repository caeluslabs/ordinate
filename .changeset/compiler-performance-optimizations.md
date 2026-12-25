---
"@caelushq/ordinate": patch
---

Optimize six series compiler hot paths uncovered during pre-release all-family profiling: squared-distance pruning and tangent reachability in circle packing (`pack`), zero-`Math.hypot` force repulsion (`network`), separable bounded 2D Gaussian KDE evaluation (`contour`), allocation-free UTC month/day formatting replacing per-call `toLocaleDateString` (`timeline`, `gantt`), two-pointer `6σ` sliding window in 1D Gaussian KDE (`violin`, `density`), and `O(n·m)` prefix sum for the wiggle baseline (`streamgraph`).
