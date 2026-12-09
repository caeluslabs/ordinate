# Component boundaries (Issue #60)

**Status:** proposed in #60, including explicit entry-budget redistribution for review.

## Decision

- Keep axes (including grid and category labels), title/subtitle, legend (including visibility interaction), and reference-line annotations in core. These features already work on a minimal modular chart without registrations, including explicitly configured options. Their named registrations are compatibility descriptors, not capability switches. Do not break existing charts merely to remove code.
- Tooltip and ARIA are optional. Explicitly enabled options require the corresponding registration in `/core`; omitted options do not require registration. Root and `/all` retain their existing defaults. The registered implementations include both model/index logic and their browser DOM overlays. Omitted modules do not include the overlay implementation; pointer/click dispatch and selection remain core.
- Create overlays lazily on the first non-null state, using the chart's registry, so successful registration followed by an update works on an existing modular chart. Custom hosts still receive their existing renderer-agnostic state interface. Shared positioning/cursor cleanup stays in the core host. The unstable internal host helper retains its full-overlay behavior.
- Preserve registered IDs, idempotence, atomic installation, root/all defaults, ESM/CJS class identity, exports and declarations. No new runtime dependencies or consumer-budget changes. A measured entry-budget redistribution is documented below.

## Evidence

The comparison builds the same baseline and candidate with the same Node, esbuild and gzip configuration. Six existing budget fixtures remain unchanged; independent registrations additionally report minified raw/gzip sizes and retained esbuild chunk contributions. Unminified bundle symbol checks verify absence of the tooltip/ARIA overlay factories in minimal and unrelated-component consumers, not merely byte differences.

Reference: [same-runner comparison job](https://github.com/caeluslabs/ordinate/actions/runs/48334496633/job/148411645076), 2026-12-09; baseline `bace3ff`, extracted runtime `ab13801`; Node `v22.23.5`, esbuild `0.28.2`, gzip level 9. Run `node scripts/bench-component-bundles.mjs` after building the core to reproduce all nine fixtures, including retained-input metafiles. Both overlay CSS markers appeared in **every** baseline consumer. After extraction:

| Fixture       | Before gzip (B) | After gzip (B) | Delta (B) | Before raw (B) | After raw (B) | Tooltip DOM | ARIA DOM |
| ------------- | --------------: | -------------: | --------: | -------------: | ------------: | ----------- | -------- |
| root          |          44,574 |         44,448 |      -126 |        131,551 |       131,875 | yes         | yes      |
| minimal       |          38,161 |         36,668 |     -1493 |        114,121 |       110,142 | no          | no       |
| axis          |          38,186 |         36,686 |     -1500 |        114,166 |       110,187 | no          | no       |
| legend        |          38,185 |         36,686 |     -1499 |        114,170 |       110,191 | no          | no       |
| title         |          38,186 |         36,687 |     -1499 |        114,168 |       110,189 | no          | no       |
| annotations   |          38,187 |         36,688 |     -1499 |        114,180 |       110,201 | no          | no       |
| tooltip       |          39,951 |         39,362 |      -589 |        118,709 |       117,215 | yes         | no       |
| a11y          |          39,701 |         38,800 |      -901 |        118,259 |       116,098 | no          | yes      |
| allComponents |          41,436 |         41,321 |      -115 |        122,679 |       123,005 | yes         | yes      |

The minimal consumer drops 1,493 B gzip (3.91%) and 3,979 B minified raw. Root gzip drops 126 B despite a 324 B raw increase; registering only tooltip or only ARIA eliminates the other overlay. The four compatibility registrations add only registration overhead. Retained-input byte contributions are in the linked job JSON; built chunk filenames differ between revisions and are not source-module identifiers.

### Explicit entry-budget redistribution

The standalone unminified entry metric counts all reachable local chunks, even when a consumer can tree-shake them. Before #60, `dist/core.js` was 53,552 B gzip and `dist/components.js` was 12,811 B (PR #102, [CI 48332587794](https://github.com/caeluslabs/ordinate/actions/runs/48332587794)). After extraction they measure 49,589 B and 14,580 B respectively. Core shrinks 3,963 B while components grows 1,769 B. Their combined measured size falls 2,194 B; the original standalone component ceiling of 13,312 B and cumulative limit of 13,801 B both fail because the code has changed ownership.

Under [bundle-size regression policy](bundle-size-regression-policy.md) decision 5, transfer exactly the measured 1,769 B component increase from core to components in both the historical baseline allocation and absolute ceiling. This is an explicit, reviewed boundary transfer, not a general rebaseline or fresh growth allowance.

| Entry      | Old baseline (B) | New baseline (B) | Old ceiling (B) | New ceiling (B) | Measured gzip (B) | New headroom (B) |
| ---------- | ---------------: | ---------------: | --------------: | --------------: | ----------------: | ---------------: |
| core       |           52,018 |           50,249 |          55,296 |          53,527 |            49,589 |            2,708 |
| components |           11,753 |           13,522 |          13,312 |          15,081 |            14,580 |              501 |
| Combined   |           63,771 |           63,771 |          68,608 |          68,608 |            64,169 |                — |

The sum of entry baselines and ceilings is unchanged; all other entries, all six consumer baselines and ceilings, and the 2,048 B / 1,024 B cumulative allowances remain untouched. The components entry retains precisely its previous 501 B absolute headroom. No check or fixture is disabled. This ADR applies the existing policy to the changed ownership boundary; it does not supersede the policy's enforcement procedure.

## Consequences

The four compatibility descriptors still add a few registration bytes without removing their layout code when omitted. A future explicit opt-in redesign would need a separate compatibility decision, not a silent change in #60. Large accessibility table DOM allocation remains tracked in #98.
