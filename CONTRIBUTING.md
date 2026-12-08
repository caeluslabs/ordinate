# Contributing

1. `pnpm install`
2. Make a change with tests. Logic above the graphics adapter is pure and is tested without a DOM.
3. Run `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm size && pnpm check:dist`.
4. Run `pnpm changeset` for any user-facing change.

## The contract is the source of truth

`packages/core/src/api` holds `ordinate-api.d.ts` and `check.ts`. Change it deliberately, update `check.ts` in the same commit (including `@ts-expect-error` cases for what must stay illegal), and keep changes additive or explicitly versioned. Decisions that change the design go in `docs/decisions` or `docs/design/v0.4-amendments.md`.

## Adding a chart type

A type is done when all of these exist:

1. A type in `ordinate-api.d.ts`, plus `check.ts` entries including expected failures.
2. A composition recipe and a row in the mapping table (`docs/decisions/composition-taxonomy.md`), tested in `model/model.test.ts`.
3. Unit tests for its data handling and geometry.
4. A visual test and a gallery example.
5. `type` versus `preset` decided by the rule in the amendments (A5).

## Principles

- No runtime dependencies in the core. D3 modules only inside a family entry, behind an interface.
- Never silently accept invalid configuration, and never silently fall back to a different format or renderer.
- Errors are `OrdinateError` with a stable `code` and the option `path`.
