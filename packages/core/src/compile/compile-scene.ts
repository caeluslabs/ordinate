import { anchorView } from '../chart/scene-indexes.js';
import type { DatumAnchor } from './series-compiler.js';
import type { DataEngineResult } from '../data/types.js';
import type { CanonicalOptions } from '../normalize/types.js';
import { createRegistry, type Registry } from '../registry/registry.js';
import {
  applyInteractionStates,
  compileSceneCore as compileColumns,
  markStateKey,
  type CompiledScene as ColumnScene,
  type CompileInteractionState,
  type CompileSceneConfig,
} from './compile-scene-core.js';
import { BUILTIN_COMPILERS } from '../normalize/normalize.js';

export { buildCurvePath } from './series/line.js';
export {
  applyInteractionStates,
  markStateKey,
  type CompileInteractionState,
  type CompileSceneConfig,
};
export type {
  BuiltAxisScale,
  CompiledInteractionMeta,
  DatumAnchor,
  ResolvedSeriesStates,
  SeriesCompiler,
  SeriesCompilerContext,
  SeriesCompilerResult,
  SeriesInteractionMeta,
} from './series-compiler.js';

export interface CompiledScene extends Omit<ColumnScene, 'anchors'> {
  readonly anchors: readonly DatumAnchor[];
}

/** Preserve the array interface on /internal without allocating it in Chart. */
export function compileSceneCore(
  options: CanonicalOptions,
  data: DataEngineResult,
  config: CompileSceneConfig,
): CompiledScene {
  const {
    scene,
    layout,
    theme,
    origins,
    interactionMeta,
    anchors,
    axisFormats,
    drillTargets,
    linkTargets,
  } = compileColumns(options, data, config);
  return {
    scene,
    layout,
    theme,
    origins,
    interactionMeta,
    anchors: anchorView(anchors),
    axisFormats,
    drillTargets,
    linkTargets,
  };
}

/** Creates an isolated default series registry containing all built-in compilers. */
export function createDefaultSeriesRegistry(): Registry {
  const registry = createRegistry();
  for (const definition of BUILTIN_COMPILERS) {
    registry.register({ kind: 'series', id: definition.type, definition });
  }
  return registry;
}

/**
 * Full-battery Scene IR compiler convenience wrapper that defaults `config.registry`
 * to `createDefaultSeriesRegistry()`.
 */
export function compileScene(
  options: CanonicalOptions,
  data: DataEngineResult,
  config: CompileSceneConfig,
): CompiledScene {
  return compileSceneCore(options, data, {
    ...config,
    registry: config.registry ?? createDefaultSeriesRegistry(),
  });
}
