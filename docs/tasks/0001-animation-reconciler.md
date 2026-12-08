# Task 0001: Animation Reconciler

> **Note:** Filled-in **example** task written strictly from `AGENTS.md`, `ordinate-api.d.ts`, and Amendment A2. Historical note: an implementation was merged in PR #19 (`packages/core/src/animate/reconciler.ts`); see [STATUS.md](../STATUS.md). Unspecified requirements below remain marked `TBD: needs human decision` to demonstrate how a task brief avoids inventing behavior.

**Status:** example (historical — implemented in PR #19)

## Goal

Add a pure, DOM-free Scene IR reconciler/animator above `GraphicsAdapter` that produces one interpolated `Scene` per frame so adapters stay stateless drawers.

## Context

- Agent rules & pipeline: [AGENTS.md](../../AGENTS.md)
- Amendment A2 (animation belongs above the adapter; `GraphicsAdapter` has no animation API): [v0.4-amendments.md](../design/v0.4-amendments.md)
- Renderer decision: [renderer.md](../decisions/renderer.md)
- Contract (`Easing`, `AnimationPhase`, `AnimationOptions`): [ordinate-api.d.ts](../../packages/core/src/api/ordinate-api.d.ts)
- Lifecycle (`flush()` barrier vs. animation, `export()` target scene): [api-spec.md](../design/api-spec.md)

## Files likely touched

- `packages/core/src/animate/` — reconciler and colocated Vitest tests (_exact filename TBD: needs human decision_)
- `packages/core/src/chart/chart.ts` — frame driver hookup, `flush()` / `export()` / `dispose()` integration
- `packages/core/src/adapter/dom-host.ts` — injected frame-scheduling / reduced-motion host hooks
- `packages/core/src/internal.ts` — internal barrel re-export
- `docs/STATUS.md` — status update in the same commit

## Acceptance criteria

- [ ] Reconciler accepts `Scene` IR values and returns an interpolated `Scene` per frame with **zero DOM access** outside `src/adapter/`.
- [ ] `GraphicsAdapter` gains **no** animation API (Amendment A2).
- [ ] Supports contract options already declared in `ordinate-api.d.ts`:
  - `Easing`: `'linear' | 'quadIn' | 'quadOut' | 'quadInOut' | 'cubicIn' | 'cubicOut' | 'cubicInOut'`.
  - Per-phase `enter`, `update`, `exit` (`duration`, `delay`, `easing`).
  - `stagger` (delay in ms between consecutive entering marks).
  - `reducedMotion`: `'system' | 'always' | 'never'`.
- [ ] `flush()` waits for the scheduled revision to commit, not for animation completion (`api-spec.md` §3).
- [ ] `export()` exports the committed final target scene, not an intermediate animation frame (`api-spec.md` §3).
- [ ] `dispose()` stops active animations cleanly (`api-spec.md` §3).
- [ ] Zero new runtime dependencies (`AGENTS.md` hard rule 1).
- [ ] Node matching strategy across frames (by `ref` vs. `id` vs. index): **TBD: needs human decision**.
- [ ] Enter/exit start/end geometry per mark kind (bars, circles, arcs, line/area paths): **TBD: needs human decision**.
- [ ] Path interpolation when SVG `d` command structure changes between frames: **TBD: needs human decision**.
- [ ] Color interpolation format support and fallback for non-hex/rgb CSS colors: **TBD: needs human decision**.
- [ ] Mid-flight retargeting behavior on rapid `update()` calls: **TBD: needs human decision**.
- [ ] Whether `resize()` animates or snaps immediately: **TBD: needs human decision**.
- [ ] Per-series vs. chart-wide `stagger` ordering across multiple series: **TBD: needs human decision**.
- [ ] Whether exiting ghost nodes remain hit-testable: **TBD: needs human decision**.

## Out of scope

- Adding animation methods to `GraphicsAdapter` or `CanvasAdapter`.
- Changing public types in `ordinate-api.d.ts` (unless a separate contract change is approved).
- Streaming `append()` transitions (deferred per Amendment A12).
- Morphing between unlike shapes (noted as a ZRender revisit trigger in `renderer.md`).

## Verification

```bash
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm size
```

Manual visual check: `pnpm --filter playground dev`.

Report: commands run, pass/fail output, test counts, `dist/index.js` and `dist/internal.js` gzip sizes vs. `packages/core/size-budget.json`, and whether browser playback was visually verified.

## Risks

- **Bundle size budget:** Adding reconciliation logic may exceed `packages/core/size-budget.json`; raising the budget or splitting entries is **TBD: needs human decision** (see `AGENTS.md` rule 7).
- **Mid-flight raster export:** If `adapter.render(frame)` overwrites the adapter's stored scene, `adapter.toBlob()` risks exporting an intermediate frame unless explicitly supplied the committed target scene.
- **Headless / non-rAF environments:** Hosts without `requestAnimationFrame` must not stall at frame 0 — fallback behavior is **TBD: needs human decision**.
