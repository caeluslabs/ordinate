// Optional React 18/19 adapter for `@caelushq/ordinate/react` (Amendment A10).
// Uses `createElement` directly so no JSX runtime coupling is introduced.
import {
  createElement,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type ForwardedRef,
  type ReactElement,
  type RefAttributes,
} from 'react';
import type {
  BoxplotSummary,
  BulletItem,
  CalendarDatum,
  CandlestickDatum,
  Chart as ChartContract,
  ChartOptions,
  ChartPatch,
  ChordData,
  DataEvent,
  DrilldownEvent,
  DumbbellDatum,
  ErrorBarDatum,
  FullOptions,
  GanttTask,
  GaugeData,
  HierarchyNode,
  InitOptions,
  MapData,
  MarimekkoColumn,
  NetworkData,
  NumericData,
  OrdinateError as OrdinateErrorContract,
  ParallelDatum,
  PieData,
  PointData,
  RangePointData,
  RasterExportOptions,
  SankeyData,
  ShorthandOptions,
  StreamgraphData,
  StreamInput,
  SvgExportOptions,
  TimelineEvent,
  Unsubscribe,
  VennSet,
  WaterfallItem,
  BrushEvent,
  ZoomEvent,
  ZoomRanges,
  defineOptions as defineOptionsContract,
  token as tokenContract,
} from '../api/ordinate-api.js';
import { defineOptions as internalDefineOptions } from '../chart/define-options.js';
import { OrdinateError as InternalOrdinateError } from '../diagnostics/errors.js';
import { token as internalToken } from '../theme/theme.js';
import { Chart as BuiltinChart } from './builtin-chart.js';

export const OrdinateError: typeof OrdinateErrorContract = InternalOrdinateError;
export type OrdinateError = OrdinateErrorContract;

export const defineOptions: typeof defineOptionsContract = internalDefineOptions;
export const token: typeof tokenContract = internalToken;

// Public Chart has distinct overloads. Keep accepting custom constructors that
// handle the union directly without requiring the static Chart.use method.
type ChartConstructor = typeof ChartContract | CustomChartConstructor;
type CustomChartConstructor = {
  new <Row = never, const A extends string = never, const I extends string = string>(
    container: string | HTMLElement,
    options: ChartOptions<Row, A, I>,
    init?: InitOptions,
  ): ChartContract<Row, A, I>;
};

function createChart<Row, A extends string, I extends string>(
  Ctor: ChartConstructor = BuiltinChart,
  el: HTMLElement,
  options: ChartOptions<Row, A, I>,
  init: InitOptions | undefined,
) {
  // Narrow each option shape before overload resolution. Neither public
  // constructor overload accepts the full union.
  if (options.series) return new Ctor<Row, A, I>(el, options, init);
  return new Ctor<Row, A, I>(el, options, init);
}

// Local inference anchor matching `defineOptions` so rollup-plugin-dts avoids private imports.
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

export interface OrdinateChartProps<
  Row = never,
  A extends string = never,
  I extends string = string,
> {
  readonly options: ChartOptions<Row, A, I>;
  readonly init?: InitOptions | undefined;
  /** Override with `@caelushq/ordinate/core`'s `Chart` for tree-shaken modular builds. */
  readonly chartClass?: ChartConstructor | undefined;
  readonly className?: string | undefined;
  readonly style?: CSSProperties | undefined;
  readonly id?: string | undefined;
  /** Trusted pre-rendered SVG markup from `@caelushq/ordinate/server` for SSR hydration. */
  readonly ssrSvg?: string | undefined;
  readonly onClick?: ((event: DataEvent<Row>) => void) | undefined;
  readonly onDrilldown?: ((event: DrilldownEvent) => void) | undefined;
  readonly onPointerEnter?: ((event: DataEvent<Row>) => void) | undefined;
  readonly onPointerLeave?: ((event: DataEvent<Row>) => void) | undefined;
  readonly onRendered?: ((event: { revision: number }) => void) | undefined;
  readonly onResize?: ((event: { width: number; height: number }) => void) | undefined;
  readonly onBrush?: ((event: BrushEvent) => void) | undefined;
  readonly onZoom?: ((event: ZoomEvent) => void) | undefined;
  readonly onError?: ((event: { error: Error }) => void) | undefined;
  readonly onReady?: ((chart: ChartContract<Row, A, I>) => void) | undefined;
}

export interface OrdinateChartRef<
  Row = never,
  A extends string = never,
  I extends string = string,
> {
  readonly chart: ChartContract<Row, A, I> | null;
  update(patch: ChartPatch<NoInfer<Row>, A>): ChartContract<Row, A, I>;
  replace(options: ChartOptions<Row, A, I>): ChartContract<Row, A, I>;
  getOption(): ChartOptions<Row, A, string>;
  resize(): ChartContract<Row, A, I>;
  setZoom(ranges: ZoomRanges<NoInfer<A>>): ChartContract<Row, A, I>;
  resetZoom(): ChartContract<Row, A, I>;
  drillTo(path: readonly string[], seriesId?: I): ChartContract<Row, A, I>;
  drillUp(seriesId?: I): ChartContract<Row, A, I>;
  append(data: StreamInput<NoInfer<Row>>): ChartContract<Row, A, I>;
  append(seriesId: I, data: StreamInput<NoInfer<Row>>): ChartContract<Row, A, I>;
  flush(): Promise<void>;
  export(format: 'png' | 'jpeg' | 'webp', options?: RasterExportOptions): Promise<Blob>;
  export(format: 'csv' | 'json'): Promise<string>;
  export(format: 'svg', options?: SvgExportOptions): Promise<string>;
}

export interface UseChartResult<Row = never, A extends string = never, I extends string = string> {
  // React 18 adds null in RefObject<T>, while React 19 expects it in T.
  readonly ref: { readonly current: HTMLDivElement | null };
  readonly chart: ChartContract<Row, A, I> | null;
}

function requireChart<Row, A extends string, I extends string>(
  instance: ChartContract<Row, A, I> | null,
): ChartContract<Row, A, I> {
  if (!instance) throw new InternalOrdinateError('not-rendered', 'Chart is not mounted');
  return instance;
}

function initKey(init: InitOptions | undefined): string {
  return init
    ? `${init.renderer ?? ''}|${init.width ?? ''}|${init.height ?? ''}|${init.devicePixelRatio ?? ''}`
    : '';
}

const CHART_EVENTS = [
  ['click', 'onClick'],
  ['drilldown', 'onDrilldown'],
  ['pointerenter', 'onPointerEnter'],
  ['pointerleave', 'onPointerLeave'],
  ['rendered', 'onRendered'],
  ['resize', 'onResize'],
  ['brush', 'onBrush'],
  ['zoom', 'onZoom'],
  ['error', 'onError'],
] as const;

function OrdinateChartInner<Row = never, A extends string = never, I extends string = string>(
  props: OrdinateChartProps<Row, A, I>,
  forwardedRef: ForwardedRef<OrdinateChartRef<Row, A, I>>,
): ReactElement {
  const { options, init, chartClass, className, style, id, ssrSvg } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ChartContract<Row, A, I> | null>(null);
  const propsRef = useRef(props);
  const lastOptionsRef = useRef<ChartOptions<Row, A, I> | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    propsRef.current = props;
  });
  // Adding or dropping a placeholder later must never reparent the live surface.
  const [hasPlaceholder] = useState(Boolean(ssrSvg));

  const iKey = initKey(init);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const { options: curOpts, init: curInit } = propsRef.current;
    const instance = createChart(chartClass, el, curOpts, curInit);
    chartRef.current = instance;
    lastOptionsRef.current = curOpts;
    setHydrated(true);

    const unsubs: Unsubscribe[] = CHART_EVENTS.map(([ev, prop]) =>
      instance.on(ev as 'click', (e) =>
        (propsRef.current[prop] as ((v: unknown) => void) | undefined)?.(e),
      ),
    );
    const cleanup = () => {
      for (const unsub of unsubs) unsub();
      instance.dispose();
      chartRef.current = null;
      lastOptionsRef.current = null;
    };
    try {
      propsRef.current.onReady?.(instance);
    } catch (error) {
      cleanup();
      throw error;
    }
    return cleanup;
  }, [chartClass, iKey]);

  useEffect(() => {
    if (!chartRef.current || lastOptionsRef.current === options) return;
    lastOptionsRef.current = options;
    chartRef.current.replace(options);
  }, [options]);

  useImperativeHandle(forwardedRef, (): OrdinateChartRef<Row, A, I> => {
    const req = () => requireChart(chartRef.current);
    return {
      get chart() {
        return chartRef.current;
      },
      update: (patch) => req().update(patch),
      replace: (next) => req().replace(next),
      getOption: () => req().getOption(),
      resize: () => req().resize(),
      setZoom: (ranges) => req().setZoom(ranges),
      resetZoom: () => req().resetZoom(),
      drillTo: (path, seriesId) => req().drillTo(path, seriesId),
      drillUp: (seriesId) => req().drillUp(seriesId),
      append: (...args: unknown[]) => {
        const c = req();
        return args.length >= 2
          ? c.append(args[0] as I, args[1] as StreamInput<NoInfer<Row>>)
          : c.append(args[0] as StreamInput<NoInfer<Row>>);
      },
      flush: () => req().flush(),
      export: ((format: string, opts?: RasterExportOptions & SvgExportOptions) =>
        req().export(format as 'svg', opts)) as OrdinateChartRef<Row, A, I>['export'],
    };
  }, []);

  if (!hasPlaceholder) {
    return createElement('div', { ref: containerRef, id, className, style });
  }

  // Keep the SSR SVG in a sibling so React never clears the live surface.
  return createElement(
    'div',
    { id, className, style: { position: 'relative', ...style } },
    !hydrated &&
      ssrSvg &&
      createElement('div', {
        style: { position: 'absolute', inset: 0, pointerEvents: 'none' },
        dangerouslySetInnerHTML: { __html: ssrSvg },
      }),
    createElement('div', { ref: containerRef, style: { width: '100%', height: '100%' } }),
  );
}

/** Declarative React component wrapping an Ordinate `Chart` instance with SSR SVG support. */
export const OrdinateChart = /* @__PURE__ */ forwardRef(OrdinateChartInner) as unknown as {
  <Row = never, const A extends string = never, const I extends string = string>(
    props: Omit<OrdinateChartProps<Row, A, I>, 'options'> & {
      readonly options: FullOptions<Row, A, I>;
    } & RefAttributes<OrdinateChartRef<Row, A, I>>,
  ): ReactElement;
  <Row = never, const A extends string = never, const I extends string = string>(
    props: Omit<OrdinateChartProps<Row, A, I>, 'options'> & {
      readonly options: ShorthandOptions<Row, A, I> & InferData<Row>;
    } & RefAttributes<OrdinateChartRef<Row, A, I>>,
  ): ReactElement;
  <Row = never, const A extends string = never, const I extends string = string>(
    props: Omit<OrdinateChartProps<Row, A, I>, 'options'> & {
      readonly options: ShorthandOptions<Row, A, I>;
    } & RefAttributes<OrdinateChartRef<Row, A, I>>,
  ): ReactElement;
  <Row = never, const A extends string = never, const I extends string = string>(
    props: OrdinateChartProps<Row, A, I> & RefAttributes<OrdinateChartRef<Row, A, I>>,
  ): ReactElement;
};

/** Hook managing an Ordinate `Chart` lifecycle bound to the returned container `ref`. */
export function useChart<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(
  options: FullOptions<Row, A, I>,
  init?: InitOptions,
  chartClass?: ChartConstructor,
): UseChartResult<Row, A, I>;
export function useChart<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(
  options: ShorthandOptions<Row, A, I> & InferData<Row>,
  init?: InitOptions,
  chartClass?: ChartConstructor,
): UseChartResult<Row, A, I>;
export function useChart<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(
  options: ShorthandOptions<Row, A, I>,
  init?: InitOptions,
  chartClass?: ChartConstructor,
): UseChartResult<Row, A, I>;
export function useChart<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(
  options: ChartOptions<Row, A, I>,
  init?: InitOptions,
  chartClass?: ChartConstructor,
): UseChartResult<Row, A, I>;
export function useChart<Row = never, A extends string = never, I extends string = string>(
  options: ChartOptions<Row, A, I>,
  init?: InitOptions,
  chartClass?: ChartConstructor,
): UseChartResult<Row, A, I> {
  const ref = useRef<HTMLDivElement | null>(null);
  const latestRef = useRef({ options, init });
  const lastOptionsRef = useRef<ChartOptions<Row, A, I> | null>(null);
  const [chart, setChart] = useState<ChartContract<Row, A, I> | null>(null);

  useEffect(() => {
    latestRef.current = { options, init };
  });
  const iKey = initKey(init);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { options: curOpts, init: curInit } = latestRef.current;
    const instance = createChart(chartClass, el, curOpts, curInit);
    lastOptionsRef.current = curOpts;
    setChart(instance);
    return () => {
      instance.dispose();
      lastOptionsRef.current = null;
      setChart(null);
    };
  }, [chartClass, iKey]);

  useEffect(() => {
    if (!chart || lastOptionsRef.current === options) return;
    lastOptionsRef.current = options;
    chart.replace(options);
  }, [chart, options]);

  return { ref, chart };
}

export type {
  ChartOptions,
  ChartPatch,
  Color,
  DataEvent,
  DrilldownEvent,
  ErrorCode,
  FullOptions,
  HierarchyNode,
  InitOptions,
  RasterExportOptions,
  ShorthandOptions,
  StreamInput,
  SvgExportOptions,
  BrushEvent,
  ZoomEvent,
  ZoomRanges,
} from '../api/ordinate-api.js';
