# Tasks

Task briefs live here as numbered Markdown files (`NNNN-short-slug.md`) copied from [`_template.md`](./_template.md).

## Workflow

1. **Write the task file first.** Fill in goal, links, testable acceptance criteria, and out-of-scope items. Mark anything unspecified as `TBD: needs human decision` instead of guessing.
2. **Plan before large changes.** The agent reads the task file and referenced sources of truth (precedence in [AGENTS.md](../../AGENTS.md)), writes a short plan, and waits for human approval before making large edits.
3. **Implement in small, reviewable commits.** Follow all hard rules and conventions in [AGENTS.md](../../AGENTS.md). Update [`docs/STATUS.md`](../STATUS.md) in the same commit.
4. **Verify and report.** Run the full verification command line in the task file and report exact commands run, pass/fail results, gzip sizes vs. budget, and anything left unverified (especially browser/visual checks).

## Index

| File                                                                               | Description                                                          | Status                          |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------- |
| [`0001-animation-reconciler.md`](./0001-animation-reconciler.md)                   | Filled-in example task: Scene IR reconciler/animator                 | Example (implemented in PR #19) |
| [`0002-data-interaction-and-families.md`](./0002-data-interaction-and-families.md) | Visible data export, labels, inspection, hierarchy, Sankey and WebGL | Implemented                     |
