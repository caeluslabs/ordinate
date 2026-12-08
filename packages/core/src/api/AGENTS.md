# `src/api` — Local Agent Rules

See root [AGENTS.md](../../../../AGENTS.md) for full repository rules.

- **Normative contract (v0.4):** This directory is the highest-precedence source of truth (`ordinate-api.d.ts` + `check.ts`).
- **Always edit together:** Any change to `ordinate-api.d.ts` requires matching valid and `// @ts-expect-error` cases in `check.ts`. Keep changes additive unless explicitly versioned.
- **No runtime code:** `ordinate-api.d.ts` is declarations-only; `check.ts` is compile-only (`pnpm typecheck`) and must never be executed.
- **Keep style verbatim:** `packages/core/src/api/**` is intentionally excluded from ESLint and Prettier.
- **No invented public API:** Promote new types only with a recipe, taxonomy row, tests, and A5 `type` vs `preset` check.
