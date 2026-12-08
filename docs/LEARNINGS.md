# Learnings

One line per mistake an agent made (or easy-to-miss rule), with the rule and why it exists. Append new entries when a correction happens instead of duplicating [AGENTS.md](../AGENTS.md).

- **Use radians starting at 0 = 12 o'clock, increasing clockwise (polar/arc angles).** Reason: `arcPath` and `hitTest` share that convention; mixing it up with math/Canvas `0 = 3 o'clock` rotates pie/donut arcs by 90°.
- **Keep encoding channels `x` and `y` physical, even for horizontal bars.** Reason: `transpose: true` puts categories on `y` and values on `x`; flipping channel names creates inconsistent scale/layout lookups.
- **Do not auto-format `packages/core/src/api/**` — keep its style verbatim.** Reason: `.prettierignore` and `eslint.config.mjs` intentionally exclude the normative contract directory.
- **Always edit `ordinate-api.d.ts` and `check.ts` together (including `@ts-expect-error` cases).** Reason: `pnpm typecheck` validates the public API contract via `check.ts`, ensuring illegal combinations stay compile errors.
- **Include `.js` extensions on all relative imports.** Reason: The package uses ESM (`"type": "module"`) and TypeScript checks extensioned imports for runtime compatibility.
- **Keep all DOM access inside `packages/core/src/adapter/` and `apps/`.** Reason: Everything above the graphics adapter must stay pure, SSR-safe, and testable in Node without a browser.
