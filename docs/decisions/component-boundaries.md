# Component boundaries (Issue #60)

**Status:** proposed in #60; measurements below will be recorded from the same-runner comparison.

## Decision

- Keep axes (including grid and category labels), title/subtitle, legend (including visibility interaction), and reference-line annotations in core. These features already work on a minimal modular chart without registrations, including explicitly configured options. Their named registrations are compatibility descriptors, not capability switches. Do not break existing charts merely to remove code.
- Tooltip and ARIA are optional. Explicitly enabled options require the corresponding registration in `/core`; omitted options do not require registration. Root and `/all` retain their existing defaults. The registered implementations include both model/index logic and their browser DOM overlays. Omitted modules do not include the overlay implementation; pointer/click dispatch and selection remain core.
- Create overlays lazily on the first non-null state, using the chart's registry, so successful registration followed by an update works on an existing modular chart. Custom hosts still receive their existing renderer-agnostic state interface. Shared positioning/cursor cleanup stays in the core host. The unstable internal host helper retains its full-overlay behavior.
- Preserve registered IDs, idempotence, atomic installation, root/all defaults, ESM/CJS class identity, exports and declarations. No new runtime dependencies or budget changes.

## Evidence

The comparison builds the same baseline and candidate with the same Node, esbuild and gzip configuration. Six existing budget fixtures remain unchanged; independent registrations additionally report minified raw/gzip sizes and retained esbuild chunk contributions. Unminified bundle symbol checks verify absence of the tooltip/ARIA overlay factories in minimal and unrelated-component consumers, not merely byte differences.

Reference comparison pending.

## Consequences

The four compatibility descriptors still add a few registration bytes without removing their layout code when omitted. A future explicit opt-in redesign would need a separate compatibility decision, not a silent change in #60. Large accessibility table DOM allocation remains tracked in #98.
