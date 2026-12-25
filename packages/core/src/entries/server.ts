// DOM-free SSR entry for `@caelushq/ordinate/server` (Amendment A10).
import type {
  BoxplotSummary,
  BulletItem,
  CalendarDatum,
  CandlestickDatum,
  ChordData,
  DumbbellDatum,
  ErrorBarDatum,
  GanttTask,
  MapData,
  MarimekkoColumn,
  NetworkData,
  ParallelDatum,
  StreamgraphData,
  TimelineEvent,
  VennSet,
  ChartOptions,
  FullOptions,
  HierarchyNode,
  SankeyData,
  GaugeData,
  NumericData,
  OrdinateError as OrdinateErrorContract,
  PieData,
  PointData,
  RangePointData,
  ServerRenderOptions,
  ServerScene,
  ServerTextMeasurer,
  ShorthandOptions,
  WaterfallItem,
  defineOptions as defineOptionsContract,
  token as tokenContract,
} from '../api/ordinate-api.js';

type InferData<Row> = {
  data?:
    | readonly Row[]
    | NumericData
    | PointData
    | PieData
    | RangePointData
    | readonly CandlestickDatum[]
    | readonly WaterfallItem[]
    | readonly (readonly number[])[]
    | readonly BoxplotSummary[]
    | readonly BulletItem[]
    | readonly CalendarDatum[]
    | readonly GanttTask[]
    | readonly ErrorBarDatum[]
    | readonly DumbbellDatum[]
    | readonly ParallelDatum[]
    | NetworkData
    | ChordData
    | readonly TimelineEvent[]
    | StreamgraphData
    | readonly MarimekkoColumn[]
    | readonly VennSet[]
    | HierarchyNode
    | SankeyData
    | GaugeData
    | MapData;
};
import { defineOptions as internalDefineOptions } from '../chart/define-options.js';
import { compileSceneCore } from '../compile/compile-scene-core.js';
import { validateCanonicalTokens, type SeriesCompiler } from '../compile/series-compiler.js';
import { prepareData } from '../data/engine.js';
import { invalidOption, OrdinateError as InternalOrdinateError } from '../diagnostics/errors.js';
import { normalizeOptionsCore } from '../normalize/normalize-core.js';
import type { AnyRow } from '../normalize/types.js';
import { checkBool, checkEnum, checkObj, checkPositive, words } from '../normalize/validate.js';
import { createRegistry, type Usable as InternalUsable } from '../registry/registry.js';
import { toSvg } from '../scene/to-svg.js';
import { createApproximateMeasurer as internalApproximateMeasurer } from '../text/measurer.js';
import { resolveColor, resolveTheme, token as internalToken } from '../theme/theme.js';
import {
  bar,
  boxplot,
  bullet,
  calendar,
  candlestick,
  chord,
  contour,
  density,
  dumbbell,
  errorBar,
  funnel,
  gantt,
  hexbin,
  icicle,
  marimekko,
  network,
  ohlc,
  pack,
  parallel,
  polarBar,
  radialBar,
  streamgraph,
  timeline,
  tree,
  treemap,
  sunburst,
  sankey,
  gauge,
  heatmap,
  histogram,
  line,
  pie,
  radar,
  rangeArea,
  rangeBar,
  scatter,
  venn,
  violin,
  waffle,
  waterfall,
} from './series.js';

const BUILTIN_SERIES: readonly InternalUsable[] = [
  bar,
  boxplot,
  bullet,
  calendar,
  candlestick,
  chord,
  contour,
  density,
  dumbbell,
  errorBar,
  funnel,
  gantt,
  hexbin,
  icicle,
  marimekko,
  network,
  ohlc,
  pack,
  parallel,
  polarBar,
  radialBar,
  streamgraph,
  timeline,
  tree,
  treemap,
  sunburst,
  sankey,
  gauge,
  heatmap,
  histogram,
  line,
  pie,
  radar,
  rangeArea,
  rangeBar,
  scatter,
  venn,
  violin,
  waffle,
  waterfall,
] as unknown as readonly InternalUsable[];

export const OrdinateError: typeof OrdinateErrorContract = InternalOrdinateError;
export type OrdinateError = OrdinateErrorContract;

export const defineOptions: typeof defineOptionsContract = internalDefineOptions;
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
  checkObj(
    config,
    ['width', 'height', 'minimal', 'use', 'background', 'measurer', 'fullResolution'],
    'server option',
    'server',
  );
  const { measurer = internalApproximateMeasurer(), width = 600, height = 400 } = config;
  if (typeof measurer?.measure !== 'function')
    invalidOption('Expected a measure function', 'server.measurer.measure');
  if (measurer.measureMax !== undefined && typeof measurer.measureMax !== 'function')
    invalidOption('Expected a measureMax function', 'server.measurer.measureMax');
  const registry = createRegistry();
  if (!checkBool(config.minimal, false, 'server.minimal')) registry.use(BUILTIN_SERIES);
  if (config.use !== undefined) {
    const items: readonly InternalUsable[] = Array.isArray(config.use)
      ? config.use
      : [config.use as InternalUsable];
    for (const [index, item] of items.entries()) {
      const path = Array.isArray(config.use) ? `server.use[${index}]` : 'server.use';
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id)
        invalidOption('Expected a registration or plugin with an id', path);
      if ('install' in item) {
        if (typeof item.install !== 'function')
          invalidOption('Expected a plugin installer', path + '.install');
      } else {
        checkEnum(
          item.kind,
          words(
            'series component renderer theme transform adjustment coordinate scale layout preset',
          ),
          'registration kind',
          path + '.kind',
        );
        if (item.definition === undefined)
          invalidOption('Missing definition', path + '.definition');
      }
    }
    registry.use(items);
  }

  checkPositive(width, 'server.width');
  checkPositive(height, 'server.height');
  const fullResolution = checkBool(config.fullResolution, false, 'server.fullResolution');

  const normalizer = (type: string) =>
    registry.require<SeriesCompiler>('series', type).normalizer ??
    invalidOption(`Series compiler '${type}' is missing a normalizer`);
  const canonical = normalizeOptionsCore(options as unknown as AnyRow, normalizer);
  const theme = resolveTheme(canonical.theme, canonical.palette, registry);
  validateCanonicalTokens(canonical, theme);
  const data = prepareData(canonical);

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
>(options: ShorthandOptions<Row, A, I> & InferData<Row>, config?: ServerRenderOptions): ServerScene;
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
      checkObj(opts, ['background'], 'SVG option', 'server');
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
>(options: ShorthandOptions<Row, A, I> & InferData<Row>, config?: ServerRenderOptions): string;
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
