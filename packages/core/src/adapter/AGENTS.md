# `src/adapter` — Local Agent Rules

See root [AGENTS.md](../../../../AGENTS.md) for full repository rules.

- **DOM boundary:** This is the _only_ directory inside `packages/core/src/` allowed to access DOM/browser APIs (`dom-host.ts`, `canvas-adapter.ts`). Keep DOM surfaces injectable for headless tests.
- **Draw scenes only:** `GraphicsAdapter` has no animation API (Amendment A2). Adapters render plain-data `Scene` IR values supplied from above.
- **Never silently fall back:** Reject unavailable encoders or unsupported formats (`toBlob`) and unimplemented live renderers (`renderer: 'svg'`) with `OrdinateError('unsupported', ...)`.
- **Safe DOM updates:** Build overlay nodes (e.g., tooltip) with `textContent` and style properties—never `innerHTML`. Clean up listeners, observers, and created nodes idempotently in `dispose()`.
- **Headless adapter tests:** Test `drawScene` and `createCanvasAdapter` via the recording `Proxy` context and `createPath` override (see `docs/TESTING.md`).
