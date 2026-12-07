# Renderer: Scene IR, own Canvas adapter first

**Status:** accepted. Supersedes the earlier "ZRender behind a Scene IR" decision.

## Decision

1. The engine outputs a **Scene IR** (`src/scene`): plain data, no renderer types.
2. **Live rendering uses Ordinate's own Canvas adapter** (`src/adapter/canvas-adapter.ts`), about 200 lines over `Path2D`, behind the `GraphicsAdapter` interface.
3. **SVG output is a replay of the Scene IR** (`toSvg`). It is pure and deterministic, works headless, and is what `export('svg')` and server rendering use.
4. **Animation lives above the adapter.** The reconciler produces an interpolated Scene per frame; the adapter draws it.
5. **Hit testing is geometry over the Scene IR** (rect, circle, arc) plus nearest-data search for lines. It does not depend on the adapter.
6. **Live SVG** (`renderer: 'svg'`) is a later adapter that mounts the `toSvg` output. Until it exists, requesting it is an `unsupported` error, never a silent fallback.
7. **ZRender** and **WebGL** are optional future adapters, each in its own entry.

## Why

- Measured: ZRender 6.1.0 adds about 38 KB gzip (Canvas, barrel import) to 61 KB (Canvas and SVG, deep imports) before any chart code. The whole Ordinate engine so far is about 6 KB gzip.
- The Scene IR already is the scene graph, which was ZRender's main contribution.
- Bar, line and pie need none of ZRender's strengths. Tooltips and hover resolve through data, not shape picking.
- The first milestone does not need to wait on a third-party API shaping our design.

## What we give up, and when to revisit

ZRender is stronger at rich text layout, morphing between unlike shapes, a mature gesture system, and dirty-rectangle repaint on very large scenes. Revisit when a chart type needs one of those, or when a real chart misses its frame budget at 100k points. The adapter boundary makes that a contained change.

## Consequences

- `GraphicsAdapter` exposes `measurer`; layout takes a `TextMeasurer` and never touches the DOM.
- Nodes that should be hoverable carry a `ref` (`seriesId`, `dataIndex`).
- Rounded rects currently round all four corners. Per-corner radii (for top-rounded bars) must be added to `RectNode` and both renderers.
