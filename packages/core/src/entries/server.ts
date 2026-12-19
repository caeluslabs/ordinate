// DOM-free SSR entry for `@caelushq/ordinate/server` (Amendment A10).
import type {
  ChartOptions,
  FullOptions,
  OrdinateError as OrdinateErrorContract,
  ServerRenderOptions,
  ServerScene,
  ServerTextMeasurer,
  ShorthandOptions,
  defineOptions as defineOptionsContract,
  token as tokenContract,
} from '../api/ordinate-api.js';
import { compileSceneCore } from '../compile/compile-scene-core.js';
import { validateCanonicalTokens, type SeriesCompiler } from '../compile/series-compiler.js';
import { prepareData } from '../data/engine.js';
import { invalidOption, OrdinateError as InternalOrdinateError } from '../diagnostics/errors.js';
import { normalizeOptionsCore } from '../normalize/normalize-core.js';
import type { AnyRow } from '../normalize/types.js';
import { checkBool, checkPositive } from '../normalize/validate.js';
import { createRegistry, type Usable as InternalUsable } from '../registry/registry.js';
import { toSvg } from '../scene/to-svg.js';
import { createApproximateMeasurer as internalApproximateMeasurer } from '../text/measurer.js';
import { resolveColor, resolveTheme, token as internalToken } from '../theme/theme.js';
import {
  bar,
  boxplot,
  candlestick,
  gauge,
  heatmap,
  histogram,
  line,
  pie,
  radar,
  rangeArea,
  rangeBar,
  scatter,
  waterfall,
} from './series.js';

const BUILTIN_SERIES: readonly InternalUsable[] = [
  bar,
  boxplot,
  candlestick,
  gauge,
  heatmap,
  histogram,
  line,
  pie,
  radar,
  rangeArea,
  rangeBar,
  scatter,
  waterfall,
] as unknown as readonly InternalUsable[];

export const OrdinateError: typeof OrdinateErrorContract = InternalOrdinateError;
export type OrdinateError = OrdinateErrorContract;

export const defineOptions = ((options: unknown) => options) as typeof defineOptionsContract;
export const token: typeof tokenContract = internalToken;

/** Deterministic, DOM-free approximate text measurer suitable for SSR defaults. */
export const createApproximateMeasurer: (
  averageCharWidth?: number,
  lineHeight?: number,
) => ServerTextMeasurer = internalApproximateMeasurer;

function compileInternal(
  options: ChartOptions<never, string, string>,
  config: ServerRenderOptions,
) {
  const registry = createRegistry();
  if (!config.minimal) registry.use(BUILTIN_SERIES);
  if (config.use !== undefined) {
    registry.use(config.use as InternalUsable | readonly InternalUsable[]);
  }

  const width = checkPositive(config.width ?? 600, 'server.width');
  const height = checkPositive(config.height ?? 400, 'server.height');
  const fullResolution = checkBool(config.fullResolution, false, 'server.fullResolution');

  const normalizer = (type: string) =>
    registry.require<SeriesCompiler>('series', type).normalizer ??
    invalidOption(`Series compiler '${type}' is missing a normalizer`);
  const canonical = normalizeOptionsCore(options as unknown as AnyRow, normalizer);
  const theme = resolveTheme(canonical.theme, canonical.palette, registry);
  validateCanonicalTokens(canonical, theme);
  const data = prepareData(canonical);
  const measurer = config.measurer ?? internalApproximateMeasurer();

  const compiled = compileSceneCore(canonical, data, {
    width,
    height,
    measurer,
    registry,
    ...(fullResolution && { fullResolution }),
  });

  const bg =
    config.background !== undefined
      ? resolveColor(config.background, theme.tokens, 'server.background')
      : undefined;
  const scene = bg !== undefined ? { ...compiled.scene, background: bg } : compiled.scene;
  return { scene, theme };
}

/** Compiles chart options into a pure, serializable scene without DOM access. */
export function compileScene<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(options: FullOptions<Row, A, I>, config?: ServerRenderOptions): ServerScene;
export function compileScene<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(options: ShorthandOptions<Row, A, I>, config?: ServerRenderOptions): ServerScene;
export function compileScene<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(options: ChartOptions<Row, A, I>, config: ServerRenderOptions = {}): ServerScene {
  const { scene, theme } = compileInternal(
    options as unknown as ChartOptions<never, string, string>,
    config,
  );
  return {
    width: scene.width,
    height: scene.height,
    ...(scene.background !== undefined && { background: scene.background }),
    root: scene.root as unknown as Readonly<Record<string, unknown>>,
    toSvg(opts = {}) {
      const bg =
        opts.background !== undefined
          ? resolveColor(opts.background, theme.tokens, 'server.background')
          : undefined;
      return toSvg(bg !== undefined ? { ...scene, background: bg } : scene);
    },
  };
}

/** Renders chart options directly to a deterministic vector SVG string without DOM access. */
export function renderToSVG<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(options: FullOptions<Row, A, I>, config?: ServerRenderOptions): string;
export function renderToSVG<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(options: ShorthandOptions<Row, A, I>, config?: ServerRenderOptions): string;
export function renderToSVG<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(options: ChartOptions<Row, A, I>, config: ServerRenderOptions = {}): string {
  return compileScene(options as FullOptions<Row, A, I>, config).toSvg();
}

export type {
  AxisOptions,
  ChartOptions,
  Color,
  ErrorCode,
  FullOptions,
  Plugin,
  Registration,
  ServerRenderOptions,
  ServerScene,
  ServerTextFont,
  ServerTextMeasurer,
  ServerTextSize,
  ShorthandOptions,
  ThemeOptions,
  ThemeRegistration,
  ThemeTokens,
  Usable,
} from '../api/ordinate-api.js';
