# Benchmarks & Baselines

Reproducible CPU/memory, browser rendering and bundle-size benchmarks for `@caelushq/ordinate`. Headless workloads use built ESM (`packages/core/dist/internal.js`); the browser performance workload uses the built public entry. See [STATUS.md](STATUS.md) for dated size measurements and [TESTING.md](TESTING.md) for the separate deterministic visual gate.

## 0.17.2 Linux CI review (2026-12-29)

The [next matching main run at `5be3b52`](https://github.com/caeluslabs/ordinate/actions/runs/52539541517) used the same AMD EPYC 9V74, Linux x64, Node 22.24.0 and Chromium 161.0.8219.4 as 0.17.1. Wheel zoom on a 100k-point line measured 1.8 ms at p50 and 8.4 ms at p95, down from 13.4 ms at p95. The warning did not repeat. The [0.17.2 release run at `28585c4`](https://github.com/caeluslabs/ordinate/actions/runs/52540956965) measured 1.9 ms at p50 and 11.5 ms at p95 on an Intel Xeon Platinum 8573C. Compare that measurement only with other Intel runs on the same toolchain. Neither line workload recorded a long task.

## 0.17.1 Linux CI review (2026-12-27)

The [main workflow for `d39a93e`](https://github.com/caeluslabs/ordinate/actions/runs/52148067170) ran on Linux x64, AMD EPYC 9V74, Node 22.24.0 and Chromium 161.0.8219.4. Four earlier runs matched that environment (`b4c14a8`, `82ed009`, `209230a`, `1283eb3`). The 0.17.0 release ran on an Intel host and is excluded from the timing comparison.

| Workload in milliseconds      | Prior median | 0.17.1 |
| ----------------------------- | -----------: | -----: |
| 1M line initial commit, p50   |        49.75 |   49.0 |
| 1M line resize, p50           |        51.90 |   45.5 |
| 1M line replacement, p50      |        48.90 |   45.5 |
| Streaming commit, p95         |         1.85 |    1.8 |
| Streaming frame interval, p95 |        16.70 |   16.7 |
| 100k line wheel zoom, p95     |         7.30 |   13.4 |
| 100k line drag pan, p95       |         0.85 |    1.4 |
| 10k scatter wheel zoom, p95   |         5.35 |    5.4 |

Line wheel zoom triggered the only timing warning. Its median was 1.5 ms. The benchmark measures 20 wheel events, so the second slowest sample determines p95. Track the next matching Linux run before attributing the increase to a code change. The 1M workload recorded ten long tasks (51–79 ms) across five trials. Streaming delivered 50,000 points over 300 frames at 9,977 points/s with no dropped frames or long tasks. The 600,000-point soak recorded 16 B of backing-store drift with no DOM or listener drift and no retained evicted records, disposed objects or cycle objects.

The minified gzip root and core-only fixtures measured 116,886 B and 40,412 B respectively. Both matched the preceding build (`1e71152`) on the same platform, Node and esbuild versions.

### Local repeat on December 29

On the same `d39a93e` checkout, three separate Chromium runs on macOS arm64 (Apple M4, Node 22.23.5, Chromium 161.0.8219.4) measured 100k line wheel zoom p95 at 2.5, 2.6 and 2.5 ms. All three reported zero leaked listeners. The 1M initial, resize and replacement medians were 16.6, 12.5 and 15.7 ms with no long tasks. The five-second stream delivered 50,000 points at 9,994 points/s with zero dropped frames, 1.1 ms p95 commits and 16.8 ms p95 frame intervals. These local runs exercise the same workloads on different hardware. They cannot resolve the Linux timing warning.

## 0.17.0 Linux CI baseline (2026-12-26)

Captured from `Browser performance` workflow run [`51994841631`](https://github.com/caeluslabs/ordinate/actions/runs/51994841631) on commit `239fe14` (`linux/x64`, `Intel Xeon Platinum 8573C`, Node `v22.24.0`, Chromium `161.0.8219.4`, esbuild `0.28.2`, DPR 2):

- **Headless 1M & reconcile:** prepare records `37.168 ms`, compile line `47.085 ms`, 20k reordered marks `10.248 ms`.
- **Chromium 1M stress (`p50 / p95` commit ms):**
  - `1k`: initial `2.1 / 5.5`, hover `1.1 / 1.4`, selection `0.4 / 0.5`, resize `2.3 / 3.0`, replacement `1.6 / 2.3`, theme `0.5 / 0.9`, `0` long tasks.
  - `10k`: initial `2.8 / 4.7`, hover `1.0 / 1.1`, selection `0.4 / 0.5`, resize `2.8 / 6.6`, replacement `2.7 / 4.9`, theme `0.5 / 0.7`, `0` long tasks.
  - `100k`: initial `7.1 / 17.1`, hover `0.9 / 1.1`, selection `0.4 / 0.5`, resize `8.2 / 28.8`, replacement `7.7 / 14.4`, theme `0.7 / 0.9`, `1` long task (`52 ms`).
  - `1M`: initial `53.4 / 96.1` (sync `12.6 ms`), hover `0.9 / 1.5`, selection `0.4 / 0.7`, resize `57.2 / 66.8`, replacement `52.9 / 61.4`, theme `0.6 / 0.7`, mounted heap `86.23 MiB`, backing `40.35 MiB`.
- **Streaming (5 s, 50,000 pts, 300 frames):** `9,965 pts/sec`, `0` dropped frames, `0` long tasks, append `0.0 / 0.1 ms` (max `0.7`), commit `1.3 / 2.2 ms` (max `4.6`), frame interval `16.7 / 16.8 ms` (max `16.8`). Note: `meets10kSustained: false` reflects wall-clock timer pacing (`9,965` vs `10,000`).
- **Streaming memory soak (600,000 pts, `maxPoints: 10,000`):** heap drift `+122,308 B`, backing drift `+16 B`, `0` DOM/listener drift, `0` retained evicted/disposed/cycle objects.
- **Zoom & pan:** `line-linear-100000` wheel `2.0 / 8.6 ms` (`500 FPS`, `0` long tasks), drag pan `0.4 / 1.0 ms` (`2,500 FPS`); `scatter-xy-10000` wheel `1.8 / 8.8 ms` (`555.6 FPS`, `1` long task), drag pan `0.4 / 0.8 ms` (`2,500 FPS`); `0` leaked listeners.
- **Linux minified consumer bundles (gzip):** `root` `116,831 B`, `coreOnly` `40,360 B`, `canvasOnly` `42,957 B`, `series-bar` `45,205 B`, `series-line` `48,183 B`, `series-sankey` `45,815 B`. The `+393 B` `series-sankey` delta is expected from decoupling Sankey link hit-testing and hover highlighting off `core` onto `sankeySeriesCompiler`, which shrank `coreOnly` and the other 39 series.

## Pre-release performance and memory audit (v1.0.0-rc.1 prep)

Measured December 25, 2026 on Apple M4 (16 GiB RAM), macOS arm64, Node v22.23.5, Chromium 161.0.8219.4, and esbuild 0.28.2 against built ESM (`packages/core/dist/`).

### Compiler hot-path optimizations (before vs after)

Six series compiler hotspots uncovered by profiling all 41 chart types were optimized with zero runtime dependencies and zero visual regressions:

| Workload           | Before (ms) | After p50 / p95 (ms) | Speedup | Optimization                                                                                             |
| ------------------ | ----------: | -------------------: | ------: | -------------------------------------------------------------------------------------------------------- |
| `pack-wide-80`     |       37.62 |        0.917 / 0.999 |   41.0× | Tangent reachability guard, distance-first prune, squared-distance overlap check, zero inner allocations |
| `timeline-500`     |       12.27 |        0.699 / 1.229 |   17.6× | Allocation-free `formatUtcMonthDay` replacing per-call `toLocaleDateString`                              |
| `network-300n`     |       92.60 |      10.047 / 10.372 |    9.2× | Zero-`Math.hypot` force repulsion (`k² / dist²`) and hoisted inner accumulators                          |
| `network-100n`     |       11.43 |        1.425 / 1.915 |    8.0× | Same as above                                                                                            |
| `contour-10k`      |       39.48 |        7.516 / 7.668 |    5.3× | Separable 1D Gaussian outer-product evaluation bounded to `5.66σ`                                        |
| `contour-2k`       |       12.79 |        4.711 / 5.137 |    2.7× | Same as above                                                                                            |
| `density-20k`      |        7.25 |        4.505 / 5.248 |    1.6× | Two-pointer `6σ` sliding window over sorted sample in `gaussianKde`                                      |
| `gantt-200`        |        1.25 |        0.869 / 1.217 |    1.4× | Allocation-free `formatUtcMonthDay` replacing per-call `toLocaleDateString`                              |
| `violin-10x2k`     |        4.53 |        3.593 / 3.933 |    1.3× | Two-pointer `6σ` sliding window over sorted sample in `gaussianKde`                                      |
| `streamgraph-5x2k` |       12.44 |      12.528 / 17.918 |    1.0× | `O(n·m)` prefix sum in Byron-Wattenberg wiggle baseline (removes quadratic loop in `m`)                  |

### Extended all-families headless benchmark (`node scripts/bench-series.mjs --all-families`)

Representative compile timings (`p50 / p95` ms, end-to-end `normalize + prepare + layout + compile`):

| Family workload     | Total p50 / p95 | Compile p50 / p95 | Anchors |
| ------------------- | --------------: | ----------------: | ------: |
| `treemap-5x3`       |   0.335 / 0.626 |     0.117 / 0.321 |     125 |
| `treemap-10x3`      |   0.955 / 2.573 |     0.644 / 1.036 |   1,000 |
| `sunburst-5x3`      |   0.203 / 0.217 |     0.179 / 0.196 |     155 |
| `icicle-5x3`        |   0.122 / 0.187 |     0.093 / 0.159 |     156 |
| `tree-5x3`          |   0.261 / 0.688 |     0.234 / 0.274 |     156 |
| `pack-5x3`          |   0.263 / 0.288 |     0.232 / 0.259 |     156 |
| `sankey-5x15`       |   0.201 / 0.217 |     0.127 / 0.137 |      75 |
| `chord-25`          |   0.588 / 1.090 |     0.526 / 1.034 |      25 |
| `hexbin-10k`        |   2.891 / 6.122 |     1.569 / 5.649 |     556 |
| `parallel-2kx6`     |   2.655 / 4.394 |     1.441 / 2.953 |   2,000 |
| `calendar-365`      |   0.363 / 0.423 |     0.203 / 0.244 |     365 |
| `marimekko-50x5`    |   0.208 / 0.694 |     0.124 / 0.610 |     250 |
| `waffle-10`         |   0.052 / 0.062 |     0.037 / 0.046 |      10 |
| `funnel-50`         |   0.069 / 0.084 |     0.053 / 0.065 |      50 |
| `bullet-50`         |   0.105 / 0.243 |     0.072 / 0.209 |      50 |
| `dumbbell-500`      |   0.640 / 1.755 |     0.465 / 0.524 |     500 |
| `errorBar-1k`       |   1.315 / 3.924 |     0.997 / 3.575 |   1,000 |
| `polarBar-50`       |   0.074 / 0.086 |     0.055 / 0.066 |      50 |
| `radialBar-30`      |   0.047 / 0.057 |     0.029 / 0.039 |      30 |
| `ohlc-10k`          | 11.115 / 19.803 |    8.787 / 16.601 |  10,000 |
| `venn-3sets`        |   0.060 / 0.151 |     0.043 / 0.135 |       7 |
| `map-200` (`Chart`) |   0.566 / 1.771 |                 — |     200 |

### Core headless, browser stress, rendering, streaming, zoom, and retention results

Reproduced sequentially after `pnpm build`:

- **Headless 1M stress (`node scripts/bench.mjs --stress --json`):** prepare `16.482 / 25.864 ms`, layout `0.012 / 0.017 ms`, compile `17.058 / 35.297 ms`, hover commit `0.009 / 0.021 ms`, cold anchor hit `0.002 ms`, cold separate-circle hit `38.060 ms`, tooltip lookup `0.002 ms`, heap `184.2 MiB`.
- **Reconciliation (`node --expose-gc scripts/bench-reconcile.mjs`, 20k rects):** ordered `1.934 / 3.241 ms`, reversed `4.093 / 4.805 ms`.
- **Overlay hit-test (`node scripts/bench-hit-test.mjs`):** 100k marks base build `3.523 / 6.526 ms`, style-only link `0.429 / 0.432 ms`, 1-mark overlay link `0.427 ms` / 1st query `0.0003 ms` / 1k queries `0.262 ms`.
- **Chromium 1M stress (`node scripts/bench-browser.mjs --stress`, DPR 2):** initial `14.7 / 36.5 ms`, hover `0.3 / 0.4 ms`, selection `0.1 / 0.2 ms`, resize `11.1 / 11.8 ms`, replacement `13.8 / 14.7 ms`, theme `0.2 / 0.2 ms`; **0 long tasks** across all 5 samples; heap `0.92 → 86.25 → 2.26 MiB` after dispose, backing `0.60 → 40.36 → 0.62 MiB`.
- **Canvas vs WebGL 2 100k scatter (`node scripts/bench-draw.mjs`):** Canvas line submit `0.0 / 0.1 ms` (update `2.2 / 2.4 ms`), Canvas scatter submit `82.0 / 82.7 ms` (update `88.4 / 92.5 ms`), WebGL 2 point sprites submit `7.8 / 7.9 ms` (**10.5× faster** submit, update `15.6 / 19.4 ms`, interval `16.3 / 19.6 ms`, mismatch `0.67%`).
- **Streaming (`node scripts/bench-stream.mjs --browser --seconds=3 --json`):** 30,000 pts emitted (`9,947 pts/sec` wall-paced across 180 frames), append `0.0 / 0.1 ms`, commit `0.7 / 0.8 ms`, frame interval `16.7 / 16.7 ms`, **0 dropped frames**, **0 long tasks**. Headless `record-60hz-max1000`: `837,551 pts/sec`; `tuple-60hz-max50000`: `430,977 pts/sec`.
- **Streaming memory (`node scripts/bench-stream-memory.mjs --quick --realtime-seconds=10`):** 700,077 pts streamed (100,077 live in 10 s across 601 frames), `p95IntervalMs: 16.8 ms`, `maxIntervalMs: 17.8 ms`, `over25Ms: 0`, backing drift `0 B`, DOM/listener drift `0`, `0` retained evicted/disposed/cycle objects.
- **Zoom & pan (`node scripts/bench-zoom.mjs --browser --json`):** `line-linear-100000` wheel `0.4 / 2.4 ms`, drag pan `0.1 / 0.2 ms`, `0` long tasks; `scatter-xy-10000` wheel `0.3 / 1.3 ms`, drag pan `0.2 / 0.3 ms`, `0` long tasks; **0 leaked listeners**.
- **Accessible table (`node scripts/bench-optional.mjs --tables-only`):** 100,000 rows open `74.4 ms`, replace while open `33.1 ms`, heap `16.41 MB` (disposed to `1.66 MB` and `6` DOM nodes).
- **Retention — 1M line + 6 lifecycle cycles (`node scripts/bench-retention.mjs`):** backing `34.95 → 0.60 MiB` after dispose (held controller), `0` retained inputs/controllers/hosts, `jsEventListeners` `11 → 0`, `nodes` `12 → 9`.
- **Retention — 13 newer families (`node scripts/bench-retention.mjs --families`):** `treemap` (with `drillTo`/`drillUp`), `sunburst` (with `drillTo`/`drillUp`), `sankey`, `network`, `pack`, `contour`, `hexbin`, `violin`, `gantt`, `timeline`, `streamgraph`, `parallel`, and `map` all passed double-GC `WeakRef` checks with **`0` retained inputs, `0` retained controllers, `0` retained hosts, `0` listener delta, and `0` DOM node delta** (`backing: 639,448 → 640,237 B`). Note: running two `HeapProfiler.collectGarbage` passes clears single-cycle V8 ephemeron slots on the first drillable chart.

## Dense scatter rendering

Run `pnpm --filter @caelushq/ordinate build` and `node scripts/bench-draw.mjs` with Playwright Chromium installed. On December 23 the local Apple M4 run used Chromium 161.0.8219.4 with software WebGL 2 through ANGLE/SwiftShader. Each 800 × 400 chart at DPR 1 used 100,000 deterministic samples. A moving X window spanned 95,000 sample intervals. Each run discarded five warmups and measured 30 updates with animation off. The table reports the median in milliseconds.

| Workload              | Draw submission p50 | Update p50 | Update p95 | Frame interval p50 |
| --------------------- | ------------------: | ---------: | ---------: | -----------------: |
| Canvas line           |                 0.0 |        2.2 |        2.5 |               16.7 |
| Canvas scatter        |                81.5 |       87.8 |       93.0 |               95.2 |
| Canvas cached disk    |               115.9 |      123.9 |      131.2 |              125.1 |
| WebGL 2 point sprites |                 7.8 |       15.6 |       19.5 |               16.3 |

The script times adapter submission inside the full `setZoom()` through `flush()` update, then waits for the next animation frame. Submission time includes the Canvas compositor and can exclude asynchronous GPU work. The WebGL 2 adapter packs vertices into 16 bytes (`FLOAT` `vec3` + normalized `UNSIGNED_BYTE` `vec4`), reuses its persistent GPU buffer via `gl.bufferSubData`, discards transparent sprite corners in the fragment shader, caches the active color/opacity tuple inline, and deduplicates dense opaque runs (`>= 1024` marks) onto an adaptive stamp grid (`step = max(1, (r * dpr * 0.5)|0)`) while resetting the stamp on color, radius, or translucent marks to preserve painter order. The final frame differed from Canvas by more than 32 in any RGB channel at 0.67% of pixels on the dense 100k wave fixture (up from 0.025% before adaptive opaque deduplication; DPR 1 and DPR 2 `test-browser-pixels.mjs` parity checks pass). The cached disk control matched Canvas on this fixture.

Compared with the initial December 22 WebGL 2 baseline (16.8 ms submit / 26.5 ms update / 27.1 ms frame interval), draw submission fell 2.2× (10.4× faster than Canvas scatter) and both median update (15.6 ms) and frame interval (16.3 ms) meet the 16.7 ms 60 Hz budget on this fixture. Canvas already submits the decimated line quickly. The optional WebGL entry targets filled circular marks, with no speed claim for other geometry, browsers or devices.

## Zoom and streaming follow-up

Compared with `8fb9db9` on Apple M4, macOS arm64, Node 22.23.5 and Chromium 160.0.8195.19. Each column reports the median of three separate runs of each revision, in milliseconds. Browser commit times use one warmup and five samples per size. The headless zoom cascade changes window size on each step, so its p95 includes work near the full domain. These local runs cannot replace the Linux main history.

| Workload                               | Before p50 | After p50 | Before p95 | After p95 |
| -------------------------------------- | ---------: | --------: | ---------: | --------: |
| Chromium 1M resize commit              |       12.8 |      13.1 |       14.5 |      14.3 |
| Chromium 1M replacement commit         |       14.3 |      15.4 |       17.6 |      18.1 |
| Headless 1M zoom cascade               |      2.029 |     0.781 |     43.817 |    24.689 |
| Headless 1M pan at 10×                 |      4.966 |     2.635 |      8.947 |     4.088 |
| Headless tuple stream, 50k cap, commit |      0.401 |     0.374 |      0.618 |     0.571 |

A clipped line now shares contiguous visible coordinates with the point index. Accessibility navigation checks source ordering over the visible points, avoiding a million-entry reverse lookup and scan on each pan. The median for deep pan fell from 0.933 to 0.045 ms. Noncontiguous clipping still requires compaction. Dense extent scans read numeric columns directly and retain validation. Sparse data and nulls continue through the general reader.

Resize and replacement show no consistent speedup. Replacement p95 varied from 15.4 to 29.6 ms in the revised runs. These fixed-domain cases already skip tuple extent inference and still project and round every anchor. Retain both workloads for regression tracking. A separate experiment changing bucket transitions failed to improve either workload and was discarded.

A browser streaming run emitted 30,000 points in 3.02 seconds with 1.4 ms p95 commit, no long tasks and no frame gaps over 33.3 ms. Browser wheel p95 was 2.3 ms for 100k line points and 2.0 ms for 10k scatter points, with no leaked listeners. Reproduce after `pnpm build` with `node scripts/bench-browser.mjs --stress`, `pnpm bench:zoom`, `pnpm bench:stream` and both latter scripts with `--browser`.

### Shared code and Canvas

The minified gzip fixtures from `node scripts/bench-component-bundles.mjs` use esbuild 0.28.2. Core alone grew from 33,289 to 33,504 B. Core with Canvas grew from 35,769 to 35,977 B. The incremental cost of Canvas moved from 2,480 to 2,473 B. The increase is concentrated in shared indexing and data handling. Bar with Canvas grew from 37,903 to 38,085 B, line with Canvas from 41,077 to 41,266 B and the root from 71,001 to 71,289 B. The root has 391 B of headroom. Budgets and baselines are unchanged.

## Distribution size review

These local measurements compare the same working tree before and after the distribution changes, including the accessibility and geometry work in both builds. The npm tarball includes declarations and debugging files. The consumer rows measure JavaScript bundled into an application.

| Measurement              |      Before |       After |
| ------------------------ | ----------: | ----------: |
| npm tarball              |   684,973 B |   551,408 B |
| Unpacked package         | 2,892,706 B | 2,134,190 B |
| Reachable root ESM, gzip |    99,915 B |    99,685 B |
| Minified root            |   184,051 B |   182,671 B |
| Minified root, gzip      |    71,129 B |    71,001 B |
| Bar + Canvas, gzip       |    37,967 B |    37,903 B |
| Line + Canvas, gzip      |    41,144 B |    41,077 B |
| Standalone, gzip         |    65,667 B |    65,578 B |
| Standalone, Brotli       |           — |    59,079 B |

Reproduce with `pnpm build`, `npm pack --dry-run --ignore-scripts --json` inside `packages/core`, then `pnpm size`, `pnpm check:dist`, `node scripts/bench-component-bundles.mjs` and `pnpm build:standalone` at the root. Keep the package's `src` directory alongside `dist` when copying source maps for debugging. Brotli savings require HTTP content negotiation.

Sharing the type contract and source files accounts for most of the tarball savings. Consolidating validation, series normalization, streaming and lifecycle code reduced all 13 single-chart Canvas fixtures by 46–90 B gzip. A second Terser pass increased the root to 71,277 B gzip. An alternative minifier configuration retained extra code in the bar fixture, increasing it to 56,452 B. Both experiments were discarded. The earlier roughly 3 KB increase in the full consumer import remains largely unresolved.

## Post-0.12.1 performance review

[Linux run 50613748717](https://github.com/caeluslabs/ordinate/actions/runs/50613748717) ends at `7da5db6` and contains 29 main builds. Four earlier builds match the Linux AMD EPYC 9V74, Node 22.24.0 and Chromium 160.0.8195.19 environment. No timing or memory measure with three prior samples crossed the warning threshold.

| Workload                       | Prior median |    Latest | Prior samples |
| ------------------------------ | -----------: | --------: | ------------: |
| Million-point resize           |     50.75 ms |   50.2 ms |             4 |
| Million-point replacement      |      45.7 ms |   45.5 ms |             4 |
| Million-point line compilation |     36.48 ms |  34.22 ms |             4 |
| Mounted heap                   |    86.02 MiB | 86.04 MiB |             4 |
| Reorder 20k marks              |      7.24 ms |   8.29 ms |             3 |
| Scatter wheel zoom p95         |      4.35 ms |    5.4 ms |             2 |
| Streaming commit p95           |       1.9 ms |    1.9 ms |             2 |

Watch the 14% reconciliation increase and the 24% scatter wheel increase. Scatter has only two earlier comparable samples. The root consumer measured 70,987 B gzip, 106 B above the 0.12.0 Linux reading.

### Local experiments

The local Apple M4 comparison uses `node scripts/bench-browser.mjs --stress` on a clean build of `7da5db6` and the revised line compiler. Each run uses one warmup and five samples. Dense markerless lines now check clip bounds while rounding, avoiding a second coordinate scan. Min/max sampling keeps extrema in local variables. The full-resolution interaction columns remain available.

| Million-point commit | Before p50 | After p50 | Before p95 | After p95 |
| -------------------- | ---------: | --------: | ---------: | --------: |
| Resize               |    15.8 ms |   12.3 ms |    17.2 ms |   16.1 ms |
| Replacement          |    16.5 ms |   17.4 ms |    19.5 ms |   17.5 ms |

Repeating in reverse order yielded resize p50 of 14.0 → 12.1 ms and p95 of 14.9 → 12.6 ms. Replacement p50 moved from 15.8 to 14.5 ms and p95 from 18.3 to 17.9 ms. Resize improved both times. The replacement median varied in direction, so there is no consistent median improvement. Both local medians were already below target. Remeasure on comparable Linux hardware before concluding either target has been reached there.

Syntax minification alone reduced local reachable root ESM from 103,025 to 99,482 B gzip. After the accessibility and geometry changes, before the distribution work, the result was 99,915 B, saving 3,110 B. The separately bundled npm root moved from 70,700 to 70,652 B with syntax minification alone and to 71,129 B including the new behavior. The consumer already minifies its inputs. Its earlier ~3 KB growth remains unresolved. All fixtures, limits and baselines remain unchanged.

## December 20 Linux performance history review

Reviewed the 25 successful main builds in [run 50538573202](https://github.com/caeluslabs/ordinate/actions/runs/50538573202), ending with the 0.12.0 release commit `a60df25`. Download the `performance-history` artifact and read `history.json`. For timings, filter by the latest entry's exact environment and exclude its SHA. The three earlier matches were `5f7cef3`, `686babb` and `2cf4c2c` on AMD EPYC 9V74, Linux x64, Node 22.24.0 and Chromium 160.0.8195.19.

| Million-point workload  | Previous median |   Release |   Change |
| ----------------------- | --------------: | --------: | -------: |
| Prepare records         |        37.00 ms |  37.45 ms |    +1.2% |
| Compile line            |        36.60 ms |  35.59 ms |    −2.8% |
| Initial commit          |        49.20 ms |  48.20 ms |    −2.0% |
| Resize commit           |        50.80 ms |  50.30 ms |    −1.0% |
| Data replacement commit |        46.10 ms |  45.30 ms |    −1.7% |
| Hover commit            |         0.80 ms |   0.90 ms | +0.10 ms |
| Theme commit            |         2.60 ms |   2.50 ms |    −3.8% |
| Mounted heap            |       86.01 MiB | 86.06 MiB |   +0.05% |
| Backing storage         |       40.10 MiB | 40.14 MiB |   +0.12% |

No comparable timing or memory metric crossed both regression thresholds. Resize and replacement remain the largest update costs. Prioritize profiling these operations before optimizing hover.

Only five runs report stream and zoom data across three CPU models. Only `2cf4c2c` matches this release environment. Stream p95 commit time moved from 2.2 to 1.6 ms, frame p95 stayed at 16.7 ms and line wheel zoom p95 moved from 37.6 to 13.9 ms. Scatter wheel zoom p95 rose from 4.2 to 4.5 ms. The other matched pair on Intel showed a decrease from 5.0 to 3.9 ms. Keep the three-prior-sample requirement and review again when there are enough comparable runs. These observations alone cannot establish a trend.

**Bundle growth is the confirmed regression.** Compared with the previous five matching Node/esbuild 0.28.2 builds, all 32 consumer fixtures grew by more than 256 B gzip. Root increased from 67,903 to 70,881 B (+2,978 B, 4.4%), core-only from 32,294 to 33,382 B (+1,088 B), and line + Canvas from 39,314 to 41,157 B (+1,843 B). Most of the root increase appeared at `90acbad` (+2,967 B from `40bac61`), followed by 11 B at `2bf5ab2` and zero at the release. Start with shared core and Canvas imports, then profile line and zoom. The fixtures overlap, so the increases cannot be added. Budgets and alert limits remain unchanged by this review.

## December 20 streaming frame-stall optimization results

After implementing lazy `indexTooltip()`, short-circuited `prefersReducedMotion()`, zero-`Path2D` direct Canvas replay for linear polylines and straight grid/axis `segments`, `timeColumn` dense projection, `keyOffset` unkeyed stream keys, shared bounded `Intl` caching, LRU `TextMeasurer` promotion, diffed `aria-overlay` writes, lazy `resolveColor` `Set`, and O(K) `decimate.ts` (Apple M4, macOS arm64, Node v22.23.5, Chromium 160.0.8195.19):

| Scenario (headless)               | Append p50/p95 | Commit p50/p95 | Total frame p50/p95 | Achievable pts/sec |
| --------------------------------- | -------------: | -------------: | ------------------: | -----------------: |
| `tuple-60hz-max1000`              |  0.016 / 0.063 |  0.209 / 0.430 |       0.224 / 0.494 |            575,326 |
| `numeric-60hz-max1000`            |  0.014 / 0.035 |  0.340 / 0.564 |       0.354 / 0.597 |            410,609 |
| `record-60hz-max1000`             |  0.038 / 0.055 |  0.143 / 0.171 |       0.181 / 0.224 |            837,588 |
| `tuple-60hz-max10000`             |  0.013 / 0.015 |  0.519 / 0.665 |       0.531 / 0.676 |            309,334 |
| `numeric-60hz-max10000`           |  0.013 / 0.016 |  1.528 / 2.721 |       1.566 / 2.734 |            110,172 |
| `record-60hz-max10000`            |  0.013 / 0.015 |  0.347 / 0.826 |       0.359 / 0.839 |            395,552 |
| `tuple-60hz-max50000`             |  0.012 / 0.015 |  0.392 / 0.627 |       0.404 / 0.638 |            416,560 |
| `numeric-60hz-max50000`           |  0.013 / 0.022 |  1.403 / 3.597 |       1.417 / 3.612 |            105,597 |
| `record-60hz-max50000`            |  0.015 / 0.051 |  0.444 / 0.852 |       0.458 / 0.875 |            355,307 |
| `single-point-coalesced-max10000` |  0.071 / 0.272 |  0.535 / 1.048 |       0.621 / 1.207 |            238,158 |
| `multi-series-4x42-max10000`      |  0.019 / 0.058 |  0.662 / 1.507 |       0.681 / 1.899 |            196,545 |

`node scripts/bench-stream-memory.mjs --quick --realtime-seconds=20` streamed **800,140 points** (200,140 live at 10,000 pts/sec across 1,202 frames at DPR 2) with **p95 interval 17.4 ms**, **max interval 18.3 ms**, **`over25Ms: 0`**, backing drift **−36 B**, **0** DOM/listener drift, and **0** evicted/disposed/cycle `WeakRef` retentions.

## 0.11.0 real-time streaming verification

Run `pnpm build` followed by `node scripts/bench-stream-memory.mjs --quick --realtime-seconds=1800`. The quick flag shortens only the accelerated warmup to 600,000 points. Chromium keeps one line chart mounted with a 10,000-point window at DPR 2. Each minute the harness samples memory after forced GC. Frame intervals measure animation callbacks within each window and exclude the GC checkpoints. They do not measure physical display presentation.

On Apple M4, macOS arm64, Node 22.23.5 and Chromium 160.0.8195.19, the release build streamed 18,000,387 additional points over 1,800.093 active seconds (about 10,000 points/s). Across 108,021 intervals, per-minute p95 ranged from 16.8 to 18.4 ms. Two intervals exceeded 25 ms and the longest was 116.5 ms. Post-GC heap ranged from 2,712,248 to 2,960,136 B. From minute one to minute thirty it fell 7,312 B. DOM counts held at 12 nodes and 8 listeners. Relative to the initial fill, heap drift was +693,984 B and backing storage drift was −294 B.

An earlier 30-minute run had three intervals above 25 ms (maximum 94.7 ms). Its separate keyed-record probe found one of four sampled records reachable immediately after disposal. Three short repeats did not reproduce that result. The revised probe allows two animation frames before GC and also checks retention while mounted. The full repeat confirmed all 400 evicted records were collected, exactly 100 current records remained live, and all 500 were collectible after disposal. No sampled lifecycle objects remained. The cause of the first observation is unconfirmed.

## December 19 streaming, memory & zoom/pan audit

Measured on Apple M4, macOS arm64, Node v22.23.5, Chromium 160.0.8195.19 and esbuild 0.28.2 against built ESM after the streaming/zoom correctness fixes. Note: `scripts/performance-history.mjs` now reports purely regression-based bundle warnings (`> 256 B` over the median of comparable main builds); the recurring hardcoded 60,000 B root alert has been removed.

### Streaming stress benchmarks (`node scripts/bench-stream.mjs [--browser]`)

Target: **10,000 points/sec sustained** (60 Hz batches of 167 points ≈ 10,020 pts/sec, plus coalesced single-point bursts and multi-series).

| Scenario (headless)               | Append p50/p95 | Commit p50/p95 | Total frame p50/p95 | Achievable pts/sec |
| --------------------------------- | -------------: | -------------: | ------------------: | -----------------: |
| `tuple-60hz-max1000`              |  0.025 / 0.064 |  0.545 / 0.789 |       0.570 / 0.840 |            272,349 |
| `numeric-60hz-max1000`            |  0.014 / 0.032 |  0.631 / 0.887 |       0.644 / 0.918 |            235,389 |
| `record-60hz-max1000`             |  0.041 / 0.055 |  0.461 / 0.489 |       0.502 / 0.543 |            349,107 |
| `tuple-60hz-max10000`             |  0.016 / 0.017 |  0.989 / 1.458 |       1.003 / 1.473 |            156,176 |
| `numeric-60hz-max10000`           |  0.013 / 0.014 |  2.127 / 3.304 |       2.140 / 3.316 |             78,891 |
| `record-60hz-max10000`            |  0.016 / 0.023 |  1.025 / 1.495 |       1.040 / 1.511 |            153,677 |
| `tuple-60hz-max50000`             |  0.015 / 0.024 |  1.054 / 1.625 |       1.073 / 1.651 |            154,246 |
| `numeric-60hz-max50000`           |  0.013 / 0.014 |  1.999 / 3.416 |       2.011 / 3.429 |             81,133 |
| `record-60hz-max50000`            |  0.016 / 0.033 |  1.077 / 1.631 |       1.092 / 1.651 |            149,988 |
| `single-point-coalesced-max10000` |  0.071 / 0.116 |  1.019 / 1.470 |       1.085 / 1.524 |            153,143 |
| `multi-series-4x42-max10000`      |  0.018 / 0.029 |  1.471 / 2.008 |       1.488 / 2.025 |            110,820 |

Real-browser Canvas 2D (DPR 2, 3s rAF-paced loop at 10,000 pts/sec target): emitted **30,000 points** in 3.01 s (**9,971 pts/sec** wall-paced), `append` **0.0 / 0.1 ms**, `commit` **1.0 / 1.2 ms** (p50/p95), **180 frames**, **0 dropped frames** (`> 33.3 ms`), **0 long tasks**.

### 30-minute streaming memory & disposal audit (`node scripts/bench-stream-memory.mjs`)

Simulates **30 minutes at 10,000 points/sec** (**18,000,000 points** streamed in 10k batches into `maxPoints: 10,000` with shifting time-axis labels stressing the `TextMeasurer` cache bound), using Chromium forced GC (`HeapProfiler.collectGarbage`), `Runtime.getHeapUsage`, `Memory.getDOMCounters`, and `WeakRef` probes:

- **JS heap:** `2,056,816 B` (post-fill warmup) → `2,483,208 B` (18M pts; **+426,392 B** drift, plateauing flat after the 2,000-entry text cache fills: 22% `2,437,636 B`, 42% `2,459,924 B`, 61% `2,475,916 B`, 81% `2,480,640 B`, 100% `2,483,208 B`).
- **Typed backing storage:** `1,176,382 B` → `1,176,147 B` (**-235 B** drift; constant from 22% through 100%).
- **DOM nodes & listeners:** **0** node drift (`12` → `12`), **0** listener drift (`8` → `8`, returning to `0` on dispose).
- **Disposal & eviction:** Holding a disposed soak controller released backing storage to `376,164 B` (baseline `375,713 B`). **0** evicted keyed record `WeakRef`s retained; **0** retained hosts/controllers across numeric, tuple, keyed-record, zoom, tooltip+a11y, un-flushed pending `append()`, and double-`dispose()` cycles.

### Zoom & pan performance benchmarks (`node scripts/bench-zoom.mjs [--browser]`)

Target: **60 FPS** (`<= 16.67 ms` p50 frame commit) where feasible. All workloads verified `10 → 1` rAF gesture coalescing.

| Workload (headless)   | Zoom cascade p50/p95 (FPS) |   Pan 10× p50/p95 (FPS) | Deep pan 100k× p50/p95 (FPS) | Hover p50 |
| --------------------- | -------------------------: | ----------------------: | ---------------------------: | --------: |
| `line-linear-10000`   |    0.325 / 3.417 ms (3077) | 0.519 / 0.595 ms (1927) |      0.118 / 0.127 ms (8475) |  0.006 ms |
| `line-linear-100000`  |    0.652 / 8.400 ms (1534) |  1.278 / 2.155 ms (783) |      0.178 / 0.190 ms (5618) |  0.004 ms |
| `line-linear-1000000` |    3.724 / 86.415 ms (269) | 10.805 / 22.863 ms (93) |       1.097 / 2.463 ms (912) |  0.011 ms |
| `line-time-100000`    |    1.969 / 35.917 ms (508) | 5.508 / 12.005 ms (182) |      0.242 / 0.291 ms (4132) |  0.004 ms |
| `scatter-xy-10000`    |    0.338 / 2.964 ms (2959) | 0.359 / 0.458 ms (2786) |      0.226 / 0.234 ms (4425) |  0.002 ms |
| `scatter-xy-50000`    |    0.827 / 3.085 ms (1209) |  1.094 / 1.187 ms (914) |      0.744 / 0.774 ms (1344) |  0.002 ms |

Real-browser Canvas 2D (DPR 2, real `WheelEvent`/`PointerEvent` gestures):

- `line-linear-100000`: wheel **1.2 / 10.7 ms** (833.3 FPS), drag pan **0.4 / 0.7 ms** (2,500 FPS), **0 long tasks**.
- `scatter-xy-10000`: wheel **0.4 / 1.6 ms** (2,500 FPS), drag pan **0.2 / 0.3 ms** (5,000 FPS), **1 long task**.
- **0 leaked event listeners** after disposal.

## Consumer and table audit

Compared with `9c35c14` on Apple M4, macOS arm64, Node 22.23.5 and esbuild 0.28.2. Run `pnpm build` then `node scripts/bench-component-bundles.mjs`. The package root fell from 162,407 to 161,300 minified bytes and from 62,847 to 62,799 B gzip. Reaching less than 60,000 B still requires 2,800 B. The performance workflow warns at 60,000 B independently of historical growth. Existing size gates and baselines are unchanged.

The report’s `minification` section compares the same public import with gzip level 9. Whitespace removal alone yields 76,353 B compared with 87,967 B unminified. Adding syntax optimization yields 74,688 B, or 64,104 B when adding identifier shortening alone. Enabling all three remains smallest at 62,799 B.

Source attribution counts minified bytes before compression. Normalization and diagnostics together fell from 16,088 to 15,837 B (1.6%) after sharing schema and series checks. Chart lifecycle code in `chart/chart.ts` fell from 14,146 to 13,609 B (3.8%) after consolidating normalization, rendering and activation. Both remain short of the 15% reduction goal.

All 13 single-series Canvas fixtures shrank by 157–222 B gzip. Heatmap saved the least and histogram saved the most. See `results["series-<name>"]` for individual measurements. `pnpm check:dist` verifies that each fixture retains its own compiler and excludes the other twelve.

Run `node scripts/bench-optional.mjs --tables-only` after building. Three independent Chromium 160.0.8195.19 runs opened 100,000 rows in 80.8, 76.6 and 77.5 ms (median 77.5 ms, previously 108.6 ms). This measures synchronous opening, excluding subsequent paint. Uniform rows use a text walker. The default en-US formatter handles common positive values directly and delegates rounding boundaries to Intl. The full native table remains available.

## Reordered animation, tables and disposal

Local measurements on Apple M4, macOS arm64, Node 22.23.5 and Chromium 160.0.8195.19. Rebuild the core package first.

| Workload                              | Earlier result | Local result |
| ------------------------------------- | -------------: | -----------: |
| 20,000 keyed rectangles reversed, p50 |       13.79 ms |      4.60 ms |
| Open 100,000 accessible rows          |       115.4 ms |     108.6 ms |
| Replace data while expanded           |        63.9 ms |      60.7 ms |
| Expanded JS heap after GC             |       21.57 MB |     17.49 MB |
| Standard npm root, esbuild gzip       |       62,614 B |     62,847 B |
| Standalone gzip asset                 |       59,826 B |     58,245 B |

`node --expose-gc scripts/bench-reconcile.mjs` measured a reversed p95 of 5.04 ms and an ordered median of 1.99 ms. It checks midpoint positions and heights after planning and rendering in Node. The earlier reversed timing is from the geometry pass below. Browser paint time is excluded.

The table results use medians of three fresh `node scripts/bench-optional.mjs --tables-only` runs per build. Opening covers disclosure activation through native table construction, excluding the initial chart flush. The table still contains all 100,000 rows. JS heap fell by 19%, while the complete DOM still requires about 500,000 nodes. These heap figures exclude native DOM memory. Mixed pie and cartesian rows and custom formatters use cached rows. Closing removes the table and its native references.

`node scripts/bench-retention.mjs` uses Chromium forced GC and weak references. It checks an initial million-tuple input and five replacements, then holds the disposed controller while checking that all six inputs have been collected. In the local run backing storage fell from 36.35 MB mounted to 0.35 MB after disposal, and listener count returned from eight to zero. Six additional cycles exercise pending work, open disclosures, repeated disposal and detached hosts. Two controllers stay reachable while all six detached hosts and the other four controllers must be collectible. These checks cover the tested lifecycle in Chromium. They cannot rule out leaks in other integrations or browsers.

The default npm bundle grew by 233 B gzip on the same machine. It needs 2,848 B more savings to meet the strict target. The standalone module uses a separate precompression step. Its reduction does not affect the npm consumer measurements.

## December 18 geometry and animation results

The local Apple M4 comparison uses the same Node and esbuild versions as the replacement measurements below and the build merged in [#145](https://github.com/caeluslabs/ordinate/pull/145).

| Metric                                     |    Before |     After |
| ------------------------------------------ | --------: | --------: |
| Full consumer, gzip                        |  63,062 B |  62,614 B |
| Full consumer, minified                    | 165,378 B | 161,929 B |
| Bar + Canvas + accessibility, gzip         |  39,413 B |  38,951 B |
| Accessibility headroom                     |     289 B |     751 B |
| Scene compiler and layout, minified source |  15,298 B |  12,952 B |
| Ordered animation midpoint, p50            |  11.28 ms |   3.14 ms |

The source modules shrank 15.3% (8,392 B for `compile-scene-core.ts` and 4,526 B for `layout.ts` and 34 B for `position.ts`). Some work is now shared with formatting and validation, so the package fixtures measure the net effect. The components entry grew from 18,917 to 19,147 B gzip. The full consumer remains 2,614 B above 60,000 B. Cumulative consumer sizes are 52,218 B for all series with Canvas, 57,347 B with tooltip, accessibility and axis, 60,294 B with animation and 61,633 B with zoom. No budget or fixture changed.

Run `node --expose-gc scripts/bench-reconcile.mjs` after building. The ordered benchmark includes planning and rendering the middle frame of 20,000 keyed rectangles. The comparison above uses the median of three run medians with alternating builds, five warmups, 21 measurements and GC outside the timed region. The December 18 earlier 9.32 ms result used a separate run. Before the typed-key optimization, a complete reversal measured 13.79 ms at p50 in a standalone run. Browser painting is excluded.

## December 18 replacement and bundle results

Three fresh runs of `node scripts/bench-browser.mjs --stress` on the December 17 machine and browser measured one million numeric tuples with explicit linear bounds. Replacement through flush took **15.7 ms** (median of run medians), down from 22.1 ms. Each run includes the synchronous portion in the flush time. The next frame opportunity still took 31.5 ms at p50.

| Run | Synchronous p50 | Through flush p50 | Through flush p95 |
| --- | --------------: | ----------------: | ----------------: |
| 1   |          5.8 ms |           16.3 ms |           18.4 ms |
| 2   |          5.2 ms |           15.5 ms |           18.5 ms |
| 3   |          5.6 ms |           15.7 ms |           18.7 ms |

Normalization already validates both numeric columns. Skipping their redundant extent scans removes two million coordinate reads when both bounds on each axis are fixed. Partial domains, record fields and log axes still need scans. These results apply to the fixed-domain workload.

Run `pnpm build` followed by `node scripts/bench-component-bundles.mjs` to reproduce the cumulative consumer measurements. The previous 63,171 B root exceeded 60,000 B by 3,171 B. At 58,042 B the interactive Canvas configuration had 1,958 B left. Animation, zoom and the remaining root features together added 5,129 B. The updated fixtures separate those steps. Gzip increments depend on registration order and shared code.

| Current consumer                                    |     Gzip | Increment |
| --------------------------------------------------- | -------: | --------: |
| All 13 series and Canvas                            | 52,828 B |         — |
| Add tooltip, accessibility and axis                 | 57,942 B |   5,114 B |
| Add animation                                       | 60,729 B |   2,787 B |
| Add zoom                                            | 62,076 B |   1,347 B |
| Full root including SVG and remaining registrations | 63,062 B |     986 B |

The last three increments account for the remaining **3,062 B** above target after using the interactive fixture’s 2,058 B of available space. The source build identifies chart lifecycle (13,990 minified bytes), normalization (12,574), scene compilation (9,284), the data engine (7,365) and reconciliation (7,290) as the largest modules. These raw byte counts cannot be added to estimate gzip savings.

Compared with December 17, the root lost 1,068 minified bytes and 109 B gzip. Core fell from 48,450 to 48,441 B gzip. The components entry lost 676 raw bytes but grew 30 B gzip. The minified bar consumer with animation fell from 39,518 to 39,502 B gzip. The reconciler links duplicate indices in one typed array per previous group and avoids allocating a queue per key. A local Node spot check of a midpoint frame for 20,000 keyed rectangles (five warmups, 21 timed calls per build, alternating order, GC before timing) measured 10.81 ms before and 9.32 ms after at p50. This includes transition planning and excludes browser painting.

## December 17 optimization results

The comparison uses the [audit of 3dd0c68](performance-audit-2026-12-17.md) and the same local Apple M4 with 16 GiB, macOS arm64, Node 22.23.5, Chromium 160.0.8195.19 and esbuild 0.28.2. All new measurements are local. The 61 B components margin came from Linux CI. On this Mac it started at 171 B.

| Metric                                             |   Before |    After |      Goal |
| -------------------------------------------------- | -------: | -------: | --------: |
| Components entry headroom, local                   |    171 B |  6,201 B |    >512 B |
| 1M record line compile, pooled p95                 | 56.92 ms | 33.63 ms |    <50 ms |
| 1M resize through flush                            |  25.7 ms |  13.6 ms |    <16 ms |
| 1M replacement through flush                       |  33.6 ms |  22.1 ms |    <25 ms |
| 1M cold point lookup, including index construction |  8.53 ms | 0.002 ms |     <4 ms |
| Full default consumer, minified gzip               | 66,703 B | 63,171 B | <60,000 B |
| 10k box plots through flush                        |  66.8 ms |  34.7 ms |    <40 ms |
| 100k rows, open table replacement                  | 280.3 ms |  62.1 ms |   <100 ms |

Run the commands below sequentially after `pnpm build`. Repeat the timing commands in three fresh processes each. For compilation use the nearest-rank p95 of all 150 timed samples after five warmups per process. For other timings use the median of the three process medians or the three individual table timings. The earlier table figure was a single probe. The browser stress run uses the original fixture and animation is off. Timings through `flush()` exclude the subsequent pixel readback and screen presentation.

```sh
node scripts/bench.mjs --stress --json
node scripts/bench-series.mjs --line-only
node scripts/bench-optional.mjs --tables-only
node scripts/bench-series.mjs --browser
node scripts/bench-browser.mjs --stress
node scripts/bench-component-bundles.mjs
pnpm size
pnpm check:dist
```

| Run | Line p95 | Resize | Replacement | Cold point | Box plot | Table open | Table collapsed |
| --- | -------: | -----: | ----------: | ---------: | -------: | ---------: | --------------: |
| 1   |   33.012 |   13.5 |        22.1 |      0.002 |     34.7 |       61.1 |             7.1 |
| 2   |   40.032 |   13.6 |        22.1 |      0.002 |     35.3 |       62.8 |             7.2 |
| 3   |   33.836 |   13.9 |        22.2 |      0.002 |     34.6 |       62.1 |             7.1 |

All run values are milliseconds. One run reached 16.7 ms at p95 on resize. These timings depend on the machine and workload.

- Dense lines reuse the validated y column, saving one 8,000,000-byte allocation per million two-field records. Complete lines reuse source indices for keyboard order and reverse lookup. Projection buffers remain private to each compile so a prior scene stays usable during transitions. Pooled median compilation took 16.41 ms.
- Cold lookup uses an ordered, decimated line with a successful hit. The low-level timer reports milliseconds rounded to three decimals. The median first browser hover took 0.4 ms. Clipped, unordered, mixed and vertical cases retain the general index.
- The box plot fixture has 10,000 groups of five samples. Dense axes still measure every label. Canvas can replay solid axis-aligned segments directly and falls back to path rendering for translucent intersections. SVG and animation retain full path data. On the new 800-box fixture, 0.61% of pixels at DPR 1 and 0.56% at DPR 2 exceeded the per-channel tolerance between Canvas and SVG. Both passed the existing 3% limit.
- Closed disclosures defer row formatting. An open disclosure reuses native rows when the caption, headers and dimensions agree. Opening still builds the complete table, and replacement still formats all cells.

### Full bundle follow-up

The default consumer still includes all 13 chart types, animation, zoom, tooltips, accessibility, Canvas and SVG. These figures use the unchanged esbuild and level 9 gzip fixtures. The [size tables](STATUS.md#bundle-size-pnpm-size) show every enforced entry and consumer.

| Default consumer               | Minified raw |     Gzip |
| ------------------------------ | -----------: | -------: |
| Audit at `3dd0c68`             |    185,815 B | 66,703 B |
| Initial performance pass       |    176,727 B | 65,526 B |
| Shared geometry and formatting |    166,446 B | 63,171 B |

The follow-up saved **2,355 B gzip** and 10,281 B minified raw. The remaining gap to 60,000 B is **3,171 B**. Six compilers share rectangle construction and interaction metadata. Line and range area share curve construction, marker generation and full-resolution point indexing. Tooltip and accessibility share field readers and formatting.

The all-series Canvas fixture measures 52,939 B gzip. Adding tooltip, accessibility and axis registration brings it to 58,042 B. These modular fixtures help attribute costs. The 60,000 B goal applies to the default consumer.

The table above the commands uses three fresh runs after the follow-up. The initial pass measured 40.47 ms for line compilation at p95 and 19.4 ms for median replacement. Replacement rose to 22.1 ms in this sample, still below the 25 ms target. Median preparation for 100,000 records was 2.016 ms across the three runs.

## December 17 performance and bundle audit

The [audit of all 13 series](performance-audit-2026-12-17.md) compares main with 0.8.0, profiles million-point compilation and reports Linux bundle headroom. The original browser workload retains fixture references. Use `node scripts/bench-browser.mjs --stress --isolate-fixture` to exclude setup from long-task observation and release the old input and final readback before heap sampling. History comparisons distinguish the two modes. Use `node scripts/bench-retention.mjs` for input lifetime across repeated updates.

## Dense line columns and automated history

Measured December 15, 2026 on the same Apple M4, macOS arm64, Node v22.23.5 and Chromium 160.0.8195.19 as the [previous run](#record-preparation-and-million-point-stress-tests). Run `pnpm build`, `pnpm bench --stress --json` and `pnpm bench:browser --stress`. Both workloads use one warmup and five measured samples at 1M, so p95 is the maximum. Targets apply to local medians.

| One million points                  | Previous p50 (ms) | New p50 (ms) | New p95 (ms) |
| ----------------------------------- | ----------------: | -----------: | -----------: |
| Headless record preparation         |            18.914 |       18.697 |       34.342 |
| Headless line compilation           |            80.933 |       36.172 |       63.034 |
| Chromium synchronous initialization |              68.6 |          7.7 |         16.9 |
| Initial Canvas commit               |             143.8 |         38.5 |         51.1 |
| Hover                               |               9.3 |          7.4 |         11.9 |
| Selection                           |               0.2 |          0.2 |          0.3 |
| Resize                              |              59.7 |         30.8 |         37.5 |
| Data replacement                    |             130.2 |         35.9 |         43.7 |
| Theme                               |              54.6 |          1.5 |          1.8 |

The browser uses numeric pairs. Synchronous initialization includes validation and preparation. Commit includes the action through `flush()`. The previous headless values summarize three runs, while the previous Chromium figures use the final rerun of #133. Projection and decimation now operate on columns. Lines still need full-resolution anchors, and headless compile p95 exceeded 50 ms. Large structural changes still span multiple frame intervals.

After forced GC the mounted page used **85.99 MiB JS heap** and **57.18 MiB backing storage** (143.17 MiB combined). CDP reports backing storage separately, including typed array buffers. The earlier 210.95 MiB figure measured JS heap alone. Neither figure covers native Canvas or total browser process memory. After disposal the two readings were 2.00 and 0.30 MiB.

### Reading the performance history

The browser workflow also runs `node scripts/bench-stream.mjs --browser --seconds=5 --json`, `node scripts/bench-zoom.mjs --browser --json` and a quick streaming memory and disposal check. The browser artifact includes all three reports. The history tracks milliseconds per 10,000 streamed points (lower is faster), p95 commit and frame intervals, and p95 wheel and drag times for each zoom workload. These metrics use the same matching rules and regression thresholds as other timings. Memory and disposal assertions fail the job immediately.

The Browser performance workflow runs both stress workloads, reordered animation and lifecycle checks on pushes to main and on manual dispatch (run it manually from the Actions tab for perf-sensitive PRs). Each summary compares the current measurements with the median of up to five previous builds matching platform, CPU, Node and Chromium. A dash indicates missing comparable history. Increases indicate slower or larger results. Timing comparisons remain informational. Workload correctness assertions still fail the job.

The Actions job summary and warning annotations flag timings when growth exceeds both 20% and 1 ms, and memory when growth exceeds both 10% and 2 MiB. These alerts need at least three comparable main runs for the metric. A gzip increase over 256 B needs one or more comparable builds. Warnings do not fail the PR. The separate distribution checks continue to enforce bundle budgets. Only pushes to main publish updated history.

Each comparison also runs `node scripts/bench-component-bundles.mjs`. The summary reports gzip bytes and signed byte changes against the median of up to five matching builds for all package fixtures, including each series and component. Bundle history matches platform, Node and esbuild independently of CPU and browser. Source diagnostics are excluded. The `bundles.json` report contains the full measurements and retained inputs. Rerunning a commit replaces its entry. Existing history without bundle data remains usable for runtime comparisons.

Download the `performance-history` artifact for the rolling `history.json` (up to 100 distinct commits) and the raw headless, reconciliation, retention and bundle reports. The separate `browser-performance` artifact holds the browser report. The first run seeds history, as does a run after previous artifacts expire. Manual dispatches remain separate so experimental runs cannot change the reference series.

## Record preparation and million-point stress tests

On December 15, 2026, median preparation of 100,000 records returned to **1.949 ms**. The same-machine 0.7.3 rebuild took 4.501 ms. The [earlier comparison](#performance-after-072) measured 2.009 ms in 0.7.2 and 5.819 ms in 0.7.3. The test uses an unkeyed line with two numeric fields. Preparation snapshots those fields into two Float64 columns and computes each numeric extent once per binding. It still reads getters once during materialization. Keyed data, gaps, sparse arrays and records with additional string fields retain row snapshots.

### Headless results

Run `pnpm build`, then `pnpm bench --json` and `pnpm bench --stress --json`. Both builds used the same harness on an Apple M4 with 16 GiB RAM, macOS arm64 and Node v22.23.5. Each cell reports the median of that percentile across three independent runs, in milliseconds. Each run uses one warmup and five samples at these sizes, so p95 is the slowest sample. The 100k results use the default command. The 1M results use the stress command.

| Stage                           | 0.7.3 (`0515f1a`) p50 | Current p50 | Current p95 |
| ------------------------------- | --------------------: | ----------: | ----------: |
| Prepare 100k records            |                 4.501 |       1.949 |       3.553 |
| Compile 100k line               |                 6.138 |       6.365 |      13.206 |
| Prepare 1M records              |                54.641 |      18.914 |      32.754 |
| Compile 1M line                 |               100.687 |      80.933 |     195.054 |
| Cold hit on 1M separate circles |                35.418 |      35.406 |     120.237 |
| Cold hit on 1M line anchors     |                 8.734 |       8.467 |       9.166 |
| Warm hover commit on 1M line    |                 0.021 |       0.070 |       0.117 |
| Item tooltip lookup on 1M line  |                 0.015 |       0.017 |       0.021 |

Compilation dominates the line workload and varies substantially across runs. The three 1M compile medians ranged from 79.009 to 118.997 ms. The separate circle test includes grid construction. The first full-resolution line hit builds a smaller index. A separate `pnpm bench --stress --profile-format --json` run measured 2.442 ms for tooltip indexing and 4.451 ms for the accessibility model at 1M. The process-wide Node heap reading at 1M fell from 581.7 to 453.6 MiB. This includes fixtures, excludes external typed-array storage and uses no forced GC.

### Chromium results at one million points

Run `pnpm bench:browser --stress` with the [browser setup](#real-browser-rendering-57). Chromium 160.0.8195.19 ran the numeric tuple fixture at DPR 2 with animation disabled, one warmup and five samples. This workload bypasses record snapshots. The two runs compare the implementation immediately before and after the positional selection optimization. All times are milliseconds. Commit includes the synchronous action through `flush()`. Frame opportunity includes two subsequent animation frame callbacks.

| Stage            | Before selection fix, commit p50 | Sync p50 | Commit p50 | Commit p95 | Frame opportunity p50 |
| ---------------- | -------------------------------: | -------: | ---------: | ---------: | --------------------: |
| Initial          |                            142.1 |     76.3 |      153.3 |      178.9 |                 155.5 |
| Hover            |                              7.2 |      7.9 |        8.1 |       10.7 |                  26.2 |
| Selection        |                            117.1 |      0.1 |        0.2 |        0.2 |                  26.1 |
| Resize           |                             64.6 |      0.8 |       76.8 |       91.4 |                  92.8 |
| Data replacement |                            407.4 |     80.3 |      154.4 |      258.5 |                 164.6 |
| Theme            |                             49.3 |      0.1 |       68.9 |      145.4 |                  75.1 |

After restoring paint order for multiple selections, a final stress rerun measured 1.919 ms for preparation at 100k and 18.964 ms at 1M. The 1M headless compile took 135.291 ms. Browser commit medians were 143.8 ms for initial load, 9.3 ms for hover, 0.2 ms for selection, 59.7 ms for resize, 130.2 ms for replacement and 54.6 ms for theme changes.

The browser verified datum identity, rendered revisions, pixel changes and DOM cleanup. In the comparison run, page JS heap after forced GC measured 0.74 MiB before load, 210.95 MiB mounted after the theme change and 2.00 MiB after disposal. Native memory is outside this measurement. The five samples recorded 21 long tasks, up to 262 ms, including fixture work.

A separate Chromium CPU profile across the five measured iterations traced 1,283 of 4,347 samples to `visibleSelection` or its callees before the fix. Selection scanned every row, then data replacement repeated the scan during pruning and rendering. Positional selections can now use their indices directly. Explicit `dataKey` selections still resolve against the current key order.

The profile identified three priorities subsequently addressed by [dense line columns](#dense-line-columns-and-automated-history).

1. Reduce temporary point objects and repeated full-resolution passes in line compilation. The post-optimization CPU profile attributed 692 of 2,577 samples to `compileScene` including callees, and 610 to garbage collection across the whole workload. The line compiler projects every point before decimation and retains full-resolution anchors for interaction.
2. Reduce tuple copying during normalization. Initial load and data replacement each spent over 75 ms in synchronous work in the comparison run. `normalizeOptionsCore` accounted for 288 samples including callees. Preserve validation and datum identity.
3. Investigate large resize and theme commits. Both still invoke scene compilation. Median pixel readbacks took only 1.1–1.2 ms. These local timings include run-to-run variation and are informational.

## Performance after 0.7.2

Measured December 15, 2026 on one Apple M4 with 16 GiB RAM, macOS arm64, Node v22.23.5 and Chromium 160.0.8195.19. The three readings in each cell follow the same order, **0.7.1 release (`25a348e`) → 0.7.2 runtime (`1c95f2e`) → 0.7.3 runtime (`e719c08`)**. All three use the same benchmark scripts and built ESM. The 0.7.2 version commit (`26de2bf`) changed only release metadata. See [bundle measurements](STATUS.md#bundle-size-pnpm-size).

At 100k points the median initial Canvas commit fell from 58.3 to 19.0 ms and mounted JS heap from 61.86 to 23.21 MiB. Most of both gains were already present in `1c95f2e`. This pass reduced median cold anchor lookup from 2.055 to 0.844 ms and first hover commit from 4.7 to 3.4 ms. Hover frame opportunity still took 31.3 ms versus 27.3 ms in 0.7.1.

### Headless record data

Run `pnpm build` and `pnpm bench --json`. The [corrected workload](#corrected-workload-52) uses 3 warmups and 15 samples at 1k and 10k, then 1 warmup and 5 samples at 100k. Timings are medians in ms. The final column measures process-wide Node heap without forced GC and includes fixtures.

|  Points |               Prepare |                Compile |          Hover commit |       Cold anchor hit |           Heap (MiB) |
| ------: | --------------------: | ---------------------: | --------------------: | --------------------: | -------------------: |
|   1,000 | 0.072 → 0.062 → 0.075 |  0.490 → 0.412 → 0.379 | 0.019 → 0.021 → 0.023 | 0.239 → 0.259 → 0.128 |   11.7 → 10.2 → 15.7 |
|  10,000 | 0.791 → 0.573 → 0.631 |  2.130 → 1.419 → 1.962 | 0.007 → 0.014 → 0.005 | 0.281 → 0.231 → 0.101 |   55.5 → 43.6 → 14.9 |
| 100,000 | 4.847 → 2.009 → 5.819 | 23.324 → 9.513 → 5.951 | 0.013 → 0.009 → 0.008 | 3.190 → 2.055 → 0.844 | 236.2 → 103.1 → 70.6 |

Record preparation grew from 2.009 to 5.819 ms at 100k. Version 0.7.3 snapshots all records so getters introduced on later rows are evaluated once during materialization. The browser fixture uses numeric pairs and bypasses this record-copying step.

### Chromium Canvas

Run `pnpm bench:browser` after the build. The [browser workload](#real-browser-rendering-57) uses an 800 × 400 host resized to 840 × 420, DPR 2, one warmup and five samples per size, with transitions disabled. Commit measures the action through `flush()`. Frame opportunity measures the action through two subsequent animation frame callbacks. It does not measure compositor presentation. All timings are milliseconds. The p95 of five samples is the largest observation.

|  Points | Stage       |         Commit p50 |         Commit p95 | Frame opportunity p50 | Frame opportunity p95 |
| ------: | ----------- | -----------------: | -----------------: | --------------------: | --------------------: |
|   1,000 | initial     |    3.8 → 2.4 → 2.8 |    4.6 → 2.9 → 3.7 |    30.3 → 30.7 → 30.5 |    31.1 → 31.5 → 30.8 |
|   1,000 | hover       |    0.9 → 1.1 → 0.9 |    1.6 → 1.3 → 1.1 |    29.7 → 29.1 → 29.6 |    31.7 → 30.1 → 30.5 |
|   1,000 | selection   |    0.3 → 0.3 → 0.4 |    0.3 → 0.5 → 0.5 |    21.8 → 19.8 → 20.8 |    23.9 → 21.6 → 23.4 |
|   1,000 | resize      |    1.9 → 1.9 → 1.8 |    3.1 → 2.0 → 1.9 |    26.5 → 22.0 → 21.9 |    26.7 → 23.1 → 23.3 |
|   1,000 | replacement |    1.3 → 1.6 → 1.5 |    2.1 → 1.7 → 1.5 |    30.8 → 30.6 → 30.6 |    31.6 → 31.1 → 30.7 |
|   1,000 | theme       |    0.6 → 0.5 → 0.7 |    0.6 → 0.7 → 0.8 |    21.3 → 20.5 → 20.8 |    25.2 → 20.8 → 21.4 |
|  10,000 | initial     |    8.1 → 5.3 → 4.7 |   10.1 → 5.8 → 5.4 |    30.8 → 30.6 → 30.4 |    31.0 → 31.2 → 31.2 |
|  10,000 | hover       |    1.4 → 2.8 → 1.1 |    2.0 → 3.2 → 2.3 |    30.7 → 30.5 → 30.5 |    31.2 → 30.7 → 31.2 |
|  10,000 | selection   |    1.1 → 1.3 → 1.5 |    1.3 → 1.4 → 1.6 |    25.0 → 24.0 → 23.2 |    26.0 → 24.6 → 24.6 |
|  10,000 | resize      |    6.3 → 2.9 → 2.4 |    8.0 → 4.4 → 3.0 |    25.2 → 24.9 → 24.3 |    26.0 → 25.1 → 25.0 |
|  10,000 | replacement |    8.4 → 5.0 → 5.1 |    9.5 → 5.8 → 5.7 |    31.1 → 31.0 → 31.0 |    31.6 → 31.2 → 31.3 |
|  10,000 | theme       |    1.3 → 1.0 → 1.1 |    1.7 → 1.5 → 1.9 |    24.2 → 23.6 → 23.1 |    25.0 → 24.8 → 23.5 |
| 100,000 | initial     | 58.3 → 20.5 → 19.0 | 78.2 → 23.0 → 22.3 |    60.8 → 26.5 → 26.4 |    80.7 → 27.1 → 27.1 |
| 100,000 | hover       |    3.3 → 4.7 → 3.4 |    4.7 → 6.4 → 4.2 |    27.3 → 31.1 → 31.3 |    30.6 → 31.3 → 31.3 |
| 100,000 | selection   |   10.3 → 9.7 → 9.7 |  11.6 → 10.4 → 9.9 |    26.3 → 26.3 → 26.1 |    26.5 → 26.5 → 26.5 |
| 100,000 | resize      |   48.1 → 8.5 → 6.7 | 49.3 → 19.6 → 15.1 |    60.0 → 26.8 → 26.5 |    60.2 → 27.5 → 26.7 |
| 100,000 | replacement | 71.6 → 32.7 → 33.3 | 78.0 → 35.6 → 36.2 |    81.5 → 48.2 → 48.0 |    81.7 → 49.0 → 48.8 |
| 100,000 | theme       |   10.5 → 4.0 → 3.7 |   11.4 → 6.1 → 8.0 |    25.6 → 25.5 → 25.6 |    25.8 → 25.8 → 25.8 |

The browser reports one post-GC JS heap snapshot per phase in MiB. These values include the page and exclude native browser memory.

|  Points |        Before load | Mounted after theme update |     After disposal |
| ------: | -----------------: | -------------------------: | -----------------: |
|   1,000 | 0.72 → 0.74 → 0.74 |         2.61 → 2.28 → 2.25 | 1.93 → 2.00 → 1.97 |
|  10,000 | 0.72 → 0.74 → 0.74 |         8.11 → 4.21 → 4.17 | 1.95 → 2.05 → 1.99 |
| 100,000 | 0.72 → 0.74 → 0.74 |      61.86 → 23.25 → 23.21 | 1.94 → 2.05 → 1.99 |

All three builds passed the workload assertions for datum identity, rendered revisions, pixel changes and disposal. Timings are local observations and may vary between runs. These measurements do not establish animation playback speed.

## Theme and palette updates

`node scripts/bench-browser.mjs` measures a dark-theme update on a dense line with item tooltips, keyboard accessibility and a selected point. The table reports median time from calling `update()` until `flush()` resolves. Each size uses one warmup and five measured runs on the same Apple M4, Node v22.23.5 and Chromium 159.0.8154.6 at DPR 2.

|  Points | 0.3.8 (`35b7cb3`) | With theme reuse |
| ------: | ----------------: | ---------------: |
|   1,000 |            1.9 ms |           0.7 ms |
|  10,000 |            7.1 ms |           1.3 ms |
| 100,000 |           70.3 ms |           8.0 ms |

At 100,000 points, the synchronous part of `update()` fell from 19.2 ms to 0.1 ms. Replacing the data and flushing took 70.0 ms and 68.7 ms respectively. These local timings were collected December 10–11, 2026. The benchmark checks rendered revisions and pixel changes on every run.

## Historical command & methodology

```bash
pnpm build && pnpm bench [--json] [--stress]
pnpm size
```

- **Environment:** Node `v22.23.5` on `darwin/arm64` (Apple Silicon), `createApproximateMeasurer()`, plot size `800×400`, synthetic line series with `animation: false` and `states.hover` enabled.
- **Methodology:** `scripts/bench.mjs` executes warm-up runs (`3` iterations for `1k`/`10k`, `1` for `100k`) before recording `15` measured iterations (`5` for `100k`, `30` for lookup microbenchmarks) and computing `p50` and `p95` latencies via `node:perf_hooks`, plus `process.memoryUsage().heapUsed`.
- **`hoverCommit`:** Simulates alternating pointer moves over two data points (`dataIndex = 0` and `dataIndex = n/2`) followed by synchronous scheduler commit (`pointer.onMove` -> `runSync()`), including host hit-testing and recording draw traversal.
- **Historical `hitTestLookup` / `tooltipLookup`:** Isolated `hitTest(scene, x, y)` and `resolveTooltip(index, x, y, hit)` latency on a single-point hit vs. linear/indexed lookup.

---

## Corrected workload (#52)

The current harness separates successful shape hits on a deterministic non-overlapping circle
fixture from intentional shape misses on the dense markerless line. It also reports cold
shape lookup (fresh scene wrapper and lazy grid), warm shape hit/miss, cold full-resolution
anchor lookup (index creation and lazy grid), warm anchor hit/miss, and item tooltip lookup.
Every lookup validates datum identity or a null miss after timing, including warmups.
Hover alternates two distinct line anchors and checks one actual render, one pointer-enter,
the expected pointer-leave, and the resulting item tooltip identity on each move.

The item tooltip uses a deterministic identity formatter. This differs from the previous
default axis-tooltip workload. Shape fixture timings also must not be compared directly
against historical dense-line shape lookups, which could measure misses instead of hits.
The historical tables below are retained as historical measurements only, not equivalent
workloads. Heap is process-wide heap usage, not retained chart memory. The recording adapter
does not measure native rasterization, paint or frame latency.

Run `pnpm build && pnpm bench --json` for a machine-readable report with CPU, Node,
platform, sample counts, renderer description and p50/p95. CI runs the benchmark for
correctness assertions, without timing thresholds. The `--quick` flag selects 1k and 10k
points for pull requests; pushes to main and default manual runs retain 100k coverage.
The optional `--stress` flag adds 1M points and cannot be combined with `--quick`.

### Fresh corrected baseline

- **Source:** [passing CI run 48294956040](https://github.com/caeluslabs/ordinate/actions/runs/48294956040),
  head commit `ef838d3`; `pnpm build` followed by `pnpm bench --json`.
- **Recorded:** 2026-12-09T11:48:32.767Z; GitHub Actions Ubuntu runner, Node `v22.23.5`, `linux/x64`,
  AMD EPYC 9V74 80-Core Processor.
- **Renderer:** headless recording adapter (no native rasterization); 800 × 400 line chart with approximate text measurement.
- **Samples:** 3 warmups / 15 measured iterations at 1k and 10k; 1 warmup / 5 measured
  iterations at 100k. Warm lookup metrics use 30 measured iterations at every size.
- **CI cost:** The full benchmark step took approximately 21.4 s in this run; PR CI uses
  the quick workload to limit overhead while retaining the full workload on main.

Timing cells show p50 / p95 in milliseconds. Values reported as 0.000 are rounded
to three decimal places, not literally zero elapsed time.

| Metric                |  1,000 points |  10,000 points |   100,000 points |
| --------------------- | ------------: | -------------: | ---------------: |
| `prepareData`         | 0.645 / 1.052 |  2.355 / 4.549 |  21.114 / 25.611 |
| `layoutChart`         | 0.287 / 0.587 |  0.276 / 0.290 |    0.286 / 0.332 |
| `compileScene`        | 1.604 / 3.541 | 5.701 / 10.827 | 65.628 / 103.245 |
| `hoverCommit`         | 0.026 / 0.168 |  0.016 / 0.121 |    0.048 / 0.122 |
| `shapeColdHit`        | 0.993 / 3.060 |  0.971 / 6.287 |  10.390 / 30.045 |
| `shapeWarmHit`        | 0.001 / 0.004 |  0.001 / 0.002 |    0.002 / 0.002 |
| `shapeWarmMiss`       | 0.000 / 0.003 |  0.000 / 0.000 |    0.000 / 0.000 |
| `markerlessShapeMiss` | 0.002 / 0.004 |  0.001 / 0.003 |    0.001 / 0.001 |
| `anchorColdHit`       | 0.959 / 2.788 |  0.584 / 5.818 |   8.275 / 12.173 |
| `anchorWarmHit`       | 0.002 / 0.002 |  0.006 / 0.007 |    0.018 / 0.023 |
| `anchorWarmMiss`      | 0.000 / 0.001 |  0.000 / 0.000 |    0.000 / 0.000 |
| `itemTooltipLookup`   | 0.003 / 0.021 |  0.007 / 0.009 |    0.019 / 0.020 |
| Process heap (MiB)    |          16.6 |           45.5 |            459.1 |
| ARIA items            |         1,000 |         10,000 |          100,000 |

These are single-run hosted-runner observations, not stable timing gates. Compare
future optimization measurements using the same workload and comparable environment.
The 100k heap reading includes benchmark fixtures and other process allocations.

---

## Formatter reuse (#53)

`pnpm build && pnpm bench --json --profile-format` adds initial-load, tooltip-index
and ARIA-model p50/p95 timings and separately counts `Intl.NumberFormat` constructions.
These additional profiles are opt-in; ordinary CI uses the unchanged #52 workloads.
The formatter cache is bounded to 32 number and 32 date entries per formatting pass,
keyed by the effective options and scoped to one locale. Callbacks and exotic option
objects bypass the cache. Constructor instrumentation runs outside timed samples.

### Same-runner before/after comparison

- **Source:** [profile-format-comparison job](https://github.com/caeluslabs/ordinate/actions/runs/48303514578/job/148301767139), successful on 2026-12-09.
- **Revisions:** baseline `a497a95` and optimized `8000e1e`, each built with `pnpm build`; the optimized `scripts/bench.mjs` was copied unchanged into the baseline worktree. Both ran `pnpm bench --json --profile-format` on the same runner.
- **Environment:** INTEL(R) XEON(R) PLATINUM 8573C; Node `v22.23.5`; `linux/x64`; headless recording adapter (no native rasterization).
- **Recorded:** baseline 2026-12-09T12:39:49.438Z; optimized 2026-12-09T12:39:57.630Z.
- **Samples:** one warmup; five measured iterations per stage at 1k and 10k, three at 100k. Constructor counts are measured in a separate invocation, outside the timings.

|  Points | Stage          | Before p50/p95 (ms) | After p50/p95 (ms) | p50 speedup | Before constructors | After constructors |
| ------: | -------------- | ------------------: | -----------------: | ----------: | ------------------: | -----------------: |
|   1,000 | `tooltipIndex` |     39.979 / 43.231 |      3.950 / 5.729 |      10.12× |               2,000 |                  4 |
|   1,000 | `ariaModel`    |     38.258 / 48.737 |      3.250 / 3.339 |      11.77× |               2,000 |                  4 |
|   1,000 | `initialLoad`  |     85.240 / 88.238 |     6.932 / 10.872 |      12.30× |               4,024 |                 21 |
|  10,000 | `tooltipIndex` |   400.687 / 426.957 |    19.654 / 20.572 |      20.39× |              20,000 |                  5 |
|  10,000 | `ariaModel`    |   388.381 / 395.671 |    17.488 / 30.162 |      22.21× |              20,000 |                  5 |
|  10,000 | `initialLoad`  |   823.578 / 894.146 |    41.430 / 46.641 |      19.88× |              40,024 |                 23 |
| 100,000 | `tooltipIndex` | 4032.032 / 4372.538 |  231.339 / 435.673 |      17.43× |             200,000 |                  5 |
| 100,000 | `ariaModel`    | 3954.853 / 3959.906 |  178.664 / 188.670 |      22.14× |             200,000 |                  5 |
| 100,000 | `initialLoad`  | 8153.960 / 8434.229 |  530.857 / 603.452 |      15.36× |             400,024 |                 23 |

At 100k points, the initial-load median decreased by 93.49% (15.36×), from 8,153.960 ms to 530.857 ms. Number formatter constructions fell from 400,024 to 23 per initial-load invocation. This single same-runner comparison measures headless CPU-side work, not native browser rasterization; the p95 of three samples is the observed maximum, not a stable tail estimate. No timing threshold is enforced.

---

## Record key discovery (#54)

Run `pnpm build && node scripts/bench-record-keys.mjs` to measure normalization latency at 10k and 100k rows with one and three series sharing the same dataset and `dataKey`. The separate untimed instrumentation counts per-record `Object.keys` arrays and flattened intermediate arrays/entries; these are allocation counts, not retained heap bytes. Key discovery retains sorted own enumerable string keys, skips sparse array holes, and caches results by dataset identity only for the current normalization pass. Per-row `Object.keys` arrays still allocate.

### Same-runner before/after comparison

- **Source:** [profile-record-keys job](https://github.com/caeluslabs/ordinate/actions/runs/48306857717/job/148313391018), successful on 2026-12-09.
- **Revisions:** baseline `ad65d9a` and optimized `a46be5e`; both built with `pnpm build`, then measured using the identical `scripts/bench-record-keys.mjs` harness.
- **Environment:** Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz; Node `v22.23.5`; `linux/x64`.
- **Recorded:** baseline 2026-12-09T12:56:50.351Z; optimized 2026-12-09T12:56:51.689Z.
- **Samples:** three warmups and 15 measured iterations for 10k rows; one warmup and five measured iterations for 100k rows. Allocation counts come from a separate untimed invocation.

|    Rows | Series | Before p50/p95 (ms) | After p50/p95 (ms) | p50 speedup |    Row-key arrays | Flattened arrays | Flattened entries |
| ------: | -----: | ------------------: | -----------------: | ----------: | ----------------: | ---------------: | ----------------: |
|  10,000 |      1 |       3.896 / 4.526 |      2.327 / 3.417 |       1.67× |   20,000 → 10,000 |            2 → 0 |        60,000 → 0 |
|  10,000 |      3 |       7.467 / 8.933 |      4.003 / 4.286 |       1.87× |   40,000 → 10,000 |            4 → 0 |       120,000 → 0 |
| 100,000 |      1 |     43.796 / 45.859 |    24.240 / 28.130 |       1.81× | 200,000 → 100,000 |            2 → 0 |       600,000 → 0 |
| 100,000 |      3 |    88.590 / 100.368 |    41.075 / 41.943 |       2.16× | 400,000 → 100,000 |            4 → 0 |     1,200,000 → 0 |

All flattened intermediate key arrays were eliminated. At 100k rows with three shared series, the number of per-row key arrays fell by 75% (400,000 to 100,000), eliminating 1,200,000 flattened entries and reducing median normalization latency by 53.63% (88.590 ms to 41.075 ms). Each row-key array contains three entries; the optimized path still allocates one such array per record. These measured counts are not a direct measurement of heap bytes or retained memory. Latencies are one same-runner observation, not a timing gate.

---

## Hidden legend update preparation (#55)

Run `pnpm build && node scripts/bench-hidden-update.mjs` to profile synchronous title-only updates with two shared-scale stacked bar series, with and without a hidden series. The same candidate tables are reused for hidden-aware domain and adjustment calculations, but full validation and visibility-specific calculations remain separate. No tables are retained across candidate updates, so mutable input still refreshes on a title-only update.

The harness times synchronous `Chart.update` (normalization, validation, preparation and scheduling), flushes and checks legend visibility outside the measured interval, and counts materialized rows with an unencoded enumerable getter in a separate untimed invocation. These are operation counts, not memory measurements or browser frame times.

### Same-runner before/after comparison

- **Source:** [profile-hidden-update job](https://github.com/caeluslabs/ordinate/actions/runs/48310777961/job/148327035140), successful on 2026-12-09.
- **Revisions:** baseline `3118f9e` and optimized `e8b157a`; both built with `pnpm build` and measured with the same `scripts/bench-hidden-update.mjs` harness.
- **Environment:** AMD EPYC 9V74 80-Core Processor; Node `v22.23.5`; `linux/x64`; headless chart adapter.
- **Recorded:** baseline 2026-12-09T13:18:50.302Z; optimized 2026-12-09T13:18:54.416Z.
- **Samples:** three warmups and 15 measured iterations per case; the row materialization counts are from a separate untimed update.

| Rows per series | Visibility   | Before p50/p95 (ms) | After p50/p95 (ms) | p50 speedup | Row materializations |
| --------------: | ------------ | ------------------: | -----------------: | ----------: | -------------------: |
|           1,000 | Both visible |       3.691 / 8.447 |      4.417 / 9.001 |       0.84× |        2,000 → 2,000 |
|           1,000 | One hidden   |      5.646 / 16.828 |     4.160 / 10.309 |       1.36× |        4,000 → 2,000 |
|          10,000 | Both visible |     37.594 / 53.774 |    37.745 / 57.294 |       1.00× |      20,000 → 20,000 |
|          10,000 | One hidden   |     69.456 / 80.073 |    46.248 / 52.017 |       1.50× |      40,000 → 20,000 |

With one hidden series at 10,000 rows per series, median synchronous update latency fell from 69.456 ms to 46.248 ms (33.41% lower), and materializations fell from 40,000 to 20,000 (50% lower). Both-visible cases retained the same materialization counts; their timings were slightly slower in this single observation. These timings exclude the scheduled render and are not timing gates or browser paint measurements.

---

## Optional component allocations (#56)

The item tooltip index no longer builds unused axis slots; disabled tooltip indexes are skipped by Chart. Default numeric tooltip values and default numeric/string-category Cartesian ARIA announcements are formatted on demand. Explicit and adaptive axis formats, custom callbacks, and complete accessibility tables retain eager formatting. The core full-resolution hit index is unchanged. The optional data table remains complete; #98 later defers browser DOM construction for large tables.

### Same-runner Chromium comparison

- **Source:** [profile-optional-components job](https://github.com/caeluslabs/ordinate/actions/runs/48316521220/job/148347286432), successful on 2026-12-09.
- **Revisions:** baseline `4318db2`, optimized `135653e`; both built with `pnpm build` and run with the identical `scripts/bench-optional.mjs`. Only whitespace, regression tests and documentation/workflow cleanup follow the measured revision.
- **Environment:** AMD EPYC 9V74 80-Core Processor; linux/x64; Node `v22.23.5`; Chromium `159.0.8154.6`.
- **Recorded:** baseline 2026-12-09T13:51:00.215Z; optimized 2026-12-09T13:51:12.492Z.
- **Method:** one fresh page per configuration; time initial load, data update and disposal (including `flush()` for load and update). Collect garbage using CDP before each heap/DOM snapshot. Report absolute JS heap used, not native memory or isolated library retained heap. Dispose drops the chart reference and checks that all chart-owned host elements are removed. These are single observations, not p50/p95 or timing gates.
- **Modes:** `off` (both disabled), `tooltip` (item tooltip only), `aria` (keyboard ARIA only), `both` (item tooltip and keyboard ARIA), `table` (both plus full data table).

|  Points | Mode    |  Initial (ms) |  Replace (ms) |  Dispose (ms) | Initial JS heap (MiB) | Replaced JS heap (MiB) | Disposed JS heap (MiB) | DOM nodes initial |        Table rows |
| ------: | ------- | ------------: | ------------: | ------------: | --------------------: | ---------------------: | ---------------------: | ----------------: | ----------------: |
|  10,000 | off     |   54.4 → 51.0 |   31.6 → 25.0 |     0.2 → 0.3 |           6.83 → 4.05 |            6.87 → 4.09 |            1.26 → 1.22 |             8 → 8 |             0 → 0 |
|  10,000 | tooltip |   57.4 → 39.9 |   39.7 → 24.2 |     0.4 → 0.3 |           6.83 → 5.48 |            6.87 → 5.51 |            1.27 → 1.26 |             8 → 8 |             0 → 0 |
|  10,000 | aria    |   68.9 → 41.9 |   47.6 → 24.7 |     0.3 → 0.3 |           7.97 → 4.70 |            8.02 → 4.72 |            1.29 → 1.27 |             9 → 9 |             0 → 0 |
|  10,000 | both    |   72.7 → 49.2 |   51.2 → 27.5 |     0.4 → 0.5 |           7.97 → 6.10 |            8.02 → 6.14 |            1.29 → 1.29 |             9 → 9 |             0 → 0 |
|  10,000 | table   |  115.5 → 99.6 | 110.7 → 107.1 |   11.5 → 11.5 |           9.02 → 7.66 |            9.06 → 7.70 |            1.32 → 1.32 |   50,019 → 50,019 |   10,000 → 10,000 |
| 100,000 | off     | 380.4 → 109.7 |  318.3 → 99.5 |     0.2 → 0.2 |         56.36 → 29.00 |          56.40 → 29.03 |            1.27 → 1.23 |             8 → 8 |             0 → 0 |
| 100,000 | tooltip | 375.5 → 184.0 | 329.6 → 145.1 |     0.3 → 0.4 |         56.37 → 42.58 |          56.40 → 42.62 |            1.27 → 1.26 |             8 → 8 |             0 → 0 |
| 100,000 | aria    | 603.3 → 175.4 | 467.3 → 174.1 |     0.3 → 0.4 |         68.16 → 35.15 |          68.21 → 35.19 |            1.29 → 1.27 |             9 → 9 |             0 → 0 |
| 100,000 | both    | 548.4 → 238.3 | 444.3 → 177.3 |     0.4 → 0.8 |         68.16 → 48.75 |          68.20 → 48.79 |            1.29 → 1.29 |             9 → 9 |             0 → 0 |
| 100,000 | table   | 948.6 → 736.8 | 968.0 → 787.0 | 115.0 → 110.8 |         78.21 → 64.41 |          78.25 → 64.46 |            1.32 → 1.32 | 500,019 → 500,019 | 100,000 → 100,000 |

At 100k points with both enabled, initial load fell from 548.4 ms to 238.3 ms and absolute JS heap from 68.16 MiB to 48.75 MiB. Full data-table mode retained all 100,000 rows (300,009 host elements and 500,019 document DOM nodes after load), with no pagination or truncation. After disposal, all host elements and table rows were removed in both revisions, and document DOM node counts returned to their pre-load levels. Pre-load JS heap was 714,192 bytes (baseline) and 715,320 bytes (optimized); after disposal JS heap remained about 1.2–1.3 MiB, so these measurements do not establish a memory leak or prove complete reclamation. Accessibility table DOM cost remained substantial in this historical comparison; #98 subsequently defers the large table DOM. This comparison supersedes the early prototype measurements from run 48313436616.

---

## Coordinated stacked-area sampling (#70)

Run `pnpm --filter @caelushq/ordinate build` and install Chromium as described below, then `node scripts/bench-stack-decimation.mjs`. The harness uses two complete aligned, positive, linear stacked areas (10k/100k rows per layer), an 800×400 CSS-pixel plot host at DPR 2, two warmups and seven timed samples. Data preparation and layout are outside compile timing; rendering measures real Canvas 2D draw plus pixel readback, not compositor presentation. Each sample checks the shared boundary, full anchor coverage and nonempty pixels. Compare the same harness on the previous full-path auto-mode runtime to avoid introducing full-resolution markers into the baseline.

Sampling preserves the union of each visible member's per-bucket cumulative-end extrema and endpoints, retaining original indices/order. With fixed sign per member and complete identical monotonic numeric x grids on linear axes, a start boundary is zero or another member's end, so identical samples retain identical shared linear geometry. Non-linear axes, null gaps, sign changes, duplicate or incompatible grids, curved or stepped lines, and mixed auto/off modes fall back to the original paths; full-resolution exports bypass sampling. Many independently varying members can require most or all points, limiting savings.

### Reference comparison

[Same-runner profile](https://github.com/caeluslabs/ordinate/actions/runs/48348460161/job/148462192692), 2026-12-09; baseline `e07fbc1`, candidate `10dc8b5`; AMD EPYC 9V74 80-Core Processor, linux/x64, Node v22.23.5, Chromium 159.0.8154.6. Two warmups and seven measured samples, timings in ms (p50 / p95). The profile benchmark and tests passed; entry/consumer size gates failed on that candidate. Later compiler deduplication does not change the sampled geometry, but timing measurements are specific to the measured revision.

| Points/layer | Vertices per boundary | Before compile | After compile | Before render |  After render |
| -----------: | --------------------: | -------------: | ------------: | ------------: | ------------: |
|       10,000 |        10,000 → 1,550 |    22.4 / 24.2 |   25.7 / 33.4 |   28.6 / 29.1 |   17.4 / 20.1 |
|      100,000 |       100,000 → 2,049 |  311.6 / 449.6 | 349.3 / 406.7 | 340.9 / 353.0 | 114.9 / 117.4 |

Each sample verified identical adjacent boundaries, full anchor count and nonempty pixels. Compilation still includes full-resolution anchors and geometry preparation; only the rendered path is sampled. Non-linear x/y axes retain full paths in this implementation. Final CI and size verification are separate from this reference measurement.

---

## Real browser rendering (#57)

Run `pnpm --filter @caelushq/ordinate build && pnpm exec playwright install --with-deps --only-shell chromium`, then `pnpm bench:browser`. Default workloads use 1k, 10k and 100k numeric line points, one warmup and five samples per size; `--quick` uses 1k and three samples, and `--stress` adds 1M points (high memory cost). The manually dispatched browser-performance workflow runs these workloads independently of ordinary CI.

Stages: initial load, changed pointer hover on the first datum, changed click selection on the last datum, resize, data replacement and theme update. The harness uses the built public entry and real Canvas 2D, DOM dispatch and optional components. Each stage asserts a new rendered revision, nonempty/changed pixels, expected datum hits or resize dimensions as appropriate. SVG geometry lookup and data generation are outside the timed stages.

- `syncMs`: synchronous action duration (constructor, dispatch, resize or update).
- `commitMs`: action through `Chart.flush()`, including scheduled commit.
- `frameOpportunityMs`: action through two subsequent requestAnimationFrame callbacks. This is a frame-opportunity proxy, not an actual compositor/presentation timestamp.
- `readbackMs`: real Canvas getImageData readback after the frame opportunity, including any outstanding raster work and copying pixels. It is not isolated raster CPU time.
- Long-task durations (where supported) are observed across the whole sample, including validation/geometry lookup, not attributed to individual stages.
- Post-GC JS heap before load, with the final sample mounted, and after disposal (CDP), not native/browser memory or proof of reclamation.

Report p50/p95 per metric; with five samples p95 is the maximum. Keep hardware, Chromium version, DPR and workload fixed for comparisons. The ordinary CI suite checks deterministic visual/functional results, never wall-clock budgets. #56 contains the separate 10k/100k optional-component before/after browser profile.

### Reference Chromium run

- **Source:** [profile-browser-fixtures job](https://github.com/caeluslabs/ordinate/actions/runs/48321125262/job/148363613843), successful on 2026-12-09.
- **Revision:** `abc504a` (production source identical to main `dd64e7e`).
- **Environment:** Intel(R) Xeon(R) 6975P-C; linux/x64, kernel `7.0.0-1018-aws`; Node `v22.23.5`; Chromium `159.0.8154.6`; 15.33 GiB system memory.
- **Recorded:** 2026-12-09T14:13:56.813Z; 1000x700; host 800x400 -> 840x420; DPR 2; one warmup and five measured samples per size.

All timings below are milliseconds. Frame opportunity is a double-rAF proxy, not measured display presentation.

|  Points | Stage       | Sync p50/p95 | Commit p50/p95 | Frame opportunity p50/p95 | Readback p50/p95 |
| ------: | ----------- | -----------: | -------------: | ------------------------: | ---------------: |
|   1,000 | initial     |    2.6 / 3.2 |      4.8 / 5.5 |               29.3 / 30.2 |        3.0 / 3.1 |
|   1,000 | hover       |    0.9 / 1.2 |      1.1 / 1.5 |               28.8 / 28.9 |        2.6 / 2.9 |
|   1,000 | selection   |    0.1 / 0.3 |      0.5 / 0.6 |               22.3 / 22.4 |        2.6 / 2.7 |
|   1,000 | resize      |    2.5 / 2.7 |      4.1 / 5.6 |               23.0 / 23.1 |        2.8 / 3.1 |
|   1,000 | replacement |    0.7 / 0.9 |      2.1 / 2.8 |               29.5 / 29.7 |        2.8 / 3.1 |
|   1,000 | theme       |    0.6 / 0.8 |      2.0 / 3.0 |               21.0 / 21.4 |        2.8 / 2.9 |
|  10,000 | initial     |    4.0 / 4.9 |    10.7 / 11.7 |               28.7 / 34.7 |        2.9 / 3.5 |
|  10,000 | hover       |    1.3 / 3.1 |      1.5 / 3.5 |               28.8 / 29.0 |        2.6 / 2.8 |
|  10,000 | selection   |    0.5 / 0.5 |      2.0 / 2.2 |               22.4 / 22.5 |        2.6 / 2.7 |
|  10,000 | resize      |    2.5 / 2.8 |     8.9 / 12.9 |               23.1 / 39.4 |        2.8 / 3.0 |
|  10,000 | replacement |    3.8 / 5.7 |    11.5 / 13.6 |               29.5 / 29.7 |        2.7 / 4.4 |
|  10,000 | theme       |    3.3 / 6.6 |    11.4 / 15.1 |               21.3 / 37.9 |        2.7 / 2.9 |
| 100,000 | initial     |  18.3 / 37.8 |  132.4 / 150.3 |             139.2 / 157.3 |        2.6 / 2.8 |
| 100,000 | hover       |    7.5 / 9.3 |      7.8 / 9.6 |               25.9 / 31.5 |        2.6 / 2.8 |
| 100,000 | selection   |    0.1 / 0.2 |    17.5 / 20.9 |               23.4 / 39.2 |        2.4 / 2.7 |
| 100,000 | resize      |    2.4 / 2.6 |   97.4 / 108.8 |             107.8 / 122.2 |        2.7 / 3.1 |
| 100,000 | replacement |  32.7 / 41.1 |  138.0 / 142.4 |             147.2 / 162.8 |        2.8 / 3.0 |
| 100,000 | theme       |  30.1 / 38.4 |  144.0 / 186.7 |             156.5 / 206.4 |        3.2 / 5.8 |

|  Points | Pre-load JS heap (MiB) | Mounted JS heap (MiB) | Disposed JS heap (MiB) | Observed long tasks |
| ------: | ---------------------: | --------------------: | ---------------------: | ------------------: |
|   1,000 |                   0.68 |                  2.52 |                   1.88 |                   0 |
|  10,000 |                   0.68 |                  7.32 |                   1.91 |                   0 |
| 100,000 |                   0.68 |                 53.71 |                   1.90 |     20 (100–204 ms) |

All measured stages passed the expected-hit, rendered-revision and pixel-change assertions. The original reference run stopped at 100k. See the [later 1M results](#record-preparation-and-million-point-stress-tests). The timings are a reference, not CI budgets. The 100k workload still spends substantial time on structural updates, even though interaction commits are much shorter. The post-disposal heap is not identical to the pre-load heap; these observations do not establish a leak or prove complete reclamation.

---

## Baseline (Phase 0 — Issue `#31`, commit pre-`#32`)

- **Built ESM sizes (`pnpm size`):**
  - `dist/index.js`: `51,896 B` gzip / `219,053 B` raw (budget `55,296 B`, `3,400 B` headroom)
  - `dist/internal.js`: `52,243 B` gzip / `221,757 B` raw (budget `55,296 B`, `3,053 B` headroom)

|    Points | `prepareData` p50/p95 | `layoutChart` p50/p95 | `compileScene` p50/p95 |      `hoverCommit` p50/p95 | `hitTestLookup` p50/p95 | `tooltipLookup` p50/p95 | Heap (MB) |
| --------: | --------------------: | --------------------: | ---------------------: | -------------------------: | ----------------------: | ----------------------: | --------: |
|   `1,000` |    `0.132 / 0.312 ms` |    `0.139 / 0.288 ms` |     `0.483 / 0.839 ms` |       `44.806 / 55.347 ms` |      `0.033 / 0.051 ms` |      `0.020 / 0.024 ms` |    `29.7` |
|  `10,000` |    `1.176 / 1.582 ms` |    `0.138 / 0.151 ms` |     `2.221 / 3.077 ms` |     `459.527 / 493.360 ms` |      `0.081 / 0.083 ms` |      `0.007 / 0.192 ms` |    `34.4` |
| `100,000` |    `6.825 / 6.848 ms` |    `0.146 / 0.184 ms` |   `33.569 / 48.887 ms` | `4,799.873 / 5,240.752 ms` |      `0.844 / 1.328 ms` |      `0.081 / 0.183 ms` |   `980.1` |

_Observation:_ Every hover commit at `10k` points takes **`459.5 ms` p50 / `493.4 ms` p95** because `Chart.commit()` re-runs `compileScene`, `buildTooltipIndex`, and `buildAriaModel` (including per-datum `Intl.NumberFormat` formatting for every point) on every pointer hover state transition.

---

## Phase 1 (Issue `#32` — Cached Base Scene & `Dirty.INTERACTION`)

- **Built ESM sizes (`pnpm size`):**
  - `dist/index.js`: `52,989 B` gzip / `224,083 B` raw (budget `55,296 B`, `2,307 B` headroom)
  - `dist/internal.js`: `53,303 B` gzip / `226,813 B` raw (budget `55,296 B`, `1,993 B` headroom)

|    Points | Baseline `hoverCommit` p50/p95 | Phase 1 `hoverCommit` p50/p95 | Speedup (p50 / p95) | Heap (MB) |
| --------: | -----------------------------: | ----------------------------: | ------------------: | --------: |
|   `1,000` |           `44.806 / 55.347 ms` |            `0.094 / 0.248 ms` |       `477× / 223×` |    `14.1` |
|  `10,000` |         `459.527 / 493.360 ms` |            `0.355 / 0.934 ms` |     `1,294× / 528×` |    `35.5` |
| `100,000` |     `4,799.873 / 5,240.752 ms` |            `3.076 / 3.876 ms` |   `1,560× / 1,352×` |   `282.8` |

---

## Phase 2 (Issue `#36` — Uniform Grid & Sorted Binary Search Spatial Indexing)

- **Built ESM sizes (`pnpm size`):**
  - `dist/index.js`: `57,285 B` gzip / `241,804 B` raw (budget `58,368 B`, `1,083 B` headroom)
  - `dist/internal.js`: `56,990 B` gzip / `243,041 B` raw (budget `57,344 B`, `354 B` headroom)

|    Points | `hitTestLookup` (baseline -> `#36`) | `tooltipLookup` (baseline -> `#36`) |      `hoverCommit` (`#32` -> `#36`) |
| --------: | ----------------------------------: | ----------------------------------: | ----------------------------------: |
|   `1,000` | `0.033 / 0.051 -> 0.000 / 0.005 ms` | `0.020 / 0.024 -> 0.001 / 0.007 ms` | `0.094 / 0.248 -> 0.088 / 0.190 ms` |
|  `10,000` | `0.081 / 0.083 -> 0.002 / 0.002 ms` | `0.007 / 0.192 -> 0.001 / 0.001 ms` | `0.355 / 0.934 -> 0.212 / 0.511 ms` |
| `100,000` | `0.844 / 1.328 -> 0.003 / 0.011 ms` | `0.081 / 0.183 -> 0.001 / 0.001 ms` | `3.076 / 3.876 -> 2.028 / 2.236 ms` |

---

## Phase 3 (Issue `#37` — Adaptive Screen-Space Line Decimation & Marker Suppression)

- **Built ESM sizes (`pnpm size`):**
  - `dist/index.js`: `58,556 B` gzip / `247,622 B` raw (budget `59,392 B`, `836 B` headroom)
  - `dist/internal.js`: `58,292 B` gzip / `248,859 B` raw (budget `59,392 B`, `1,100 B` headroom)

|    Points | `compileScene` (`#36` -> `#37`) |      `hoverCommit` (`#36` -> `#37`) | Heap (`#36` -> `#37`) | Full-res `ariaItems` |
| --------: | ------------------------------: | ----------------------------------: | --------------------: | -------------------: |
|   `1,000` |       `0.572 -> 0.540 ms` (p50) | `0.088 / 0.190 -> 0.011 / 0.228 ms` |     `14.5 -> 11.8 MB` |              `1,000` |
|  `10,000` |       `2.392 -> 2.033 ms` (p50) | `0.212 / 0.511 -> 0.008 / 0.094 ms` |     `76.0 -> 65.2 MB` |             `10,000` |
| `100,000` |     `42.348 -> 25.283 ms` (p50) | `2.028 / 2.236 -> 0.014 / 0.092 ms` |   `409.9 -> 305.4 MB` |            `100,000` |

## Interaction geometry overlay benchmark (follow-up to #43)

Run after building the package:

```bash
pnpm build
node scripts/bench-hit-test.mjs
```

The benchmark uses synthetic scenes with 10k and 100k circle marks, and reports p50/p95 wall-clock timings for:

- base grid construction including the first query;
- style-only linking and geometry overlay linking with 1, 64, 1k and 10k changed marks;
- first overlay query (including lazy grid creation where applicable);
- batches of 1,000 cached hit-test queries.

Scene allocation and setup are outside each timed interval. The script performs three warmups and 15 measured iterations per operation. Results are informational, not timing-based CI assertions; compare runs on the same hardware and runtime. The previous neutral-scene lookup baseline above does not measure overlay linking.

## Large-table disclosure (#98)

See [the design decision](decisions/large-semantic-tables.md). `node scripts/bench-optional.mjs --tables-only` profiles the existing chart workload at 10k/100k points with a closed disclosure and with immediate expansion, then replacement and disposal. All snapshots use controlled CDP garbage collection. These are single observations, not timing gates, and JS heap does not measure native DOM memory. The complete formatted model remains resident in either mode; opening the disclosure restores the original full-table DOM cost. The expanded case includes native toggle scheduling. The earlier #56 full-table figures above are historical context, not a controlled same-revision baseline.

### Same-build reference observations

[Browser CI job](https://github.com/caeluslabs/ordinate/actions/runs/48354847757/job/148485092634), 2026-12-09, runtime `f717e2a`; AMD EPYC 9V45 96-Core Processor, linux/x64, Node v22.23.5, Chromium 159.0.8154.6. The browser job passed; the independent verification job reported benchmark-script formatting. The historical #56 eager table measurements used a different runner and revision.

|  Points | Disclosure | Initial (ms) | Replace (ms) | Dispose (ms) | Initial heap (MiB) | Replaced heap (MiB) | Disposed heap (MiB) | DOM nodes | Host elements |    Rows |
| ------: | ---------- | -----------: | -----------: | -----------: | -----------------: | ------------------: | ------------------: | --------: | ------------: | ------: |
|  10,000 | Closed     |         59.9 |         40.7 |          0.5 |               7.18 |                7.23 |                1.30 |        20 |             4 |       0 |
|  10,000 | Expanded   |         63.2 |         70.7 |          9.9 |               7.66 |                7.70 |                1.32 |    50,030 |        30,011 |  10,000 |
| 100,000 | Closed     |        235.7 |        201.8 |          0.5 |              59.81 |               59.86 |                1.30 |        20 |             4 |       0 |
| 100,000 | Expanded   |        546.7 |        608.1 |         97.0 |              64.42 |               64.46 |                1.32 |   500,030 |       300,011 | 100,000 |

At 100k points, the closed disclosure uses 20 document DOM nodes and four host elements instead of 500,030 nodes and 300,011 elements when expanded; initial JS heap is about 4.60 MiB lower. Closed load and replacement take 235.7 ms and 201.8 ms, compared with 546.7 ms and 608.1 ms for immediate expansion. The complete table is available on demand, not sampled. Closed disposal removes all chart-owned nodes and takes 0.5 ms in both sizes. After disposal, document DOM node counts return to six or seven and heap to roughly 1.3 MiB, compared with 717,504 bytes before initialization; this does not establish complete reclamation or a leak. Actual assistive technology interoperability still needs manual testing.
