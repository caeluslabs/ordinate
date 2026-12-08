# `src/compile` — Local Agent Rules

See root [AGENTS.md](../../../../AGENTS.md) for full repository rules.

- **Pure & DOM-free:** Never touch browser globals (`document`, `window`). Accept `TextMeasurer` and inputs via config.
- **Single code path:** Consume `CanonicalOptions` and `Composition` only—never branch on shorthand vs. canonical input shape.
- **Resolved colors only:** Resolve every `$token[/0..100]` before emitting `SceneNode`s; unresolved tokens must never enter the Scene IR.
- **Geometry conventions:** Polar arc angles are radians clockwise from 12 o'clock; encoding channels `x` and `y` are always physical (even when transposed).
- **No silent fallbacks:** Reject unimplemented scales/options (e.g., `log`) with `OrdinateError('unsupported', ..., { path })`.
- **Interactive metadata:** Attach `ref: { seriesId, dataIndex }` on data-linked marks so hit-testing, tooltips, and reconciliation stay decoupled.
