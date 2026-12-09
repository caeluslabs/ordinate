# Large semantic accessibility tables (#98)

## Decision

When `aria.dataTable: true` produces at most 1,000 rows, retain the existing visually hidden semantic table. Above that threshold the browser host exposes a native, keyboard-focusable `details/summary` disclosure labelled with the complete row count. Opening it materializes the entire table in order, including captions, column headers, and all formatted cells; closing it removes the table. No rows are silently truncated and there is no new option or runtime dependency. The renderer-agnostic accessibility model and custom hosts still receive the complete table snapshot, even while the browser disclosure is closed.

The disclosure is visible at the bottom-right of the chart host and uses system foreground/background colors. Native focus, expanded state and keyboard activation are retained. Events from the disclosure do not reach chart selection or hover handlers. The existing chart keyboard traversal and selection announcements work independently of disclosure state. Updates keep the disclosure and its open state while the table remains large, rebuilding only for a new snapshot. If the dataset becomes small or the table is disabled, remove the disclosure and return focus to the chart host when it previously held focus and the host can receive focus. Disposal removes all owned nodes and releases the table snapshot.

## Alternatives

- Eager full tables expose all cells immediately but cost roughly five document nodes per two-cell row, including text. Large datasets incur this cost on every update whether or not the table is used.
- Pagination bounds the number of rows in the accessibility tree, but requires accessible navigation, page/range announcements and a decision about compatibility with existing complete-table navigation. A virtualized ARIA grid adds more focus and screen-reader interoperability risks; native table navigation cannot inspect absent rows.
- Native disclosure defers the cost while retaining the complete native table when requested. It is not virtualization: opening and updating an expanded 100k-row table still incurs the original large DOM cost. The summary occupies a small area of the host, and a user must expand it before table navigation. A future paginated option could improve expanded-state scalability.

The 1,000-row threshold is a conservative implementation choice, not a browser capacity limit. Native roles and focus are exercised in Chromium, not a substitute for manual testing with NVDA, JAWS, VoiceOver or other assistive technology.

## Validation

Run `pnpm test:visual` for built-package browser verification and the 10k/100k closed versus expanded profile, or `node scripts/bench-optional.mjs --tables-only` after building and installing Chromium. The historical #56 full-table observations are in [BENCHMARKS.md](../BENCHMARKS.md). The same-build closed and immediately-expanded profiles isolate deferred DOM work better than comparing timings across different runners and revisions, but expanded load includes the native toggle event and is not identical to historical eager construction.
