# Task: <short title>

**Status:** draft | ready | in progress | done

## Goal

One or two sentences stating the outcome and why it matters.

## Context

- Contract / amendments: [ordinate-api.d.ts](../../packages/core/src/api/ordinate-api.d.ts), [v0.4-amendments.md](../design/v0.4-amendments.md)
- Relevant ADRs: <!-- link specific files in docs/decisions/ -->
- Related source files: <!-- link specific paths -->
- Current status: [STATUS.md](../STATUS.md)

## Files likely touched

- `path/to/file.ts` — brief role
- `path/to/file.test.ts` — tests added/updated
- `docs/STATUS.md` — status update in the same commit

## Acceptance criteria

- [ ] Concrete, testable requirement 1
- [ ] Concrete, testable requirement 2
- [ ] Invalid inputs throw `OrdinateError(code, message, { path })` (no silent fallbacks)
- [ ] No DOM access added outside `packages/core/src/adapter/` and `apps/`

## Out of scope

- Explicitly list what this task will **not** change.

## Verification

Run:

```bash
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm size
```

If visuals changed, inspect manually via `pnpm --filter playground dev`.

Report:

- Exact commands run and pass/fail status (including test file/case counts).
- Built gzip sizes vs. `packages/core/size-budget.json`.
- Any unverified visual/browser behavior (do not claim visual correctness without checking).

## Risks

- Bundle size impact against `packages/core/size-budget.json` (see rule 7 in `AGENTS.md`).
- Edge cases, backwards compatibility, or open TBDs.
