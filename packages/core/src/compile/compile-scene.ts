import type { DataEngineResult } from '../data/types.js';
import type { CanonicalOptions } from '../normalize/types.js';
import { createRegistry, type Registry } from '../registry/registry.js';
import {
  applyInteractionStates,
  compileSceneCore,
  markStateKey,
  type CompiledScene,
  type CompileInteractionState,
  type CompileSceneConfig,
} from './compile-scene-core.js';
import { barSeriesCompiler } from './series/bar.js';
import { lineSeriesCompiler } from './series/line.js';
import { heatmapSeriesCompiler } from './series/heatmap.js';
import { radarSeriesCompiler } from './series/radar.js';
import { scatterSeriesCompiler } from './series/scatter.js';
import { pieSeriesCompiler } from './series/pie.js';

export { buildCurvePath } from './series/line.js';
export {
  applyInteractionStates,
  compileSceneCore,
  markStateKey,
  type CompiledScene,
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

/** Creates an isolated default series registry containing all built-in compilers. */
export function createDefaultSeriesRegistry(): Registry {
  const registry = createRegistry();
  for (const definition of [
    barSeriesCompiler,
    lineSeriesCompiler,
    pieSeriesCompiler,
    heatmapSeriesCompiler,
    radarSeriesCompiler,
    scatterSeriesCompiler,
  ]) {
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
