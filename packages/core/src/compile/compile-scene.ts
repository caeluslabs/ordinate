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

/** Creates an isolated default series registry containing the built-in `bar`, `line`, and `pie` compilers. */
export function createDefaultSeriesRegistry(): Registry {
  const registry = createRegistry();
  registry.register({ kind: 'series', id: 'bar', definition: barSeriesCompiler });
  registry.register({ kind: 'series', id: 'line', definition: lineSeriesCompiler });
  registry.register({ kind: 'series', id: 'pie', definition: pieSeriesCompiler });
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
