# Performance and bundle audit · 17 December 2026

See the [subsequent optimization results](BENCHMARKS.md#december-17-optimization-results) for the updated measurements.

Audited [3dd0c68](https://github.com/caeluslabs/ordinate/commit/3dd0c68b5fe12ece8655237a07181cbf69116d87) against the 0.8.0 release commit `a0dc74f`. The new series are present on main. The package manifest still says 0.8.0. The audit changes measurement tools only.

**First priorities** are reducing allocations during line compilation and recovering space in the components bundle. The six new compilers add 10,971 B to the default minified gzip consumer while Bar + Canvas grows by 326 B. Paired runs show no comparable slowdown in the million-point line workload. A separate measurement found the browser harness holding 47.35 MiB of extra data.

## Targets

The goals below are engineering targets. The repository enforces the separate bundle budgets further down. KB means 1,000 bytes and MiB means 1,048,576 bytes.

| Metric                                | Local result |      Goal | Assessment                                         |
| ------------------------------------- | -----------: | --------: | -------------------------------------------------- |
| 100k record preparation, median       |      1.93 ms |     ~2 ms | Recovered                                          |
| 1M record-line compile, p95           |     56.92 ms |    <50 ms | 6.92 ms over                                       |
| 1M synchronous initialization, median |       9.9 ms |    <35 ms | Within                                             |
| 1M theme commit, median               |       1.6 ms |    <10 ms | Within                                             |
| 1M first hover, median                |       7.5 ms |     <4 ms | 3.5 ms over                                        |
| 1M resize, median                     |      25.7 ms |    <16 ms | 9.7 ms over                                        |
| 1M replacement, median                |      33.6 ms |    <25 ms | 8.6 ms over                                        |
| 1M mounted page after GC, isolated    |    86.44 MiB |  <120 MiB | Within after settling, transient overage on update |
| Root consumer gzip                    |     66,703 B | <60,000 B | 6,703 B over                                       |
| Bar + Canvas gzip                     |     36,668 B | <35,000 B | 1,668 B over                                       |

## Line performance

Apple M4, 16 GiB, macOS arm64, Node 22.23.5, pnpm 12.26.0, Chromium 160.0.8195.19. Built ESM, animation off. Each cell below is the median of three independent run medians, in milliseconds. The last column is the median of three run maxima at 1M. Each standard run warms once and measures five times at 100k and 1M. Five-sample p95 equals the maximum. Use the longer profile below for compile tails.

| Workload                          |    1k |   10k |  100k |     1M | 1M typical max |
| --------------------------------- | ----: | ----: | ----: | -----: | -------------: |
| Node record preparation           | 0.077 | 0.196 | 1.933 | 18.559 |         43.366 |
| Node layout                       | 0.043 | 0.039 | 0.043 |  0.042 |          0.048 |
| Node compile                      | 0.340 | 0.665 | 3.340 | 54.810 |         57.103 |
| Chromium initial synchronous work |   1.2 |   1.3 |   1.6 |    9.9 |           15.9 |
| Initial Canvas commit             |   2.4 |   3.4 |   6.4 |   39.1 |           45.4 |
| First hover                       |   0.8 |   0.7 |   1.8 |    7.5 |           12.0 |
| Selection                         |   0.2 |   0.2 |   0.2 |    0.2 |            0.2 |
| Resize                            |   1.8 |   2.0 |   4.3 |   25.7 |           34.7 |
| Replace data                      |   1.0 |   1.3 |   4.6 |   33.6 |           37.2 |
| Theme                             |   0.3 |   0.3 |   0.4 |    1.6 |            1.8 |

Node uses records and approximate text metrics. Chromium uses numeric pairs, a public Chart, item tooltips, keyboard accessibility and an 800×400 host resized to 840×420 at DPR 2. Commit includes synchronous work through `flush()`. Frame timing and pixel readback are separate. Node and browser results cannot be added together.

### Release comparison and CPU evidence

The December 15 report recorded 36.17 ms median compilation. To check the apparent increase, I built the previous release with the same dependencies and alternated three runs of each revision.

| 1M workload (ms)                             | 0.8.0 | Current |
| -------------------------------------------- | ----: | ------: |
| Standard headless compile, median of medians | 55.06 |   55.07 |
| Extended compile only, pooled p50            | 56.16 |   56.07 |
| Extended compile only, pooled p95            | 57.06 |   56.92 |
| Initial Canvas commit                        |  40.8 |    37.6 |
| First hover                                  |   7.3 |     7.2 |
| Resize                                       |  26.3 |    26.7 |
| Replacement                                  |  34.0 |    33.6 |
| Theme                                        |   1.5 |     1.5 |

The extended test reuses prepared data and layout, with five warmups and 50 timed compiles per process. Each revision had three samples below 40 ms out of 150. Small changes in the paired browser runs are within observed variation. The comparison does not establish a regression from the six new series.

- A separate Node CPU profile of the current extended run recorded 2,635 samples including setup. The line compiler accounted for 1,286 self samples (48.8%), garbage collection 957 (36.3%) and decimation 120 (4.6%). A separate GC trace logged 53 mark-compacts with median pause 22.21 ms. These are process-wide observations. They do not establish that one allocation caused every pause.
- [Line projection](../packages/core/src/compile/series/line.ts) allocates x, y, value and index columns for records, totaling 28,000,000 bytes per full compile at 1M. Complete numeric tuples reuse the value column, leaving 20,000,000 bytes. Projection, [decimation](../packages/core/src/compile/decimate.ts) and rounding still visit the input. Reducing the final path alone leaves this cost in place.
- [Chart commit](../packages/core/src/chart/chart.ts) clears the line cache on layout changes. At 1M the synchronous resize call took 0.7 ms and replacement took 8.7 ms. Most elapsed time came after the initial calls. Theme changes reuse geometry.
- The first full-resolution anchor lookup including index creation took 8.53 ms. Warm lookup took 0.016 ms and warm tooltip resolution 0.017 ms. A separate synthetic 1M-circle scene took 35.55 ms cold and 0.007 ms warm. The latter is a shape-index stress case, separate from the line. The 100k overlay benchmark measured 3.43 ms for a base build and 0.43 ms for style-only relinking.

### Browser memory and task attribution

The standard run measures the page after replacement and theme change. Its callbacks share a scope with chart listeners. Holding the chart open also kept the old input and last pixel readback reachable. Waiting one second alone left the standard reading unchanged. Clearing the benchmark references after validation changed the result as follows.

| 1M post-GC reading |   JS heap | Backing storage |   Combined |
| ------------------ | --------: | --------------: | ---------: |
| Historical harness | 86.05 MiB |       47.73 MiB | 133.79 MiB |
| Isolated fixture   | 44.09 MiB |       42.35 MiB |  86.44 MiB |

The difference matches the independently measured 44,000,000-byte input and 1,680 × 840 × 4-byte readback. The rounded component values can differ from the combined sum. This is a correction to measurement, with no change in runtime memory use. Both readings include the page and the current input. Neither covers native Canvas or whole-process memory.

A separate Chromium probe tracked input arrays with weak references across five replacements. In three runs the page measured 1.14 MiB before input, 43.11 MiB with input alone, 85.65 MiB after mounting and 165.81 MiB immediately after the first replacement. After one idle second only the new input remained at 85.70 MiB. The second replacement reached 165.94 MiB, the fifth settled at 85.99 MiB and disposal left 2.01 MiB, no live input arrays and no host children. These samples show temporary overlap. They cannot bound peak memory or exclude a longer-term leak.

The original observer also included the task creating two million tuples. It registered long tasks in 15/15 trials (96–118 ms). Starting observation after setup reduced this to 4/15 trials (50–80 ms) in three isolated runs. Remaining tasks can include the harness's SVG export and validation. No individual commit is assigned a long task from these counts. The opt-in `--isolate-fixture` flag separates this series from historical comparisons. The default CI workload stays unchanged.

### Linux comparison

[Main CI performance run](https://github.com/caeluslabs/ordinate/actions/runs/49902859290) used AMD EPYC 9V74. Only one of seven previous reports matched CPU, platform, Node and Chromium (`67054c7`). Medians in milliseconds were as follows.

| Metric         | Earlier matching runner | Current runner |
| -------------- | ----------------------: | -------------: |
| Prepare        |                   39.16 |          47.03 |
| Compile        |                   97.21 |         109.32 |
| Initial commit |                    80.4 |          142.1 |
| Hover          |                    15.8 |           31.5 |
| Resize         |                    76.3 |           84.7 |
| Replacement    |                    79.4 |           97.4 |

These increases warrant a repeat on a consistent runner. The actual release build ran on a different processor. A single matching comparison and variable hosted hardware are insufficient for a blocking timing threshold.

## All 13 series

The table pairs rendering costs with the minified gzip consumer that registers just that series and Canvas. The first ten fixtures use 1,000 and 10,000 inputs. Pie and radar use 50 categories each and gauge uses one value, shown in the small column. Timing units are ms. Browser columns cover construction through flush, with a separate total including a forced full-canvas readback. Readback is a diagnostic of pending drawing and transfer work. Normal frames do not require it.

| Type        | Small Canvas p50 | 10k Node total p50 | 10k Canvas p50 | 10k Canvas max | 10k with readback p50 | Gzip B |
| ----------- | ---------------: | -----------------: | -------------: | -------------: | --------------------: | -----: |
| line        |              1.4 |              0.802 |            2.1 |            2.5 |                   9.7 | 38,671 |
| scatter     |              1.3 |              2.256 |            3.8 |            9.5 |                  13.4 | 35,863 |
| bar         |              3.3 |              4.881 |           25.5 |           26.1 |                  41.9 | 36,668 |
| rangeBar    |              3.4 |              4.962 |           26.7 |           36.3 |                  32.5 | 37,752 |
| rangeArea   |              2.9 |               5.43 |           23.7 |           24.9 |                  31.3 | 38,511 |
| candlestick |              4.1 |              9.476 |           40.5 |           61.8 |                  42.6 | 37,484 |
| waterfall   |                4 |              8.694 |           40.1 |           45.2 |                  41.8 | 37,994 |
| boxplot     |              5.1 |             20.401 |           66.8 |           74.9 |                    79 | 38,712 |
| heatmap     |                3 |               2.95 |           25.1 |           29.3 |                  37.9 | 36,844 |
| histogram   |              0.7 |              0.282 |            0.9 |            1.3 |                   2.1 | 37,568 |
| pie         |              0.9 |                  — |              — |              — |                     — | 36,436 |
| radar       |                1 |                  — |              — |              — |                     — | 36,798 |
| gauge       |              0.5 |                  — |              — |              — |                     — | 37,279 |

Each Node row uses three warmups and 15 samples of normalization through scene compilation with anchor-count checks. Chromium uses two warmups and seven samples per type, checking pixels and teardown. Inputs are generated before timing. These are synthetic dense workloads on a single 800×400 plot at DPR 2. Bar-like charts and range area use category labels, the heatmap has one row, and the histogram has 50 bins. Results include the cost of the chosen input shape.

- **Box plot** took 7.12 ms to normalize and 11.68 ms to compile at 10k groups of five raw observations. The [compiler](../packages/core/src/compile/series/boxplot.ts) sorts each group and creates multiple marks. Compare precomputed summaries separately before optimizing quartile selection. Candlestick and waterfall also have high commit costs.
- **Histogram** took 26.40 ms median for 1M observations and 50 equal-width bins in Node, including 26.28 ms normalization. [Binning](../packages/core/src/compile/series/histogram.ts) copies observations, scans for extrema and binary-searches edges even for uniform bins. This is O(n log b) for n inputs and b bins. A direct index with an edge correction is worth testing against explicit thresholds and exact zero crossings.
- **Stacked area** at 100k points per series, two series, retained 2,049 vertices per boundary. Median compile was 9.6 ms and draw plus forced readback was 53.6 ms. Shared boundaries and 200k anchors were checked. Profile Canvas separately from geometry.
- **Title updates** reread 20,000 records for two 10k stacked bar series. Synchronous p50 was 18.96 ms with both visible and 23.22 ms with one hidden. Check the [update path](../packages/core/src/chart/chart.ts) before extending reuse beyond theme changes. Data arrays are shared by the [snapshot contract](../packages/core/src/chart/patch.ts), so reference equality alone cannot prove values stayed constant.
- **Record keys and formatting** were smaller costs. Normalizing 100k shared records for one and three series took 8.02 and 7.46 ms with no tracked key or flattened arrays. The 1M formatting probe measured 0.65 ms to construct a tooltip index and 2.67 ms for the lazy ARIA model. These timings exclude iterating the entire model.
- **Accessibility table** at 100k points was the biggest optional cost. One Chromium probe measured 9.0 ms replacement with both tooltip and ARIA disabled, 9.2 ms with both enabled, 46.3 ms with the table collapsed and 280.3 ms expanded. Opening created 100k rows and 500,030 document nodes in total. Collapsed mode created no table rows but still computed cell data. Disposal of the open table took 71.2 ms. Preserve keyboard access and complete table semantics when testing deferred cell formatting.

## Bundle breakdown

All seven entry checks and six guarded consumer fixtures passed locally and in [Linux verification](https://github.com/caeluslabs/ordinate/actions/runs/49902859206/job/153794474782). Numbers are gzip bytes. Entry checks combine reachable unminified ESM chunks. Consumers are browser builds minified by esbuild 0.28.2. Effective room is the smaller of absolute and cumulative allowances, evaluated on Linux. The growth limits remain 2,304 B per entry and 1,280 B per consumer.

| Entry or consumer                   |  Local |  Linux | Effective Linux room |
| ----------------------------------- | -----: | -----: | -------------------: |
| index.js                            | 93,489 | 93,879 |                  329 |
| core.js                             | 48,638 | 48,855 |                  297 |
| series.js                           | 33,223 | 33,392 |                  656 |
| components.js                       | 24,917 | 25,027 |               **61** |
| renderers.js                        |  8,302 |  8,337 |                  879 |
| all.js                              | 93,491 | 93,884 |                  324 |
| internal.js                         | 95,598 | 96,000 |                  256 |
| Root                                | 66,703 | 66,962 |                  622 |
| Bar + Canvas                        | 36,668 | 36,805 |                  594 |
| Line + Canvas                       | 38,671 | 38,835 |                  599 |
| Bar + Canvas + tooltip              | 39,737 | 39,887 |                  481 |
| Bar + Canvas + accessibility        | 39,108 | 39,251 |                  451 |
| Bar + Canvas + four core components | 36,761 | 36,895 |                  584 |

### Where the bytes go

| Local consumer                                     | Raw minified B | Gzip B | Brotli B |
| -------------------------------------------------- | -------------: | -----: | -------: |
| Chart core only                                    |         90,455 | 32,878 |   29,831 |
| Core + Canvas, no series                           |         95,447 | 34,974 |   31,663 |
| Bar + Canvas                                       |         99,461 | 36,668 |   32,959 |
| All series + Canvas                                |        159,067 | 56,226 |   48,174 |
| All series + Canvas + axis, tooltip, accessibility |        171,691 | 61,320 |   52,491 |
| Full default                                       |        185,815 | 66,703 |   57,052 |

The first two rows are controls. The full default consumer grew 19.7% from 55,732 B on 0.8.0. Bar + Canvas grew 0.9% from 36,342 B. The minified core plus Canvas already occupies 34,974 B of the proposed 35,000 B bar budget. The largest shared costs matter more than the 1,694 B difference from adding bar. Measured independently on Bar + Canvas, tooltip adds 3,069 B, animation 3,016 B, accessibility 2,440 B and zoom 1,345 B. Deltas include shared code and compression effects and cannot be summed.

For source attribution, the component benchmark also bundles TypeScript directly. The core source build produced 90,439 raw minified bytes. The largest contributions are chart lifecycle (19,593 B), normalization (12,835 B), scene compilation (9,492 B), layout (7,140 B) and data engine (7,128 B), together 62.1%. The full source build also highlights boxplot (8,499 B), reconciliation (8,028 B) and waterfall (7,293 B). These are diagnostic esbuild output bytes. Only package imports count toward consumer budgets.

The npm dry run contained 97 files, 606,654 B packed and 2,680,265 B unpacked. Source maps account for 1,496,338 B unpacked (55.8%). Removing maps would affect debugging and installation size without reducing the normal browser consumer. No runtime dependencies, budget limits or package exports changed.

## Recommended order

1. **Recover components headroom.** Measure every change on Linux. Inspect the dependencies reachable from zoom and tooltip, starting with scale and tick resolution. Keep validation, interaction and modular checks intact. Aim for at least 512 B spare on Linux before adding component features.
2. **Reduce repeated projection allocations.** Prototype reuse of scratch storage and identity indices for complete dense lines. Preserve the previous scene for animation, retained anchors, hover, clipping, selection, null gaps and exact SVG export. Re-run the 150-sample comparison and GC trace. Success means compile p95 below 50 ms and resize below 16 ms without increased retained memory.
3. **Separate first interaction from steady state.** Evaluate a monotonic-x lookup for dense lines with painter-order ties and clipping tests. Keep the general grid for unordered points. Measure first hover, misses and repeated queries together.
4. **Eliminate repeated work on structural edits.** Measure title-only updates and closed-table formatting first. Compare raw and precomputed box plots. Keep full accessibility and public data semantics in the acceptance checks.
5. **Improve trend quality.** Seed a separate isolated history on consistent hosts before making timing checks blocking. Report sustained memory, immediate post-update readings and transient peaks separately. The current post-GC samples cannot measure peak allocation.

## Reproduce

Run sequentially from the repository root with the locked dependencies and Playwright Chromium installed. Save each JSON result independently. For timing comparisons use three new processes per version. The default series run measures all types and a 1M histogram. The line-only mode emits the 50 individual observations. Pool those across runs and take nearest-rank percentiles. Keep profiling runs separate from timing samples.

```sh
pnpm build
pnpm size
pnpm check:dist
node scripts/bench-component-bundles.mjs
(cd packages/core && npm pack --dry-run --ignore-scripts --offline --json)
node scripts/bench.mjs --stress --json
node scripts/bench-browser.mjs --stress
node scripts/bench-browser.mjs --stress --isolate-fixture
node scripts/bench-retention.mjs
node scripts/bench-series.mjs
node scripts/bench-series.mjs --browser
node scripts/bench-series.mjs --line-only
node --cpu-prof --cpu-prof-dir=/tmp scripts/bench-series.mjs --line-only
node --trace-gc scripts/bench-series.mjs --line-only
node scripts/bench.mjs --stress --profile-format --json
node scripts/bench-hidden-update.mjs
node scripts/bench-record-keys.mjs
node scripts/bench-hit-test.mjs
node scripts/bench-stack-decimation.mjs
node scripts/bench-optional.mjs
```

For the paired release comparison, extract `git archive a0dc74f` into a separate directory, install the same locked dependencies, build there and copy the new `bench-series.mjs` into its scripts directory. Run each browser command from the corresponding checkout root so its harness serves that build. Alternate the two versions. CI history and raw stress reports came from the linked performance run's `performance-history` and `browser-performance` artifacts.
