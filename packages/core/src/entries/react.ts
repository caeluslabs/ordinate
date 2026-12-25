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
  Chart as ChartContract,
  ChartOptions,
  ChartPatch,
  DataEvent,
  DrilldownEvent,
  InitOptions,
  OrdinateError as OrdinateErrorContract,
  RasterExportOptions,
  StreamInput,
  SvgExportOptions,
  Unsubscribe,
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

export interface OrdinateChartProps<
  Row = never,
  A extends string = string,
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
  A extends string = string,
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

export interface UseChartResult<Row = never, A extends string = string, I extends string = string> {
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

function OrdinateChartInner<Row = never, A extends string = string, I extends string = string>(
  props: OrdinateChartProps<Row, A, I>,
  forwardedRef: ForwardedRef<OrdinateChartRef<Row, A, I>>,
): ReactElement {
  const {
    options,
    init,
    chartClass,
    className,
    style,
    id,
    ssrSvg,
    onClick,
    onDrilldown,
    onPointerEnter,
    onPointerLeave,
    onRendered,
    onResize,
    onBrush,
    onZoom,
    onError,
    onReady,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ChartContract<Row, A, I> | null>(null);
  const optionsRef = useRef(options);
  const initRef = useRef(init);
  const lastOptionsRef = useRef<ChartOptions<Row, A, I> | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    optionsRef.current = options;
    initRef.current = init;
  });

  const handlers = {
    onClick,
    onDrilldown,
    onPointerEnter,
    onPointerLeave,
    onRendered,
    onResize,
    onBrush,
    onZoom,
    onError,
    onReady,
  };
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });
  // Adding or dropping a placeholder later must never reparent the live surface.
  const [hasPlaceholder] = useState(Boolean(ssrSvg));

  const iKey = initKey(init);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const instance = createChart(chartClass, el, optionsRef.current, initRef.current);
    chartRef.current = instance;
    lastOptionsRef.current = optionsRef.current;
    setHydrated(true);

    const unsubs: Unsubscribe[] = [
      instance.on('click', (e) => handlersRef.current.onClick?.(e)),
      instance.on('drilldown', (e) => handlersRef.current.onDrilldown?.(e)),
      instance.on('pointerenter', (e) => handlersRef.current.onPointerEnter?.(e)),
      instance.on('pointerleave', (e) => handlersRef.current.onPointerLeave?.(e)),
      instance.on('rendered', (e) => handlersRef.current.onRendered?.(e)),
      instance.on('resize', (e) => handlersRef.current.onResize?.(e)),
      instance.on('brush', (e) => handlersRef.current.onBrush?.(e)),
      instance.on('zoom', (e) => handlersRef.current.onZoom?.(e)),
      instance.on('error', (e) => handlersRef.current.onError?.(e)),
    ];
    const cleanup = () => {
      for (const unsub of unsubs) unsub();
      instance.dispose();
      chartRef.current = null;
      lastOptionsRef.current = null;
    };
    try {
      handlersRef.current.onReady?.(instance);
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

  useImperativeHandle(
    forwardedRef,
    (): OrdinateChartRef<Row, A, I> => ({
      get chart() {
        return chartRef.current;
      },
      update: (patch) => requireChart(chartRef.current).update(patch),
      replace: (next) => requireChart(chartRef.current).replace(next),
      getOption: () => requireChart(chartRef.current).getOption(),
      resize: () => requireChart(chartRef.current).resize(),
      setZoom: (ranges) => requireChart(chartRef.current).setZoom(ranges),
      resetZoom: () => requireChart(chartRef.current).resetZoom(),
      drillTo: (path, seriesId) => requireChart(chartRef.current).drillTo(path, seriesId),
      drillUp: (seriesId) => requireChart(chartRef.current).drillUp(seriesId),
      append: (...args: unknown[]) => {
        const c = requireChart(chartRef.current);
        return args.length >= 2
          ? c.append(args[0] as I, args[1] as StreamInput<NoInfer<Row>>)
          : c.append(args[0] as StreamInput<NoInfer<Row>>);
      },
      flush: () => requireChart(chartRef.current).flush(),
      export: ((format: string, opts?: RasterExportOptions & SvgExportOptions) =>
        requireChart(chartRef.current).export(format as 'svg', opts)) as OrdinateChartRef<
        Row,
        A,
        I
      >['export'],
    }),
    [],
  );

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
export const OrdinateChart = /* @__PURE__ */ forwardRef(OrdinateChartInner) as <
  Row = never,
  A extends string = string,
  I extends string = string,
>(
  props: OrdinateChartProps<Row, A, I> & RefAttributes<OrdinateChartRef<Row, A, I>>,
) => ReactElement;

/** Hook managing an Ordinate `Chart` lifecycle bound to the returned container `ref`. */
export function useChart<Row = never, A extends string = string, I extends string = string>(
  options: ChartOptions<Row, A, I>,
  init?: InitOptions,
  chartClass?: ChartConstructor,
): UseChartResult<Row, A, I> {
  const ref = useRef<HTMLDivElement | null>(null);
  const optionsRef = useRef(options);
  const initRef = useRef(init);
  const lastOptionsRef = useRef<ChartOptions<Row, A, I> | null>(null);
  const [chart, setChart] = useState<ChartContract<Row, A, I> | null>(null);

  useEffect(() => {
    optionsRef.current = options;
    initRef.current = init;
  });
  const iKey = initKey(init);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const instance = createChart(chartClass, el, optionsRef.current, initRef.current);
    lastOptionsRef.current = optionsRef.current;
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
