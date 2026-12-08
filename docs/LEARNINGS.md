# Learnings

One line per real mistake or non-obvious pitfall discovered in this repository, with the rule and why it exists. Append new entries when a regression or correction happens — do not duplicate baseline rules from [AGENTS.md](../AGENTS.md).

- **Do not use `Object.assign(target, mergeObject(target, patch))` when resetting keys to `null`.** Reason: `Object.assign` never deletes keys absent from the merged object, which left stale `smooth: true` behind on shorthand `series` patches (`patch.ts`). Always reassign `target = mergeObject(target, patch)`.
- **Never rely on `export type *` in `src/index.ts` when `tsup` bundles `.d.ts` files.** Reason: `rollup-plugin-dts` strips `type` from `declare class`/`declare function` bindings, emitting runtime value exports (`export { Chart }`) for an empty JS bundle. Use pure `export type` aliases while type-only, and verify with `scripts/check-dist.mjs`.
- **Validate color tokens, `locale`/`Intl` options, and unsupported features synchronously before mutating `Chart` state.** Reason: Throwing only inside async `commit()` breaks atomic `update()` rollback and leaves `rawOptions`/`canonical` poisoned.
- **Keep `layoutChart` and `compileScene` on the same `resolveAxisTicks` helper.** Reason: Applying explicit `min`/`max` or category `format` in only one stage causes layout tick measurements to drift from rendered labels.
- **Do not reject omitted `aria` while `aria` is unimplemented.** Reason: `aria` defaults to `{ enabled: true, keyboard: true, dataTable: false }` when omitted; only reject explicit opt-in (`aria: true` or an `aria` object) until DOM ARIA lands.
- **Use `role="region"` (with `aria-roledescription="chart"`) instead of `role="img"` when rendering `aria.dataTable`.** Reason: WAI-ARIA 1.2 marks `role="img"` children presentational, which hides descendant `<table>` semantics from screen readers.
- **Restore `prevCursor` in `dom-host.ts` when clearing hover cursor (`setCursor('')`), not only in `dispose()`.** Reason: Writing `''` clobbers any inline cursor style the caller already had on the container element.
