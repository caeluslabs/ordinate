import type { SeriesCompiler, SeriesNormalizer } from '../compile/series-compiler.js';
import { BUILTIN_USABLES } from '../entries/default-plugin.js';
import type { SeriesSpec } from '../model/from-series.js';
import { normalizeInit, normalizeOptionsCore } from './normalize-core.js';
import type { CanonicalOptions } from './types.js';
import {
  checkBool,
  checkNumber,
  checkPositive,
  normalizeThemeOptions,
  parseColorToken,
} from './validate.js';

export {
  checkBool,
  checkNumber,
  checkPositive,
  normalizeInit,
  normalizeThemeOptions,
  parseColorToken,
};

function extractSeriesCompilers(usables: readonly unknown[]): readonly SeriesCompiler[] {
  return usables
    .filter(
      (
        u,
      ): u is {
        readonly kind: 'series';
        readonly id: string;
        readonly definition: SeriesCompiler;
      } => typeof u === 'object' && u !== null && 'kind' in u && u.kind === 'series',
    )
    .map((u) => u.definition);
}

export const BUILTIN_COMPILERS: readonly SeriesCompiler[] =
  /* @__PURE__ */ extractSeriesCompilers(BUILTIN_USABLES);

export const normalizerOf = (type: SeriesSpec['type']): SeriesNormalizer =>
  BUILTIN_COMPILERS.find((c) => c.type === type)!.normalizer!;

/** Validates and normalizes shorthand or canonical chart options into one `CanonicalOptions` model. */
export function normalizeOptions(input: unknown): CanonicalOptions {
  return normalizeOptionsCore(input, normalizerOf);
}
