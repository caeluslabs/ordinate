import { exportData } from './data-export.js';
import { registerLinkBridge, unregisterLinkBridge } from './link.js';
import type { NormalizedPoint, NormalizedRect } from '../adapter/inspection.js';
import type { AnchorColumns, DrillTarget, LinkHitTarget } from '../compile/series-compiler.js';
import { createBrowserHost, type HostEnvironment } from '../adapter/dom-host.js';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import type {
  createAnimator,
  shouldAnimate,
  Animator,
  SeriesOrigin,
} from '../animate/reconciler.js';
import type {
  BoxplotSummary,
  BulletItem,
  CalendarDatum,
  CandlestickDatum,
  ChordData,
  DumbbellDatum,
  ErrorBarDatum,
  GanttTask,
  MarimekkoColumn,
  NetworkData,
  ParallelDatum,
  StreamgraphData,
  TimelineEvent,
  VennSet,
  ChartOptions,
  ChartPatch,
  DataEvent,
  DataEventName,
  Datum,
  EventMap,
  FullOptions,
  HierarchyNode,
  MapData,
  SankeyData,
  GaugeData,
  InitOptions,
  Key,
  NumericData,
  PieData,
  PointData,
  RangePointData,
  RasterExportOptions,
  Selector,
  ShorthandOptions,
  StreamInput,
  SvgExportOptions,
  Unsubscribe,
  Usable as PublicUsable,
  WaterfallItem,
  ZoomEvent,
  ZoomRanges,
} from '../api/ordinate-api.js';
import {
  applyInteractionStates,
  compileSceneCore,
  markStateKey,
  type CompiledInteractionMeta,
} from '../compile/compile-scene-core.js';
import {
  validateCanonicalTokens,
  type SeriesCompiler,
  type SeriesCompilerResult,
} from '../compile/series-compiler.js';
import type { applyZoomRanges, changeView, ViewGesture, viewRanges } from './viewport.js';
import type {
  buildSliderNodes,
  hitTestSlider,
  resolveSliderState,
  sliderDragRange,
  SliderState,
} from './zoom-slider.js';
import type { StreamComponentDefinition, StreamStore } from '../data/stream.js';
import { containsPoint } from '../scene/bounds.js';
import type { Rect } from '../layout/types.js';
import { prepareData } from '../data/engine.js';
import type { DataEngineResult } from '../data/types.js';
import { invalidOption, disposedError, fail } from '../diagnostics/errors.js';
import { unknownMessage } from '../diagnostics/suggest.js';
import { createValueFormatter } from '../layout/format.js';
import { hitTestLegend, resolveAxisTicks } from '../layout/layout.js';
import { pieLegendId } from '../layout/legend.js';
import type { ChartLayout } from '../layout/types.js';
import {
  normalizeAppearance,
  normalizeInit,
  normalizeOptionsCore,
} from '../normalize/normalize-core.js';
import {
  checkBool,
  checkNumber,
  checkObj,
  checkPositive,
  checkString,
  words,
} from '../normalize/validate.js';
import type { AnyRow, CanonicalOptions, NormalizedInit } from '../normalize/types.js';
import { validateBuiltinRegistration } from '../registry/reserved.js';
import { createRegistry, type Registry, type Usable } from '../registry/registry.js';
import { createScheduler, Dirty, type ScheduleFn, type Scheduler } from '../scheduler/scheduler.js';
import { hitTest, type HitResult } from '../scene/hit-test.js';
import { linkInteractionScene } from '../scene/link-hit-test.js';
import { indexPoints, findNearestPointHit, type PointGeometry } from '../scene/point-hit.js';
import type { Scene } from '../scene/types.js';
import { resolveColor, resolveTheme } from '../theme/theme.js';
import type { AriaIndex, indexAria, nextFocus, toAriaHostState } from './a11y.js';
import { valueReader } from './mark-utils.js';
import { applyChartPatch, cloneOptionSnapshot } from './patch.js';
import type { indexTooltip, resolveTooltip, TooltipGeometry } from './tooltip.js';

interface TooltipComponentDefinition {
  readonly indexTooltip: typeof indexTooltip;
  readonly resolveTooltip: typeof resolveTooltip;
}

interface A11yComponentDefinition {
  readonly nextFocus: typeof nextFocus;
  readonly indexAria: typeof indexAria;
  readonly toAriaHostState: typeof toAriaHostState;
}

interface ZoomComponentDefinition {
  readonly changeView: typeof changeView;
  readonly applyZoomRanges: typeof applyZoomRanges;
  readonly viewRanges: typeof viewRanges;
  readonly resolveSliderState?: typeof resolveSliderState;
  readonly buildSliderNodes?: typeof buildSliderNodes;
  readonly hitTestSlider?: typeof hitTestSlider;
  readonly sliderDragRange?: typeof sliderDragRange;
}

export type { ChartOptions } from '../api/ordinate-api.js';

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

/** Typed helper for defining and inferring chart options (identity at runtime). */
export function defineOptions<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(options: FullOptions<Row, A, I>): FullOptions<Row, A, I>;
export function defineOptions<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(options: ShorthandOptions<Row, A, I> & InferData<Row>): ShorthandOptions<Row, A, I>;
export function defineOptions<T>(options: T): T {
  return options;
}

/** Injectable factories for headless/server usage and unit tests (no DOM access in `Chart`). */
export interface ChartServices {
  readonly adapter?: GraphicsAdapter;
  readonly host?: HostEnvironment;
  readonly schedule?: ScheduleFn;
  readonly registry?: Registry;
}

const DATA_EVENTS = new Set<string>(/* @__PURE__ */ words('click pointerenter pointerleave'));
const ALL_EVENTS: readonly string[] = /* @__PURE__ */ words(
  'click drilldown pointerenter pointerleave rendered resize zoom brush error dispose',
);
const EXPORT_FORMATS: readonly string[] = /* @__PURE__ */ words('svg png jpeg webp csv json');
const SVG_EXPORT_KEYS = /* @__PURE__ */ words('background fullResolution');
const RASTER_EXPORT_KEYS = /* @__PURE__ */ words('scale background quality fullResolution');

type Selection = Map<string, { seriesId: string; key: Key }>;

const selectionToken = (seriesId: string, key: Key): string =>
  `${seriesId}\0${typeof key}:${String(key)}`;

interface ListenerEntry {
  readonly event: string;
  readonly selector: { readonly series: string; readonly key?: Key } | undefined;
  readonly handler: (payload: never) => void;
}

interface HiddenLegend {
  readonly series: Set<string>;
  readonly slices: Set<string>;
}

const createHiddenLegend = (): HiddenLegend => ({ series: new Set(), slices: new Set() });

/**
 * The main Ordinate chart controller implementing the v0.4 public contract.
 * Coordinates normalization, data engine, layout, scene compilation, scheduling,
 * scoped events, resize observation, and SVG / raster export.
 */
export class Chart<Row = never, const A extends string = never, const I extends string = string> {
  static readonly #sharedCheck = createRegistry(validateBuiltinRegistration);

  /** Atomically expands registrations and plugins for charts using the shared registry. */
  static use(items: PublicUsable | readonly PublicUsable[]): void {
    Chart.#sharedCheck.use(items as Usable | readonly Usable[]);
  }

  // A retained disposed chart must release the host and the entire input graph.
  #session: {
    rawOptions: AnyRow;
    canonical: CanonicalOptions;
    dataResult: DataEngineResult;
    host: HostEnvironment;
    adapter: GraphicsAdapter;
  } | null;
  #registrations: Registry | null;

  get #registry() {
    return this.#registrations!;
  }
  get #canonical() {
    return this.#session!.canonical;
  }
  get #dataResult() {
    return this.#session!.dataResult;
  }
  get #host() {
    return this.#session!.host;
  }
  get #adapter() {
    return this.#session!.adapter;
  }

  #inspection: ReturnType<NonNullable<HostEnvironment['bindInspection']>> | undefined;
  #linkZoom = new Set<(event: ZoomEvent) => void>();
  #linkPointer = new Set<(pos: NormalizedPoint | null) => void>();
  #linkBrush = new Set<(norm: NormalizedRect | null) => void>();
  #anchors: AnchorColumns | null = null;
  #layout: ChartLayout | null = null;
  #baseScene: Scene | null = null;
  #interactionMeta: CompiledInteractionMeta | null = null;
  #pointHitIndex: PointGeometry | null = null;
  #origins: ReadonlyMap<string, SeriesOrigin> = new Map();
  #cachedSelectedMarks: Set<string> | undefined;
  #scene: Scene | null = null;
  #tooltipIndex: TooltipGeometry | null = null;
  #buildTooltip: (() => TooltipGeometry) | null = null;
  #tooltipPriorByRef: ReadonlyMap<string, Int32Array> | undefined;
  #ariaModel: AriaIndex | null = null;
  readonly #customRegistry: boolean;
  #registeredSynced = 0;
  readonly #initCfg: NormalizedInit;
  readonly #scheduler: Scheduler;
  #animator: Animator | null = null;
  readonly #listeners = new Set<ListenerEntry>();
  readonly #teardowns: Array<() => void> = [];
  #stopResize: (() => void) | null = null;
  #stopZoom?: (() => void) | undefined;
  #pendingZoomFrame: (() => void) | null = null;
  #viewAxes?: CanonicalOptions['axes'] | undefined;
  #streamStore: StreamStore | null = null;
  #streamDirty = false;
  #stopKeyboard: (() => void) | null = null;
  #size: { width: number; height: number };
  #dpr: number;
  #hovered: { seriesId: string; dataIndex: number } | null = null;
  #focusedIndex: number | null = null;
  #selectedKeys: Selection = new Map();
  #hiddenLegend = createHiddenLegend();
  #legendHovered = false;
  #drillPaths = new Map<string, readonly string[]>();
  #drillTargets: readonly DrillTarget[] = [];
  #drillHovered = false;
  #nodeOffsets = new Map<string, Map<number, readonly [number, number]>>();
  #linkTargets: readonly LinkHitTarget[] = [];
  #hoveredLink: { readonly seriesId: string; readonly linkIndex: number } | null = null;
  #dragState: {
    seriesId: string;
    dataIndex: number;
    startX: number;
    startY: number;
    baseDx: number;
    baseDy: number;
    moved: boolean;
  } | null = null;
  #dragCursor = false;
  #sliderDrag: {
    readonly part: 'left' | 'right' | 'window';
    readonly startX: number;
    readonly state: SliderState;
  } | null = null;
  #sliderCursor = '';
  #touchTooltipPinned = false;
  #skipNextAnimation = false;
  #disposed = false;

  constructor(
    container: string | HTMLElement,
    options: FullOptions<Row, A, I>,
    init?: InitOptions,
    services?: ChartServices,
  );
  constructor(
    container: string | HTMLElement,
    options: ShorthandOptions<Row, A, I> & InferData<Row>,
    init?: InitOptions,
    services?: ChartServices,
  );
  constructor(
    container: string | HTMLElement,
    options: ChartOptions<Row, A, I>,
    init?: InitOptions,
    services: ChartServices = {},
  ) {
    this.#customRegistry = services.registry !== undefined;
    this.#registrations = services.registry ?? createRegistry();
    if (!this.#customRegistry) {
      const defaults = this.defaultUsables();
      if (defaults.length > 0) this.#registry.use(defaults);
    }

    this.#initCfg = normalizeInit(init);
    const { renderer, devicePixelRatio } = this.#initCfg;
    const rawOptions = cloneOptionSnapshot(options as unknown as AnyRow);
    const canonical = this.#normalize(rawOptions);
    const streamStore = this.#prepareStream(canonical);
    const dataResult = prepareData(canonical, undefined, streamStore?.tables());
    this.#streamStore = streamStore;
    const adapter =
      services.adapter ??
      this.#registry
        .require<{ createAdapter(): GraphicsAdapter }>('renderer', renderer, 'init.renderer')
        .createAdapter();
    const host = services.host ?? createBrowserHost(container, this.#registry);
    this.#session = { rawOptions, canonical, dataResult, host, adapter };

    this.#size = this.#resolveSize();
    this.#dpr = this.#resolveDpr();

    adapter.mount(host.element, {
      renderer,
      width: Math.max(1, this.#size.width),
      height: Math.max(1, this.#size.height),
      devicePixelRatio: this.#dpr,
    });

    this.#scheduler = createScheduler((flags, rev) => this.#commit(flags, rev), {
      ...(services.schedule !== undefined && { schedule: services.schedule }),
      onError: (error) => this.#emit('error', { error }),
    });

    this.#syncBindings();
    this.#syncZoom();
    if (renderer !== 'svg' && devicePixelRatio === undefined && host.observeDpr) {
      this.#teardowns.push(host.observeDpr(() => this.#syncSize('dpr')));
    }
    if (host.onFontsReady) {
      this.#teardowns.push(host.onFontsReady(() => this.#handleFontsLoaded()));
    }

    this.#teardowns.push(
      host.bindPointer({
        onDown: (x, y) => this.#handlePointerDown(x, y),
        onUp: () => this.#handlePointerUp(),
        onClick: (x, y, event, pointerType) => this.#handleClick(x, y, event, pointerType),
        onMove: (x, y, event) => this.#handlePointerMove(x, y, event),
        onLeave: (event) => this.#handlePointerLeave(event),
      }),
    );

    this.#scheduler.invalidate(Dirty.LAYOUT | Dirty.STYLE | Dirty.RENDER);
    const subscribe = <T>(set: Set<T>, fn: T): Unsubscribe => {
      set.add(fn);
      return () => {
        set.delete(fn);
      };
    };
    registerLinkBridge(this, {
      isDisposed: () => this.#disposed,
      onDispose: (fn) => this.on('dispose', () => fn()),
      onZoom: (fn) => subscribe(this.#linkZoom, fn),
      onPointer: (fn) => subscribe(this.#linkPointer, fn),
      onBrush: (fn) => subscribe(this.#linkBrush, fn),
      applyZoom: (event) => {
        if (!this.#canonical.zoom.enabled || this.#disposed) return;
        if (event.reset) {
          this.resetZoom();
          return;
        }
        const allowed = this.#canonical.zoom.axes ?? [];
        const filtered: Record<string, readonly [number, number]> = {};
        let any = false;
        for (const [id, range] of Object.entries(event.ranges)) {
          if (allowed.includes(id)) {
            filtered[id] = range;
            any = true;
          }
        }
        if (any) this.setZoom(filtered as ZoomRanges<NoInfer<A>>);
      },
      applyPointer: (pos) => {
        if (!this.#canonical.axisPointer || this.#disposed) return;
        this.#inspection?.setPointer(pos);
      },
      applyBrush: (norm) => {
        const brush = this.#canonical.brush;
        if (!brush || this.#disposed) return;
        if (this.#inspection) {
          this.#emitBrush(this.#inspection.setBrush(norm));
          return;
        }
        const p = this.#layout?.plot;
        if (!norm || !p || p.width <= 0 || p.height <= 0) {
          this.#emitBrush(null);
          return;
        }
        const rx = Math.max(0, Math.min(1, norm.rx));
        const ry = Math.max(0, Math.min(1, norm.ry));
        const rw = Math.max(0, Math.min(1 - rx, norm.rw));
        const rh = Math.max(0, Math.min(1 - ry, norm.rh));
        this.#emitBrush({
          x: brush === 'y' ? p.x : p.x + rx * p.width,
          y: brush === 'x' ? p.y : p.y + ry * p.height,
          width: brush === 'y' ? p.width : rw * p.width,
          height: brush === 'x' ? p.height : rh * p.height,
        });
      },
    });
  }

  #assertAlive(): void {
    if (this.#disposed) throw disposedError();
  }

  #resolveDpr(): number {
    if (this.#initCfg.renderer === 'svg') return 1;
    const dpr = this.#initCfg.devicePixelRatio ?? this.#host.devicePixelRatio;
    return dpr > 0 ? dpr : 1;
  }

  get #autoSize() {
    return this.#initCfg.width === 'auto' || this.#initCfg.height === 'auto';
  }

  #resolveSize(): { width: number; height: number } {
    const { aspectRatio, minHeight } = this.#canonical.responsive;
    const measured = this.#host.measure(aspectRatio, minHeight);
    const { width, height } = this.#initCfg;
    return {
      width: width === 'auto' ? Math.max(0, measured.width) : width,
      height: height === 'auto' ? Math.max(0, measured.height) : height,
    };
  }

  #syncBindings(): void {
    const { responsive, aria } = this.#canonical;
    if (responsive.enabled && this.#autoSize) {
      this.#stopResize ??= this.#host.observeResize(() => {
        if (this.#syncSize()) this.#invalidateResize();
      });
    } else {
      this.#stopResize?.();
      this.#stopResize = null;
    }
    if (aria.enabled && aria.keyboard && this.#host.bindKeyboard) {
      this.#stopKeyboard ??= this.#host.bindKeyboard({
        onKey: (key, event) => this.#handleKeyDown(key, event),
        onBlur: (event) => this.#handleBlur(event),
      });
    } else {
      this.#stopKeyboard?.();
      this.#stopKeyboard = null;
    }
  }

  // DPR changes affect backing pixels only. An explicit resize always
  // remeasures and resizes the adapter, including fixed-size hosts.
  #syncSize(mode: 'auto' | 'manual' | 'dpr' = 'auto'): boolean {
    if (this.#disposed) return false;
    const dpr = this.#resolveDpr();
    const next =
      mode === 'manual' || (mode === 'auto' && this.#autoSize) ? this.#resolveSize() : this.#size;
    const { width, height } = next;
    const changed = width !== this.#size.width || height !== this.#size.height;
    if (mode === 'manual' || changed || dpr !== this.#dpr) {
      this.#size = next;
      this.#dpr = dpr;
      this.#adapter.resize(Math.max(1, width), Math.max(1, height), dpr);
    }
    return changed;
  }

  #cancelZoomFrame() {
    this.#pendingZoomFrame?.();
    this.#pendingZoomFrame = null;
  }

  #emitBrush(bounds: Rect | null) {
    const items = [];
    const cols = this.#anchors;
    if (bounds && cols)
      for (let i = 0; i < cols.count; i++) {
        if (!containsPoint(bounds, cols.xs[i]!, cols.ys[i]!)) continue;
        const seriesId = cols.seriesIds[cols.seriesIndices?.[i] ?? 0]!,
          dataIndex = cols.dataIndices[i]!;
        items.push({
          seriesId,
          dataIndex,
          key: cols.keys?.[i] ?? (cols.keyOffset ?? 0) + dataIndex,
        });
      }
    this.#emit('brush', { bounds: bounds && { ...bounds }, items });
  }

  #syncZoom() {
    this.#inspection?.dispose();
    this.#stopZoom?.();
    this.#cancelZoomFrame();
    this.#viewAxes = undefined;
    const zoom = this.#canonical.zoom;
    this.#stopZoom = zoom.enabled
      ? this.#host.bindZoom?.(
          zoom,
          (x, y) => !!this.#layout && containsPoint(this.#layout.plot, x, y),
          (gesture) => this.#navigate(gesture),
          {
            brush: !!this.#canonical.brush,
            getAxes: () => this.#layout?.axes,
            onGestureStart: () => {
              this.#touchTooltipPinned = false;
              this.#handlePointerLeave();
            },
          },
        )
      : undefined;
    const options = this.#canonical;
    this.#inspection =
      options.axisPointer || options.brush
        ? this.#host.bindInspection?.({
            options,
            plot: () => this.#layout?.plot,
            hideTooltip: () => this.#handlePointerLeave(),
            onPointer: (pos) => {
              for (const fn of this.#linkPointer) fn(pos);
            },
            commit: (bounds) => {
              this.#emitBrush(bounds);
              if (!this.#linkBrush.size) return;
              const p = this.#layout?.plot;
              const norm: NormalizedRect | null =
                bounds && p && p.width > 0 && p.height > 0
                  ? {
                      rx: (bounds.x - p.x) / p.width,
                      ry: (bounds.y - p.y) / p.height,
                      rw: bounds.width / p.width,
                      rh: bounds.height / p.height,
                    }
                  : null;
              for (const fn of this.#linkBrush) fn(norm);
            },
          })
        : undefined;
  }

  #view(
    fn: (z: ZoomComponentDefinition, current: CanonicalOptions['axes']) => CanonicalOptions['axes'],
    defer = false,
  ): boolean {
    if (!this.#canonical.zoom.enabled) {
      fail('unsupported', 'Zoom is not enabled', 'zoom');
    }
    if (this.#streamDirty && this.#streamStore) this.#syncStreamData();
    const z = this.#registry.require<ZoomComponentDefinition>('component', 'zoom');
    const cur = this.#viewAxes ?? this.#canonical.axes;
    const next = fn(z, cur);
    if (next === cur) return false;
    this.#viewAxes = next === this.#canonical.axes ? undefined : next;
    this.#focusedIndex = null;
    this.#handlePointerLeave();
    if (this.#disposed) return false;
    this.#invalidateGeometry();
    this.#skipNextAnimation = true;
    if (defer && this.#host.requestFrame) {
      this.#pendingZoomFrame ??= this.#host.requestFrame(() => {
        this.#pendingZoomFrame = null;
        this.#redrawLayout();
      });
    } else {
      this.#cancelZoomFrame();
      this.#redrawLayout();
    }
    const ev = z.viewRanges(resolveAxisTicks, this.#canonical, this.#dataResult, next);
    this.#emit('zoom', ev);
    for (const fn of this.#linkZoom) fn(ev);
    return true;
  }

  #navigate(gesture?: ViewGesture) {
    if (!this.#layout || this.#disposed) return false;
    const layout = this.#layout;
    return this.#view(
      (z, cur) =>
        gesture
          ? z.changeView(resolveAxisTicks, this.#canonical, this.#dataResult, layout, cur, gesture)
          : this.#canonical.axes,
      gesture !== undefined,
    );
  }

  get #displayedOptions() {
    return this.#viewAxes ? { ...this.#canonical, axes: this.#viewAxes } : this.#canonical;
  }

  #redrawLayout() {
    if (!this.#disposed) this.#scheduler.invalidate(Dirty.LAYOUT | Dirty.RENDER);
  }

  #handleFontsLoaded(): void {
    if (this.#disposed) return;
    const m = this.#adapter.measurer as { clear?: () => void };
    m.clear?.();
    this.#skipNextAnimation = true;
    this.#redrawLayout();
  }

  #hasHoverVisualState(): boolean {
    if (
      this.#canonical.series.some(
        (s) =>
          s.type === 'sankey' || s.states?.hover !== undefined || s.states?.dimmed !== undefined,
      )
    ) {
      return true;
    }
    if (this.#interactionMeta) {
      for (const meta of this.#interactionMeta.series.values()) {
        if (meta.markerlessAnchors !== undefined) return true;
      }
    }
    return false;
  }

  #visibleSelection(
    options: CanonicalOptions,
    data: DataEngineResult,
    hidden: HiddenLegend,
  ): Map<string, string> {
    const marks = new Map<string, string>();
    for (const s of options.series) {
      if (s.spec.type !== 'pie' && hidden.series.has(s.id)) continue;
      const table = data.tables.get(s.id);
      if (!table) continue;
      // Positional keys already identify the row. Avoid allocating and scanning
      // a million keys for a single click or a data replacement.
      const add = (key: string | number, index: number) => {
        if (s.spec.type === 'pie' && hidden.slices.has(pieLegendId(s.id, key))) return;
        marks.set(selectionToken(s.id, key), markStateKey(s.id, index));
      };
      if (!table.keyed && this.#selectedKeys.size < table.rawData.length) {
        const indices: number[] = [];
        for (const { seriesId, key } of this.#selectedKeys.values()) {
          if (
            seriesId === s.id &&
            typeof key === 'number' &&
            Number.isInteger(key) &&
            key >= 0 &&
            key < table.rawData.length &&
            key in table.rawData
          )
            indices.push(key);
        }
        // Markerless lines synthesize selected markers in this paint order.
        for (const i of indices.sort((a, b) => a - b)) add(i, i);
      } else {
        table.keys.forEach((key, i) => {
          if (this.#selectedKeys.has(selectionToken(s.id, key))) add(key, i);
        });
      }
    }
    return marks;
  }

  #applyCurrentInteraction(frame: Scene, meta = this.#interactionMeta): Scene {
    if (!meta) return frame;
    if (this.#selectedKeys.size && !this.#cachedSelectedMarks) {
      this.#cachedSelectedMarks = new Set(
        this.#visibleSelection(this.#canonical, this.#dataResult, this.#hiddenLegend).values(),
      );
    }
    const selected = this.#cachedSelectedMarks;
    if (this.#hovered === null && !this.#hoveredLink && selected === undefined) return frame;
    return applyInteractionStates(frame, meta, {
      hovered: this.#hovered,
      hoveredLink: this.#hoveredLink,
      ...(selected !== undefined && { selected }),
      ...(this.#animator?.active && frame === this.#animator.currentScene && { animated: true }),
    });
  }

  #pruneSelection(
    options: CanonicalOptions,
    data: DataEngineResult,
    hidden: HiddenLegend,
  ): Selection {
    if (options.interaction.selection === 'none' || this.#selectedKeys.size === 0) {
      return new Map();
    }
    const valid = this.#visibleSelection(options, data, hidden);
    const kept = [...this.#selectedKeys].filter(([tok]) => valid.has(tok));
    return new Map(options.interaction.selection === 'single' ? kept.slice(-1) : kept);
  }

  protected defaultUsables(): readonly Usable[] {
    return [];
  }

  #syncGlobalUsables(): void {
    if (this.#customRegistry) return;
    const registrations = Chart.#sharedCheck.registrations;
    if (this.#registeredSynced < registrations.length) {
      this.#registry.use(registrations.slice(this.#registeredSynced));
      this.#registeredSynced = registrations.length;
    }
  }

  #normalize(raw: AnyRow, onlyTheme = false): CanonicalOptions {
    this.#syncGlobalUsables();
    const registry = this.#registry;
    const normalizer = (type: string) =>
      registry.require<SeriesCompiler>('series', type).normalizer ??
      invalidOption(`Series compiler '${type}' is missing a normalizer`);
    const canonical = onlyTheme
      ? {
          ...this.#canonical,
          ...normalizeAppearance(raw, normalizer(this.#canonical.series[0].type)),
        }
      : normalizeOptionsCore(raw, normalizer);
    const theme = resolveTheme(canonical.theme, canonical.palette, registry);
    validateCanonicalTokens(canonical, theme);
    if (
      raw['animation'] !== undefined &&
      canonical.animation.enabled &&
      !registry.has('component', 'animate')
    ) {
      fail(
        'unknown-type',
        "Unknown component 'animate'. Register it with Chart.use(animate)",
        'animation',
      );
    }
    if (canonical.axisPointer) registry.require('component', 'axisPointer', 'axisPointer');
    if (canonical.brush) registry.require('component', 'brush', 'brush');
    if (canonical.zoom.enabled) registry.require('component', 'zoom');
    if (canonical.stream) registry.require('component', 'stream');
    if (raw['tooltip'] !== undefined && canonical.tooltip.enabled) {
      registry.require('component', 'tooltip');
    }
    if (raw['aria'] !== undefined && canonical.aria.enabled) {
      registry.require('component', 'a11y');
    }
    return canonical;
  }

  #syncAriaHost(): void {
    if (!this.#ariaModel) return;
    const a11yComp = this.#registry.get<A11yComponentDefinition>('component', 'a11y');
    if (!a11yComp) return;
    const state = a11yComp.toAriaHostState(this.#ariaModel, this.#focusedIndex, (sid, key) =>
      this.#selectedKeys.has(selectionToken(sid, key)),
    );
    const legend = this.#layout?.legend;
    if (state && legend && this.#ariaModel.keyboard && this.#canonical.legend.interactive) {
      state.legend = {
        items: legend.items,
        hidden: this.#hiddenLegend[legend.scope ?? 'series'],
        activate: (x, y) => this.#handleClick(x, y),
      };
    }
    this.#host.setAria?.(state);
  }

  #lineCache: ReadonlyMap<string, SeriesCompilerResult> | undefined;

  #invalidateInteraction() {
    this.#scheduler.invalidate(Dirty.INTERACTION | Dirty.RENDER);
  }

  #invalidateGeometry(): void {
    this.#lineCache = undefined;
    this.#baseScene = null;
    this.#pointHitIndex = null;
    this.#tooltipIndex = null;
    this.#buildTooltip = null;
    this.#tooltipPriorByRef = undefined;
  }

  #invalidateResize(): void {
    this.#cancelZoomFrame();
    this.#invalidateGeometry();
    this.#skipNextAnimation = true;
    this.#hideTooltip();
    this.#emit('resize', { ...this.#size });
    this.#redrawLayout();
  }

  #compileScene(fullResolution = false, reuseLayout = true) {
    this.#syncGlobalUsables();
    const { series, slices } = this.#hiddenLegend;
    return compileSceneCore(this.#displayedOptions, this.#dataResult, {
      ...this.#size,
      measurer: this.#adapter.measurer,
      ...(reuseLayout && this.#layout && { layout: this.#layout }),
      previousLines: fullResolution || this.#customRegistry ? undefined : this.#lineCache,
      registry: this.#registry,
      ...((series.size || slices.size) && { hidden: series, hiddenSlices: slices }),
      ...(this.#drillPaths.size > 0 && { drillPaths: this.#drillPaths }),
      ...(this.#nodeOffsets.size > 0 && { nodeOffsets: this.#nodeOffsets }),
      ...(this.#viewAxes && { fullAxes: this.#canonical.axes }),
      ...(fullResolution && { fullResolution }),
    });
  }

  #syncStreamData(): void {
    this.#streamDirty = false;
    this.#session!.dataResult = prepareData(
      this.#canonical,
      this.#hiddenLegend.series,
      this.#streamStore!.tables(),
    );
    this.#selectedKeys = this.#pruneSelection(
      this.#canonical,
      this.#dataResult,
      this.#hiddenLegend,
    );
    this.#cachedSelectedMarks = undefined;
  }

  #commit(flags: number, revision: number): void {
    this.#syncSize('dpr');
    if (flags & Dirty.DATA) {
      if (this.#streamStore) {
        this.#syncStreamData();
        this.#hovered = null;
        this.#hideTooltip();
      } else {
        this.#session!.dataResult = prepareData(
          this.#canonical,
          this.#hiddenLegend.series,
          this.#dataResult.tables,
        );
        this.#cachedSelectedMarks = undefined;
      }
    }
    const layoutChanged = (flags & (Dirty.DATA | Dirty.LAYOUT)) !== 0 || !this.#layout;
    if (layoutChanged) this.#lineCache = undefined;
    const structural = layoutChanged || (flags & Dirty.STYLE) !== 0 || !this.#baseScene;
    if (structural) {
      const compiled = this.#compileScene(false, !layoutChanged);
      if (layoutChanged) this.#inspection?.reset();
      this.#layout = compiled.layout;
      this.#anchors = compiled.anchors;
      this.#drillTargets = compiled.drillTargets;
      this.#linkTargets = compiled.linkTargets;
      if (!this.#customRegistry) this.#lineCache = compiled.lines;
      this.#baseScene = compiled.scene;
      this.#interactionMeta = compiled.interactionMeta;
      // Built-in themes change colors only. Injected compilers may also change geometry.
      const reuseGeometry = !layoutChanged && !this.#customRegistry;
      if (!reuseGeometry || !this.#pointHitIndex) {
        this.#pointHitIndex = indexPoints(compiled.anchors, this.#baseScene);
      }
      this.#origins = compiled.origins;
      const tipComp = this.#registry.get<TooltipComponentDefinition>('component', 'tooltip');
      if (tipComp && this.#canonical.tooltip.enabled) {
        const prior = reuseGeometry ? this.#tooltipIndex : null;
        this.#tooltipPriorByRef = prior?.byRef;
        const baseScene = this.#baseScene;
        const displayed = this.#displayedOptions;
        const dataResult = this.#dataResult;
        const layout = this.#layout!;
        const pointHit = this.#pointHitIndex;
        const { theme, anchors, axisFormats } = compiled;
        this.#buildTooltip = () =>
          tipComp.indexTooltip(
            baseScene,
            displayed,
            dataResult,
            layout,
            theme,
            anchors,
            pointHit,
            prior,
            axisFormats,
          );
        this.#tooltipIndex = null;
      } else {
        this.#buildTooltip = null;
        this.#tooltipPriorByRef = undefined;
        this.#tooltipIndex = null;
      }
      const a11yComp = this.#registry.get<A11yComponentDefinition>('component', 'a11y');
      if (a11yComp && (!reuseGeometry || !this.#ariaModel)) {
        this.#ariaModel = a11yComp.indexAria(
          this.#displayedOptions,
          this.#dataResult,
          this.#hiddenLegend.series,
          compiled.anchors,
          this.#hiddenLegend.slices,
          compiled.axisFormats,
          this.#tooltipPriorByRef,
        );
      }
      if (
        this.#focusedIndex !== null &&
        (!this.#ariaModel ||
          !this.#ariaModel.enabled ||
          !this.#ariaModel.keyboard ||
          this.#focusedIndex >= this.#ariaModel.count)
      ) {
        this.#focusedIndex = null;
      }
      this.#syncAriaHost();
    }

    this.#scene = this.#applyCurrentInteraction(this.#baseScene!);
    if (!this.#animator?.active && this.#scene !== this.#baseScene) {
      linkInteractionScene(this.#scene, this.#baseScene!);
    }

    const animation =
      structural &&
      this.#host.requestFrame &&
      this.#registry.get<{
        createAnimator: typeof createAnimator;
        shouldAnimate: typeof shouldAnimate;
      }>('component', 'animate');
    const skip = this.#skipNextAnimation;
    this.#skipNextAnimation = false;
    if (!structural && flags & Dirty.INTERACTION && this.#animator?.active) {
      const frame = this.#animator.currentScene;
      if (frame) this.#adapter.render(this.#applyCurrentInteraction(frame));
    } else if (animation) {
      this.#animator ??= animation.createAnimator({
        requestFrame: (cb) => this.#host.requestFrame!(cb),
        now: () => this.#host.now?.() ?? Date.now(),
        onFrame: (frame) => {
          if (this.#disposed) return;
          const rendered = this.#applyCurrentInteraction(frame);
          if (!this.#animator?.active && this.#baseScene && frame === this.#baseScene) {
            this.#scene = rendered;
            if (rendered !== this.#baseScene) linkInteractionScene(rendered, this.#baseScene);
          }
          this.#adapter.render(rendered);
        },
      });
      const immediate =
        skip ||
        !this.#canonical.animation.enabled ||
        !animation.shouldAnimate(
          this.#canonical.animation,
          this.#host.prefersReducedMotion?.() ?? false,
        );
      this.#animator.start(this.#baseScene!, this.#canonical.animation, this.#origins, immediate);
    } else {
      this.#adapter.render(this.#scene);
    }
    this.#emit('rendered', { revision });
  }

  #hideTooltip(): void {
    this.#touchTooltipPinned = false;
    this.#session?.host.setOutsideDismiss?.(null);
    this.#session?.host.setTooltip?.(null);
  }

  #clearLegendHover(): void {
    if (!this.#legendHovered && !this.#drillHovered && !this.#dragCursor && !this.#sliderCursor)
      return;
    this.#legendHovered = false;
    this.#drillHovered = false;
    this.#dragCursor = false;
    this.#sliderCursor = '';
    this.#host.setCursor?.('');
  }

  #sliderHit(x: number, y: number) {
    const slider = this.#layout?.slider;
    if (!this.#canonical.zoom.enabled || !this.#canonical.zoom.slider || !slider) return null;
    const z = this.#registry.get<ZoomComponentDefinition>('component', 'zoom');
    if (!z?.resolveSliderState || !z.hitTestSlider || !z.sliderDragRange) return null;
    const state = z.resolveSliderState(
      resolveAxisTicks,
      this.#canonical,
      this.#dataResult,
      this.#layout!,
      this.#canonical.axes,
      this.#viewAxes ?? this.#canonical.axes,
    );
    if (!state) return null;
    const part = z.hitTestSlider(slider, state, x, y);
    return part ? { z, slider, state, part } : null;
  }

  #hitLinkTarget(x: number, y: number): LinkHitTarget | null {
    for (let i = this.#linkTargets.length - 1; i >= 0; i--) {
      const link = this.#linkTargets[i]!;
      if (x < link.x0 || x > link.x1) continue;
      const span = link.x1 - link.x0;
      let t = 0;
      if (span > 0) {
        const target = (x - link.x0) / span;
        t = target;
        for (let k = 0; k < 4; k++) {
          const u = 1 - t;
          const fx = 1.5 * t * u + t * t * t - target;
          const dfx = 1.5 * (1 - 2 * t) + 3 * t * t;
          if (Math.abs(dfx) < 1e-6) break;
          t = Math.max(0, Math.min(1, t - fx / dfx));
        }
      }
      const yTop = link.y0 + (link.y1 - link.y0) * (3 * t * t - 2 * t * t * t);
      if (y >= yTop && y <= yTop + link.height) return link;
    }
    return null;
  }

  #setHoveredLink(next: { readonly seriesId: string; readonly linkIndex: number } | null): void {
    const prev = this.#hoveredLink;
    if (prev?.seriesId === next?.seriesId && prev?.linkIndex === next?.linkIndex) return;
    this.#hoveredLink = next;
    this.#invalidateInteraction();
  }

  #handlePointerDown(x: number, y: number): boolean {
    if (this.#disposed) return false;
    const sh = this.#sliderHit(x, y);
    if (sh) {
      if (sh.part === 'track') {
        const ranges = sh.z.sliderDragRange!(sh.state, 'track', x, x, sh.slider);
        if (ranges) {
          this.#view((zc, cur) =>
            zc.applyZoomRanges(resolveAxisTicks, this.#canonical, this.#dataResult, cur, ranges),
          );
        }
        return true;
      }
      this.#sliderDrag = { part: sh.part, startX: x, state: sh.state };
      this.#hideTooltip();
      this.#sliderCursor = sh.part === 'window' ? 'grabbing' : 'ew-resize';
      this.#host.setCursor?.(this.#sliderCursor);
      return true;
    }
    const hit = this.#hitTestWithAnchors(x, y);
    if (!hit) return false;
    const series = this.#canonical.series.find((s) => s.id === hit.ref.seriesId);
    if (!series?.draggable) return false;
    const existing = this.#nodeOffsets.get(series.id)?.get(hit.ref.dataIndex);
    this.#dragState = {
      seriesId: series.id,
      dataIndex: hit.ref.dataIndex,
      startX: x,
      startY: y,
      baseDx: existing?.[0] ?? 0,
      baseDy: existing?.[1] ?? 0,
      moved: false,
    };
    this.#setHoveredLink(null);
    this.#hideTooltip();
    this.#dragCursor = true;
    this.#host.setCursor?.('grabbing');
    return true;
  }

  #handlePointerUp(): void {
    if (this.#sliderDrag) {
      this.#sliderDrag = null;
      this.#sliderCursor = '';
      this.#host.setCursor?.('');
    }
    if (!this.#dragState) return;
    this.#dragState = null;
    this.#dragCursor = false;
    this.#host.setCursor?.('');
  }

  #hitDrillTarget(x: number, y: number): DrillTarget | null {
    for (const target of this.#drillTargets) {
      if (target.circle) {
        const dx = x - target.circle.cx;
        const dy = y - target.circle.cy;
        if (dx * dx + dy * dy <= target.circle.r * target.circle.r) return target;
      } else if (containsPoint(target.bounds, x, y)) {
        return target;
      }
    }
    return null;
  }

  #retainedLegendIds(options: CanonicalOptions, data: DataEngineResult): HiddenLegend {
    const retained = createHiddenLegend();
    const { series, slices } = this.#hiddenLegend;
    for (const s of options.series) {
      if (s.spec.type === 'pie') {
        if (!slices.size) continue;
        for (const key of data.tables.get(s.id)!.keys) {
          const id = pieLegendId(s.id, key);
          if (slices.has(id)) retained.slices.add(id);
        }
      } else if (series.has(s.id)) {
        retained.series.add(s.id);
      }
    }
    return retained;
  }

  #buildDataEvent(hit: HitResult, event?: Event): DataEvent<Row> | null {
    const { seriesId, dataIndex } = hit.ref;
    const table = this.#dataResult.tables.get(seriesId);
    const series = this.#canonical.series.find((s) => s.id === seriesId);
    if (!table || !series || !(dataIndex in table.rawData)) return null;
    return {
      seriesId,
      dataIndex,
      key: table.keyed ? table.keys[dataIndex]! : dataIndex,
      datum: table.rawData[dataIndex] as Datum<Row>,
      value: valueReader(series, table)(dataIndex),
      position: { x: hit.x, y: hit.y },
      ...(event !== undefined && { event }),
    };
  }

  #hitTestWithAnchors(
    x: number,
    y: number,
    retainHover = false,
    radius?: number,
  ): HitResult | null {
    const hit = this.#adapter.hitTest(x, y);
    if (hit || this.#animator?.active) return hit;
    if (retainHover && this.#hovered && this.#baseScene) {
      const neutral = hitTest(this.#baseScene, x, y);
      if (
        neutral?.ref.seriesId === this.#hovered.seriesId &&
        neutral.ref.dataIndex === this.#hovered.dataIndex
      ) {
        return neutral;
      }
    }
    return this.#pointHitIndex ? findNearestPointHit(this.#pointHitIndex, x, y, radius) : null;
  }

  #handleClick(x: number, y: number, event?: Event, pointerType?: string): void {
    if (this.#disposed) return;
    const isTouch =
      pointerType === 'touch' || (event as PointerEvent | undefined)?.pointerType === 'touch';
    if (this.#canonical.legend.interactive) {
      const item = hitTestLegend(this.#layout, x, y, isTouch ? 8 : 2);
      if (item) {
        const id = item.id ?? item.label;
        const hidden = this.#hiddenLegend[this.#layout?.legend?.scope ?? 'series'];
        if (!hidden.delete(id)) hidden.add(id);
        this.#selectedKeys = this.#pruneSelection(
          this.#canonical,
          this.#dataResult,
          this.#hiddenLegend,
        );
        this.#cachedSelectedMarks = undefined;
        this.#invalidateGeometry();
        this.#hovered = null;
        this.#focusedIndex = null;
        this.#hideTooltip();
        this.#cancelZoomFrame();
        const hadZoom = this.#viewAxes !== undefined;
        this.#viewAxes = undefined;
        this.#scheduler.invalidate(Dirty.DATA | Dirty.LAYOUT | Dirty.RENDER);
        if (hadZoom && this.#canonical.zoom.enabled) {
          const z = this.#registry.require<ZoomComponentDefinition>('component', 'zoom');
          this.#emit(
            'zoom',
            z.viewRanges(resolveAxisTicks, this.#canonical, this.#dataResult, this.#canonical.axes),
          );
        }
        return;
      }
    }
    const drill = this.#hitDrillTarget(x, y);
    if (drill) {
      this.drillTo(drill.path, drill.seriesId as I);
      return;
    }
    const hit = this.#hitTestWithAnchors(x, y, false, isTouch ? 24 : undefined);
    if (isTouch) {
      const shown = this.#showTooltip(x, y, hit, true);
      if (shown) {
        this.#touchTooltipPinned = true;
        this.#host.setOutsideDismiss?.(() => this.#handlePointerLeave());
        if (hit && this.#canonical.interaction.hover) this.#setHovered(hit.ref, x, y, event);
      } else {
        this.#hideTooltip();
        this.#setHovered(null, x, y, event);
      }
    }
    if (!hit) {
      if (this.#clearSelection()) this.#syncAriaHost();
      return;
    }
    this.#activate(hit, event);
  }

  #activate(hit: HitResult, event?: Event, keyboard = false) {
    const payload = this.#buildDataEvent(hit, event);
    if (!payload) return;
    const { key, seriesId } = payload;
    const mode = this.#canonical.interaction.selection;
    if (mode !== 'none' && key !== undefined) {
      const token = selectionToken(seriesId, key);
      const selected = this.#selectedKeys.delete(token);
      if (mode === 'single') this.#selectedKeys.clear();
      if (!selected) this.#selectedKeys.set(token, { seriesId, key });
      this.#cachedSelectedMarks = undefined;
      if (!keyboard) this.#syncAriaHost();
      this.#invalidateInteraction();
    }
    this.#emit('click', payload);
    if (this.#disposed) return;
    const series = this.#canonical.series.find((s) => s.id === seriesId);
    if (series?.drilldown) {
      const compiler = this.#registry.get<SeriesCompiler>('series', series.type);
      const table = this.#dataResult.tables.get(seriesId);
      if (compiler?.nextDrill && compiler.resolveDrill && table) {
        const currentPath = this.#drillPaths.get(seriesId) ?? [];
        const resolved = compiler.resolveDrill(table.rows, currentPath);
        const nextPath = compiler.nextDrill(
          table.rows,
          resolved >= 0 ? resolved : 0,
          payload.dataIndex,
        );
        if (nextPath !== null) this.drillTo(nextPath, seriesId as I);
      }
    }
  }

  #setHovered(
    next: { seriesId: string; dataIndex: number } | null,
    x: number,
    y: number,
    event?: Event,
  ): void {
    const prev = this.#hovered;
    if (next?.seriesId === prev?.seriesId && next?.dataIndex === prev?.dataIndex) return;
    if (prev) {
      const leave = this.#buildDataEvent({ ref: prev, x, y }, event);
      if (leave) this.#emit('pointerleave', leave);
      if (this.#disposed) return;
    }
    this.#hovered = next;
    if (next) {
      const enter = this.#buildDataEvent({ ref: next, x, y }, event);
      if (enter) this.#emit('pointerenter', enter);
      if (this.#disposed) return;
    }
    if (this.#hasHoverVisualState()) {
      this.#invalidateInteraction();
    }
  }

  #handlePointerMove(x: number, y: number, event?: Event): void {
    if (this.#disposed) return;
    if (this.#sliderDrag && this.#layout?.slider) {
      const z = this.#registry.get<ZoomComponentDefinition>('component', 'zoom');
      const ranges = z?.sliderDragRange?.(
        this.#sliderDrag.state,
        this.#sliderDrag.part,
        this.#sliderDrag.startX,
        x,
        this.#layout.slider,
      );
      if (ranges) {
        this.#view(
          (zc, cur) =>
            zc.applyZoomRanges(resolveAxisTicks, this.#canonical, this.#dataResult, cur, ranges),
          true,
        );
      }
      return;
    }
    if (this.#dragState) {
      const ds = this.#dragState;
      const dx = x - ds.startX;
      const dy = y - ds.startY;
      if (!ds.moved && dx * dx + dy * dy >= 4) ds.moved = true;
      let map = this.#nodeOffsets.get(ds.seriesId);
      if (!map) {
        map = new Map();
        this.#nodeOffsets.set(ds.seriesId, map);
      }
      map.set(ds.dataIndex, [ds.baseDx + dx, ds.baseDy + dy]);
      this.#skipNextAnimation = true;
      this.#invalidateGeometry();
      this.#scheduler.invalidate(Dirty.LAYOUT | Dirty.RENDER);
      return;
    }
    const isTouch = (event as PointerEvent | undefined)?.pointerType === 'touch';
    if (!isTouch) {
      const sh = this.#sliderHit(x, y);
      if (sh) {
        const nextCursor =
          sh.part === 'window' ? 'grab' : sh.part === 'track' ? 'pointer' : 'ew-resize';
        if (this.#sliderCursor !== nextCursor) {
          this.#sliderCursor = nextCursor;
          this.#host.setCursor?.(nextCursor);
        }
        this.#setHovered(null, x, y, event);
        this.#hideTooltip();
        return;
      }
      if (this.#sliderCursor) {
        this.#sliderCursor = '';
        this.#host.setCursor?.('');
      }
    }
    if (this.#focusedIndex !== null) {
      this.#focusedIndex = null;
      this.#syncAriaHost();
    }
    const onLegend =
      this.#canonical.legend.interactive &&
      hitTestLegend(this.#layout, x, y, isTouch ? 8 : 2) !== null;
    const onDrill = !onLegend && this.#hitDrillTarget(x, y) !== null;
    if (!isTouch && (onLegend !== this.#legendHovered || onDrill !== this.#drillHovered)) {
      this.#legendHovered = onLegend;
      this.#drillHovered = onDrill;
      this.#host.setCursor?.(
        onLegend || onDrill || this.#hovered
          ? 'pointer'
          : this.#canonical.zoom.enabled &&
              this.#canonical.zoom.pan &&
              this.#layout &&
              containsPoint(this.#layout.plot, x, y)
            ? 'grab'
            : '',
      );
    }
    if (onLegend || onDrill) {
      this.#setHovered(null, x, y, event);
      this.#hideTooltip();
      return;
    }
    if (!this.#canonical.interaction.hover && !this.#canonical.tooltip.enabled) return;
    const hit = this.#hitTestWithAnchors(x, y, true, isTouch ? 24 : undefined);
    if (!hit && this.#linkTargets.length > 0) {
      const link = this.#hitLinkTarget(x, y);
      if (link) {
        if (this.#dragCursor) {
          this.#dragCursor = false;
          this.#host.setCursor?.('');
        }
        if (this.#canonical.interaction.hover) {
          this.#setHovered(null, x, y, event);
          if (this.#disposed) return;
          this.#setHoveredLink({ seriesId: link.seriesId, linkIndex: link.linkIndex });
        }
        if (this.#canonical.tooltip.enabled && this.#host.setTooltip) {
          const theme = resolveTheme(
            this.#canonical.theme,
            this.#canonical.palette,
            this.#registry,
          );
          const fmt = createValueFormatter(this.#canonical.locale);
          this.#host.setTooltip({
            x,
            y,
            width: this.#size.width,
            height: this.#size.height,
            title: `${link.sourceLabel} → ${link.targetLabel}`,
            rows: [{ label: 'Flow', value: fmt(link.value, undefined), color: link.color }],
            theme: {
              background: theme.background,
              text: theme.tokens['text'] ?? '#334155',
              muted: theme.mutedText,
              border: theme.tokens['border'] ?? '#e2e8f0',
            },
            ...(isTouch && { preferAbove: true }),
          });
        }
        return;
      }
    }
    if (this.#hoveredLink) this.#setHoveredLink(null);
    if (!isTouch) {
      const onDragNode =
        hit !== null &&
        this.#canonical.series.some((s) => s.id === hit.ref.seriesId && s.draggable);
      if (onDragNode !== this.#dragCursor) {
        this.#dragCursor = onDragNode;
        this.#host.setCursor?.(onDragNode ? 'grab' : '');
      }
    }
    if (this.#canonical.interaction.hover) {
      this.#setHovered(hit?.ref ?? null, x, y, event);
      if (this.#disposed) return;
    }
    if (this.#canonical.tooltip.enabled) this.#showTooltip(x, y, hit, isTouch);
  }

  #showTooltip(x: number, y: number, hit: HitResult | null, isTouch = false): boolean {
    if (!this.#tooltipIndex && this.#buildTooltip) {
      this.#tooltipIndex = this.#buildTooltip();
      this.#buildTooltip = null;
      this.#tooltipPriorByRef = undefined;
    }
    const index = this.#tooltipIndex;
    if (!index) return false;
    const tipComp = this.#registry.get<TooltipComponentDefinition>('component', 'tooltip');
    if (tipComp && this.#host.setTooltip) {
      const tip = tipComp.resolveTooltip(
        index,
        x,
        y,
        hit,
        (error) => this.#emit('error', { error }),
        isTouch ? 24 : undefined,
      );
      this.#session?.host.setTooltip?.(tip && isTouch ? { ...tip, preferAbove: true } : tip);
      return tip !== null;
    }
    return false;
  }

  #handlePointerLeave(event?: Event): void {
    if (this.#disposed) return;
    if (
      this.#touchTooltipPinned &&
      event?.type === 'pointerleave' &&
      (event as PointerEvent).pointerType === 'touch'
    ) {
      return;
    }
    this.#clearLegendHover();
    this.#sliderDrag = null;
    this.#dragState = null;
    if (this.#hoveredLink) this.#setHoveredLink(null);
    this.#hideTooltip();
    this.#setHovered(null, 0, 0, event);
  }

  #handleKeyDown(key: string, event?: Event): void {
    if (this.#disposed || !this.#ariaModel?.enabled || !this.#ariaModel.keyboard) return;
    const { count, itemAt } = this.#ariaModel;
    const next = this.#registry
      .get<A11yComponentDefinition>('component', 'a11y')
      ?.nextFocus(key, this.#focusedIndex, count);
    if (key === 'Escape') return this.#handleBlur(event, true);
    const index = next ?? (key === 'Enter' || key === ' ' ? this.#focusedIndex : null);
    if (index === null) return;
    const item = itemAt(index);
    if (!item) return;
    event?.preventDefault?.();
    const { seriesId, dataIndex, x, y } = item;
    const hit = { ref: { seriesId, dataIndex }, x, y };
    if (next === undefined) this.#activate(hit, event, true);
    else {
      this.#focusedIndex = index;
      if (this.#canonical.interaction.hover) this.#setHovered(hit.ref, x, y, event);
      this.#showTooltip(x, y, hit);
    }
    this.#syncAriaHost();
  }

  #clearSelection() {
    if (!this.#selectedKeys.size) return false;
    this.#selectedKeys.clear();
    this.#cachedSelectedMarks = undefined;
    this.#invalidateInteraction();
    return true;
  }

  #handleBlur(event?: Event, clearSelection = false): void {
    if (this.#disposed) return;
    const hadFocus = this.#focusedIndex !== null;
    this.#focusedIndex = null;
    this.#hideTooltip();
    this.#setHovered(null, 0, 0, event);
    if (this.#disposed) return;
    const changed = clearSelection && this.#clearSelection();
    if (changed || hadFocus) this.#syncAriaHost();
  }

  #emit<E extends keyof EventMap<Row>>(event: E, payload: EventMap<Row>[E]): void {
    for (const entry of [...this.#listeners]) {
      if (entry.event !== event) continue;
      if (entry.selector) {
        const dataPayload = payload as DataEvent<Row>;
        if (dataPayload.seriesId !== entry.selector.series) continue;
        if (entry.selector.key !== undefined && dataPayload.key !== entry.selector.key) continue;
      }
      try {
        (entry.handler as (p: EventMap<Row>[E]) => void)(payload);
      } catch {
        // Handler failures must not interrupt other subscribers (api-spec.md §3).
      }
    }
  }

  #prepareStream(options: CanonicalOptions, prior?: StreamStore | null, patch?: AnyRow) {
    if (!options.stream) return null;
    return prior
      ? prior.sync(options, patch)
      : this.#registry
          .require<StreamComponentDefinition>('component', 'stream')
          .createStreamStore(options);
  }

  #commitOptions(
    candidateRaw: AnyRow,
    replacing: boolean,
    onlyTheme = false,
    patchObj?: Record<string, unknown>,
  ): this {
    const candidateCanonical = this.#normalize(candidateRaw, onlyTheme);
    let nextStreamStore: StreamStore | null = this.#streamStore;
    if (!onlyTheme) {
      nextStreamStore = this.#prepareStream(
        candidateCanonical,
        replacing ? null : this.#streamStore,
        patchObj,
      );
      const full = prepareData(candidateCanonical, undefined, nextStreamStore?.tables());
      const hidden = replacing
        ? createHiddenLegend()
        : this.#retainedLegendIds(candidateCanonical, full);
      const data = hidden.series.size
        ? prepareData(candidateCanonical, hidden.series, full.tables)
        : full;
      this.#selectedKeys = replacing
        ? new Map()
        : this.#pruneSelection(candidateCanonical, data, hidden);
      if (replacing) {
        this.#drillPaths.clear();
        this.#drillTargets = [];
        this.#nodeOffsets.clear();
        this.#linkTargets = [];
        this.#hoveredLink = null;
        this.#dragState = null;
        this.#sliderDrag = null;
        this.#sliderCursor = '';
      } else {
        if (!candidateCanonical.zoom.slider) {
          this.#sliderDrag = null;
          this.#sliderCursor = '';
        }
        if (this.#drillPaths.size > 0) {
          for (const [sid, path] of [...this.#drillPaths]) {
            const s = candidateCanonical.series.find((item) => item.id === sid);
            const compiler = s && this.#registry.get<SeriesCompiler>('series', s.type);
            const table = data.tables.get(sid);
            if (
              !s ||
              !s.drilldown ||
              !compiler?.resolveDrill ||
              !table ||
              compiler.resolveDrill(table.rows, path) < 0
            ) {
              this.#drillPaths.delete(sid);
            }
          }
        }
        if (this.#nodeOffsets.size > 0) {
          for (const [sid, map] of [...this.#nodeOffsets]) {
            const s = candidateCanonical.series.find((item) => item.id === sid);
            const len = data.tables.get(sid)?.rawData.length ?? 0;
            if (!s?.draggable || !len) {
              this.#nodeOffsets.delete(sid);
              continue;
            }
            for (const di of [...map.keys()]) {
              if (di >= len) map.delete(di);
            }
            if (!map.size) this.#nodeOffsets.delete(sid);
          }
        }
      }
      this.#hiddenLegend = hidden;
      this.#session!.dataResult = data;
      this.#cachedSelectedMarks = undefined;
      this.#invalidateGeometry();
      this.#interactionMeta = null;
    }

    // Commit only after validation + data preparation succeed.
    this.#streamStore = nextStreamStore;
    this.#streamDirty = false;
    this.#session!.rawOptions = candidateRaw;
    this.#session!.canonical = candidateCanonical;
    this.#syncBindings();
    if (!onlyTheme) this.#syncZoom();
    if (this.#syncSize() || replacing) {
      if (onlyTheme) this.#invalidateGeometry();
      this.#layout = null;
    }
    this.#hovered = null;
    this.#focusedIndex = null;
    this.#skipNextAnimation = false;
    if (replacing) this.#animator?.reset();
    this.#clearLegendHover();
    this.#hideTooltip();
    this.#scheduler.invalidate(
      onlyTheme ? Dirty.STYLE | Dirty.RENDER : Dirty.LAYOUT | Dirty.STYLE | Dirty.RENDER,
    );
    return this;
  }

  /** Atomically validate and merge a partial patch; invalid patches leave the previous model intact. */
  update(patch: ChartPatch<NoInfer<Row>, A>): this {
    this.#assertAlive();
    const candidateRaw = applyChartPatch(this.#session!.rawOptions, patch, true);
    const patchObj = patch as Record<string, unknown>;
    const onlyTheme =
      (patchObj['theme'] !== undefined || patchObj['palette'] !== undefined) &&
      Object.keys(patchObj).every(
        (k) => patchObj[k] === undefined || k === 'theme' || k === 'palette',
      );
    return this.#commitOptions(candidateRaw, false, onlyTheme, patchObj);
  }

  /** Atomically replace full options, resetting transient view state while reusing host & adapter. */
  replace(options: ChartOptions<Row, A, I>): this {
    this.#assertAlive();
    return this.#commitOptions(cloneOptionSnapshot(options as unknown as AnyRow), true);
  }

  /** Returns a detached public-shape snapshot without materialized defaults or transient state. */
  getOption(): ChartOptions<Row, A, string> {
    this.#assertAlive();
    return cloneOptionSnapshot(this.#session!.rawOptions) as unknown as ChartOptions<
      Row,
      A,
      string
    >;
  }

  /** Subscribe to chart or scoped data events. Returns an idempotent unsubscribe function (no `off()`). */
  on<E extends keyof EventMap<Row>>(
    event: E,
    handler: (event: EventMap<Row>[E]) => void,
  ): Unsubscribe;
  on<E extends DataEventName>(
    event: E,
    selector: Selector<I>,
    handler: (event: EventMap<Row>[E]) => void,
  ): Unsubscribe;
  on(
    event: string,
    selectorOrHandler: Selector<I> | ((event: never) => void),
    maybeHandler?: (event: never) => void,
  ): Unsubscribe {
    this.#assertAlive();
    if (!ALL_EVENTS.includes(event)) {
      invalidOption(unknownMessage('event', event, ALL_EVENTS as string[]));
    }
    let selector: Selector<I> | undefined;
    let handler: (event: never) => void;
    if (typeof selectorOrHandler === 'function') {
      handler = selectorOrHandler;
    } else {
      if (!DATA_EVENTS.has(event)) {
        invalidOption(`Event '${event}' does not support scoped selectors`);
      }
      if (!selectorOrHandler || typeof selectorOrHandler !== 'object') {
        invalidOption('Event selector requires a series id');
      }
      checkObj(selectorOrHandler, ['series', 'key'], 'selector option', 'selector');
      if (typeof selectorOrHandler.series !== 'string') {
        invalidOption('Event selector requires a series id', 'selector.series');
      }
      if (
        selectorOrHandler.key !== undefined &&
        typeof selectorOrHandler.key !== 'string' &&
        (typeof selectorOrHandler.key !== 'number' || !Number.isFinite(selectorOrHandler.key))
      ) {
        invalidOption('Event selector key must be a string or finite number', 'selector.key');
      }
      const seriesIds = this.#canonical.series.map((s) => s.id);
      if (!seriesIds.includes(selectorOrHandler.series)) {
        fail('invalid-binding', unknownMessage('series', selectorOrHandler.series, seriesIds));
      }
      if (typeof maybeHandler !== 'function') {
        invalidOption('Event handler must be a function');
      }
      selector = selectorOrHandler;
      handler = maybeHandler;
    }

    const entry: ListenerEntry = { event, selector, handler };
    this.#listeners.add(entry);
    return () => {
      this.#listeners.delete(entry);
    };
  }

  /** Remeasures host container and schedules layout & render. */
  resize(): this {
    this.#assertAlive();
    this.#syncSize('manual');
    this.#invalidateResize();
    return this;
  }

  /** Programmatically sets zoom bounds on one or more zoom-enabled axes. */
  setZoom(ranges: ZoomRanges<NoInfer<A>>): this {
    this.#assertAlive();
    this.#view((z, cur) =>
      z.applyZoomRanges(
        resolveAxisTicks,
        this.#canonical,
        this.#dataResult,
        cur,
        ranges as ZoomRanges,
      ),
    );
    return this;
  }

  /** Resets all zoomable axes back to their full displayed domains. */
  resetZoom(): this {
    this.#assertAlive();
    this.#view(() => this.#canonical.axes);
    return this;
  }

  #resolveDrillSeries(seriesId?: string) {
    if (seriesId !== undefined) {
      if (typeof seriesId !== 'string' || !seriesId) {
        invalidOption('Expected a non-empty string', 'seriesId');
      }
      const ids = this.#canonical.series.map((s) => s.id);
      const series = this.#canonical.series.find((s) => s.id === seriesId);
      if (!series) {
        fail('invalid-binding', unknownMessage('series', seriesId, ids), 'seriesId');
      }
      if ((series.type !== 'treemap' && series.type !== 'sunburst') || !series.drilldown) {
        fail('unsupported', `Drilldown is not enabled for series '${seriesId}'`, 'drilldown');
      }
      return series;
    }
    const matches = this.#canonical.series.filter((s) => s.drilldown);
    if (!matches.length) fail('unsupported', 'Drilldown is not enabled', 'drilldown');
    if (matches.length > 1) {
      invalidOption('Specify seriesId when multiple drilldown series exist', 'seriesId');
    }
    return matches[0]!;
  }

  /** Navigates a drilldown-enabled treemap or sunburst series to the specified branch path. */
  drillTo(path: readonly string[], seriesId?: I): this {
    this.#assertAlive();
    if (!Array.isArray(path)) invalidOption('Expected an array of branch names', 'path');
    const normalized = path.map((seg, i) => checkString(seg, `path[${i}]`));
    const series = this.#resolveDrillSeries(seriesId);
    const compiler = this.#registry.get<SeriesCompiler>('series', series.type);
    const table = this.#dataResult.tables.get(series.id);
    if (!compiler?.resolveDrill || !table) {
      fail('unsupported', `Drilldown is not supported for '${series.type}'`, 'drilldown');
    }
    const idx = compiler.resolveDrill(table.rows, normalized);
    if (idx < 0) {
      invalidOption(`Unknown drilldown path '${normalized.join(' > ')}'`, 'path');
    }
    const prev = this.#drillPaths.get(series.id) ?? [];
    if (prev.length === normalized.length && prev.every((seg, i) => seg === normalized[i])) {
      return this;
    }
    if (normalized.length === 0) this.#drillPaths.delete(series.id);
    else this.#drillPaths.set(series.id, normalized);
    this.#hovered = null;
    this.#focusedIndex = null;
    this.#clearLegendHover();
    this.#hideTooltip();
    this.#invalidateGeometry();
    this.#scheduler.invalidate(Dirty.LAYOUT | Dirty.RENDER);
    this.#emit('drilldown', {
      seriesId: series.id,
      path: [...normalized],
      node: table.rawData[idx] as HierarchyNode,
    });
    return this;
  }

  /** Navigates a drilldown-enabled treemap or sunburst series up one level toward the root. */
  drillUp(seriesId?: I): this {
    this.#assertAlive();
    const series = this.#resolveDrillSeries(seriesId);
    const prev = this.#drillPaths.get(series.id) ?? [];
    if (!prev.length) return this;
    return this.drillTo(prev.slice(0, -1), series.id as I);
  }

  /** Appends one or more streaming points to a bounded ring buffer without mutating initial `data`. */
  append(data: StreamInput<NoInfer<Row>>): this;
  append(seriesId: I, data: StreamInput<NoInfer<Row>>): this;
  append(...args: unknown[]): this {
    this.#assertAlive();
    if (!this.#streamStore) {
      fail('unsupported', 'Streaming is not enabled', 'stream');
    }
    if (this.#streamStore.appendArgs(args, this.#canonical, this.#dataResult.axes)) {
      this.#streamDirty = true;
      this.#cachedSelectedMarks = undefined;
      this.#invalidateGeometry();
      this.#scheduler.invalidate(Dirty.DATA | Dirty.LAYOUT | Dirty.RENDER);
    }
    return this;
  }

  /** Waits for the currently scheduled revision to commit (does not wait for future updates). */
  flush(): Promise<void> {
    if (this.#pendingZoomFrame) {
      this.#cancelZoomFrame();
      this.#redrawLayout();
    }
    return this.#scheduler.flush();
  }

  /** Flushes pending updates and exports the committed scene or its visible data. */
  export(format: 'png' | 'jpeg' | 'webp', options?: RasterExportOptions): Promise<Blob>;
  export(format: 'svg', options?: SvgExportOptions): Promise<string>;
  export(format: 'csv' | 'json'): Promise<string>;
  async export(
    format: string,
    options: RasterExportOptions & SvgExportOptions = {},
  ): Promise<Blob | string> {
    this.#assertAlive();
    if (!EXPORT_FORMATS.includes(format)) {
      fail('unsupported', unknownMessage('export format', format, EXPORT_FORMATS as string[]));
    }
    const isData = format === 'csv' || format === 'json';
    checkObj(
      options,
      isData ? [] : format === 'svg' ? SVG_EXPORT_KEYS : RASTER_EXPORT_KEYS,
      'export option',
      'export',
    );
    await this.flush();
    this.#assertAlive();
    if (!this.#scene) fail('not-rendered', 'Nothing has been rendered yet');

    if (isData)
      return exportData(
        format,
        this.#canonical,
        this.#dataResult,
        this.#anchors!,
        this.#layout!.plot,
      );
    const bg =
      options.background !== undefined
        ? resolveColor(
            options.background,
            resolveTheme(this.#canonical.theme, this.#canonical.palette, this.#registry).tokens,
            'export.background',
          )
        : undefined;

    const fullResolution = checkBool(options.fullResolution, false, 'export.fullResolution');
    let exportScene = this.#scene;
    if (fullResolution && this.#layout) {
      const compiled = this.#compileScene(true);
      exportScene = this.#applyCurrentInteraction(compiled.scene, compiled.interactionMeta);
    }

    if (format === 'svg') {
      const { toSvg } = this.#registry.require<{ toSvg(scene: Scene): string }>('renderer', 'svg');
      const target = bg !== undefined ? { ...exportScene, background: bg } : exportScene;
      return toSvg(target);
    }

    const scale = checkPositive(options.scale ?? 1, 'export.scale');
    if (options.quality !== undefined) checkNumber(options.quality, 'export.quality', 0, 1);
    return this.#adapter.toBlob({
      format: format as 'png' | 'jpeg' | 'webp',
      scale,
      ...(bg !== undefined && { background: bg }),
      ...(options.quality !== undefined && { quality: options.quality }),
      ...((this.#animator?.active || options.fullResolution) && { scene: exportScene }),
    });
  }

  /** Idempotently releases observers, listeners, scheduled work, and the graphics adapter. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    unregisterLinkBridge(this);
    this.#emit('dispose', { type: 'dispose' });
    this.#linkZoom.clear();
    this.#linkPointer.clear();
    this.#linkBrush.clear();
    this.#animator?.reset();
    this.#animator = null;
    this.#scheduler.dispose();
    this.#inspection?.dispose();
    this.#inspection = undefined;
    this.#stopZoom?.();
    this.#stopZoom = undefined;
    this.#cancelZoomFrame();
    this.#streamStore = null;
    this.#stopResize?.();
    this.#stopResize = null;
    this.#stopKeyboard?.();
    this.#stopKeyboard = null;
    while (this.#teardowns.length > 0) this.#teardowns.pop()!();
    this.#listeners.clear();
    this.#hiddenLegend = createHiddenLegend();
    this.#selectedKeys.clear();
    this.#drillPaths.clear();
    this.#drillTargets = [];
    this.#nodeOffsets.clear();
    this.#linkTargets = [];
    this.#hoveredLink = null;
    this.#dragState = null;
    this.#sliderDrag = null;
    this.#clearLegendHover();
    this.#hideTooltip();
    this.#host.setAria?.(null);
    this.#host.dispose?.();
    this.#adapter.dispose();
    this.#invalidateGeometry();
    this.#interactionMeta = null;
    this.#cachedSelectedMarks = undefined;
    this.#scene = null;
    this.#anchors = null;
    this.#layout = null;
    this.#ariaModel = null;
    this.#hovered = null;
    this.#session = this.#registrations = null;
    this.#viewAxes = undefined;
    this.#origins = new Map();
    this.#focusedIndex = null;
  }
}
