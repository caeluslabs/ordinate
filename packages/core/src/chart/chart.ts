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
  CandlestickDatum,
  ChartOptions,
  ChartPatch,
  DataEvent,
  DataEventName,
  Datum,
  EventMap,
  FullOptions,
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
  SvgExportOptions,
  Unsubscribe,
  Usable as PublicUsable,
  WaterfallItem,
} from '../api/ordinate-api.js';
import {
  applyInteractionStates,
  compileSceneCore,
  markStateKey,
  type CompiledInteractionMeta,
} from '../compile/compile-scene-core.js';
import {
  resolveStyleColors,
  type SeriesCompiler,
  type SeriesCompilerResult,
  type SeriesNormalizer,
} from '../compile/series-compiler.js';
import type { changeView, ViewGesture } from './viewport.js';
import { containsPoint } from '../scene/bounds.js';
import { prepareData } from '../data/engine.js';
import type { DataEngineResult } from '../data/types.js';
import { invalidOption, OrdinateError } from '../diagnostics/errors.js';
import { unknownMessage } from '../diagnostics/suggest.js';
import { hitTestLegend, layoutChart } from '../layout/layout.js';
import { pieLegendId } from '../layout/legend.js';
import type { ChartLayout } from '../layout/types.js';
import {
  normalizeAppearance,
  normalizeInit,
  normalizeOptionsCore,
} from '../normalize/normalize-core.js';
import { checkBool, checkNumber, checkPositive } from '../normalize/validate.js';
import type { AnyRow, CanonicalOptions, NormalizedInit } from '../normalize/types.js';
import { validateBuiltinRegistration } from '../registry/reserved.js';
import { createRegistry, type Registry, type Usable } from '../registry/registry.js';
import { createScheduler, Dirty, type ScheduleFn, type Scheduler } from '../scheduler/scheduler.js';
import { hitTest, type HitResult } from '../scene/hit-test.js';
import { linkHitTestScene } from '../scene/link-hit-test.js';
import { indexPoints, findNearestPointHit, type PointGeometry } from '../scene/point-hit.js';
import type { Scene } from '../scene/types.js';
import { resolveColor, resolveTheme, type ResolvedTheme } from '../theme/theme.js';
import type { AriaIndex, indexAria, toAriaHostState } from './a11y.js';
import { valueReader } from './mark-utils.js';
import { applyChartPatch, cloneOptionSnapshot } from './patch.js';
import type { indexTooltip, resolveTooltip, TooltipGeometry } from './tooltip.js';

interface TooltipComponentDefinition {
  readonly indexTooltip: typeof indexTooltip;
  readonly resolveTooltip: typeof resolveTooltip;
}

interface A11yComponentDefinition {
  readonly indexAria: typeof indexAria;
  readonly toAriaHostState: typeof toAriaHostState;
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
    | GaugeData;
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

const DATA_EVENTS = new Set<string>(['click', 'pointerenter', 'pointerleave']);
const RASTER_FORMATS = new Set<string>(['png', 'jpeg', 'webp']);

/** Eagerly resolves all option color tokens so constructor/update/replace fail synchronously & atomically. */
function validateCanonicalTokens(options: CanonicalOptions, theme: ResolvedTheme): void {
  for (const [id, cfg] of Object.entries(options.axes)) {
    if (typeof cfg.grid === 'object' && cfg.grid.style) {
      resolveStyleColors(cfg.grid.style, theme, `axes.${id}.grid.style`);
    }
  }
  options.series.forEach((s, i) => {
    const p = `series[${i}]`;
    if (s.color !== undefined) resolveColor(s.color, theme.tokens, `${p}.color`);
    if (s.style) resolveStyleColors(s.style, theme, `${p}.style`);
    if (s.area?.style) resolveStyleColors(s.area.style, theme, `${p}.area.style`);
    for (const key of ['hover', 'selected', 'dimmed'] as const) {
      const style = s.states?.[key];
      if (style) resolveStyleColors(style, theme, `${p}.states.${key}`);
    }
  });
}

type Selection = Map<string, { seriesId: string; key: Key }>;

const selectionToken = (seriesId: string, key: Key): string =>
  `${seriesId}\0${typeof key}:${String(key)}`;

interface ListenerEntry {
  readonly event: string;
  readonly selector?: { readonly series: string; readonly key?: Key };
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
  private static readonly sharedCheck = createRegistry(validateBuiltinRegistration);

  /** Atomically expands registrations and plugins for charts using the shared registry. */
  static use(items: PublicUsable | readonly PublicUsable[]): void {
    Chart.sharedCheck.use(items as Usable | readonly Usable[]);
  }

  private rawOptions: AnyRow;
  private canonical: CanonicalOptions;
  private dataResult: DataEngineResult;
  private layout: ChartLayout | null = null;
  private baseScene: Scene | null = null;
  private interactionMeta: CompiledInteractionMeta | null = null;
  private pointHitIndex: PointGeometry | null = null;
  private origins: ReadonlyMap<string, SeriesOrigin> = new Map();
  private cachedSelectedMarks: Set<string> | undefined = undefined;
  private selectionDirty = true;
  private scene: Scene | null = null;
  private tooltipIndex: TooltipGeometry | null = null;
  private ariaModel: AriaIndex | null = null;
  private readonly registry: Registry;
  private readonly customRegistry: boolean;
  private registeredSynced = 0;
  private readonly initCfg: NormalizedInit;
  private readonly adapter: GraphicsAdapter;
  private readonly host: HostEnvironment;
  private readonly scheduler: Scheduler;
  private animator: Animator | null = null;
  private readonly listeners = new Set<ListenerEntry>();
  private readonly teardowns: Array<() => void> = [];
  private stopResize: (() => void) | null = null;
  private stopZoom?: (() => void) | undefined;
  private viewAxes?: CanonicalOptions['axes'] | undefined;
  private stopKeyboard: (() => void) | null = null;
  private width: number;
  private height: number;
  private dpr: number;
  private hovered: { seriesId: string; dataIndex: number } | null = null;
  private focusedIndex: number | null = null;
  private selectedKeys: Selection = new Map();
  private hiddenLegend = createHiddenLegend();
  private legendHovered = false;
  private skipNextAnimation = false;
  private disposed = false;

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
    this.customRegistry = services.registry !== undefined;
    this.registry = services.registry ?? createRegistry();
    if (!this.customRegistry) {
      const defaults = this.defaultUsables();
      if (defaults.length > 0) this.registry.use(defaults);
    }

    this.initCfg = normalizeInit(init);
    this.syncGlobalUsables();
    this.rawOptions = cloneOptionSnapshot(options as unknown as AnyRow);
    this.canonical = normalizeOptionsCore(this.rawOptions, (type) => this.resolveNormalizer(type));
    this.validateOptions(this.rawOptions, this.canonical);
    this.dataResult = prepareData(this.canonical);

    const adapterFactory = services.adapter
      ? undefined
      : this.registry.require<() => GraphicsAdapter>('renderer', this.initCfg.renderer);
    this.host = services.host ?? createBrowserHost(container, this.registry);
    this.adapter = services.adapter ?? adapterFactory!();

    const size = this.resolveSize();
    this.width = size.width;
    this.height = size.height;
    this.dpr = this.resolveDpr();

    this.adapter.mount(this.host.element, {
      renderer: this.initCfg.renderer,
      width: Math.max(1, this.width),
      height: Math.max(1, this.height),
      devicePixelRatio: this.dpr,
    });

    this.scheduler = createScheduler((flags, rev) => this.commit(flags, rev), {
      ...(services.schedule !== undefined && { schedule: services.schedule }),
      onError: (error) => this.emit('error', { error }),
    });

    this.syncResizeObserver();
    this.syncKeyboard();
    this.syncZoom();
    if (this.initCfg.devicePixelRatio === undefined && this.host.observeDpr) {
      this.teardowns.push(this.host.observeDpr(() => this.handleDprChange()));
    }
    if (this.host.onFontsReady) {
      this.teardowns.push(this.host.onFontsReady(() => this.handleFontsLoaded()));
    }

    this.teardowns.push(
      this.host.bindPointer({
        onClick: (x, y, event) => this.handleClick(x, y, event),
        onMove: (x, y, event) => this.handlePointerMove(x, y, event),
        onLeave: (event) => this.handlePointerLeave(event),
      }),
    );

    this.scheduler.invalidate(Dirty.LAYOUT | Dirty.STYLE | Dirty.RENDER);
  }

  private assertAlive(): void {
    if (this.disposed) throw new OrdinateError('disposed', 'The chart has been disposed');
  }

  private resolveDpr(): number {
    if (this.initCfg.devicePixelRatio !== undefined) return this.initCfg.devicePixelRatio;
    return this.host.devicePixelRatio > 0 ? this.host.devicePixelRatio : 1;
  }

  private resizeAdapter(): void {
    this.adapter.resize(Math.max(1, this.width), Math.max(1, this.height), this.dpr);
  }

  private handleDprChange(): void {
    if (this.disposed) return;
    const nextDpr = this.resolveDpr();
    if (nextDpr === this.dpr) return;
    this.dpr = nextDpr;
    this.resizeAdapter();
  }

  private resolveSize(): { width: number; height: number } {
    const measured = this.host.measure(
      this.canonical.responsive.aspectRatio,
      this.canonical.responsive.minHeight,
    );
    const width = this.initCfg.width === 'auto' ? measured.width : this.initCfg.width;
    const height = this.initCfg.height === 'auto' ? measured.height : this.initCfg.height;
    return { width: Math.max(0, width), height: Math.max(0, height) };
  }

  private syncResizeObserver(): void {
    const want =
      this.canonical.responsive.enabled &&
      (this.initCfg.width === 'auto' || this.initCfg.height === 'auto');
    if (want && !this.stopResize) {
      this.stopResize = this.host.observeResize(() => {
        if (!this.disposed && this.syncAutoSize()) this.invalidateResize();
      });
    } else if (!want && this.stopResize) {
      this.stopResize();
      this.stopResize = null;
    }
  }

  private syncAutoSize(): boolean {
    const nextDpr = this.resolveDpr();
    const autoSize = this.initCfg.width === 'auto' || this.initCfg.height === 'auto';
    const next = autoSize ? this.resolveSize() : { width: this.width, height: this.height };
    const sizeChanged = next.width !== this.width || next.height !== this.height;
    if (!sizeChanged && nextDpr === this.dpr) return false;
    this.width = next.width;
    this.height = next.height;
    this.dpr = nextDpr;
    this.resizeAdapter();
    return sizeChanged;
  }

  private syncZoom() {
    this.stopZoom?.();
    this.viewAxes = undefined;
    const zoom = this.canonical.zoom;
    this.stopZoom = zoom.enabled
      ? this.host.bindZoom?.(
          zoom,
          (x, y) => !!this.layout && containsPoint(this.layout.plot, x, y),
          (gesture) => this.navigate(gesture),
        )
      : undefined;
  }

  private navigate(gesture?: ViewGesture) {
    if (!this.layout || this.disposed) return false;
    const current = this.viewAxes ?? this.canonical.axes;
    const next = gesture
      ? this.registry
          .require<{ changeView: typeof changeView }>('component', 'zoom')
          .changeView(this.canonical, this.dataResult, this.layout, current, gesture)
      : this.canonical.axes;
    if (current === next) return false;
    this.viewAxes = next;
    this.focusedIndex = null;
    this.handlePointerLeave();
    this.invalidateGeometry();
    this.skipNextAnimation = true;
    this.scheduler.invalidate(Dirty.LAYOUT | Dirty.RENDER);
    return true;
  }

  private get displayedOptions() {
    return this.viewAxes ? { ...this.canonical, axes: this.viewAxes } : this.canonical;
  }

  private syncKeyboard(): void {
    const want = this.canonical.aria.enabled && this.canonical.aria.keyboard;
    if (want && !this.stopKeyboard && this.host.bindKeyboard) {
      this.stopKeyboard = this.host.bindKeyboard({
        onKey: (key, event) => this.handleKeyDown(key, event),
        onBlur: (event) => this.handleBlur(event),
      });
    } else if (!want && this.stopKeyboard) {
      this.stopKeyboard();
      this.stopKeyboard = null;
    }
  }

  private handleFontsLoaded(): void {
    if (this.disposed) return;
    const m = this.adapter.measurer as { clear?: () => void };
    m.clear?.();
    this.skipNextAnimation = true;
    this.scheduler.invalidate(Dirty.LAYOUT | Dirty.RENDER);
  }

  private hasHoverVisualState(): boolean {
    return this.canonical.series.some(
      (s) => s.states?.hover !== undefined || s.states?.dimmed !== undefined,
    );
  }

  private visibleSelection(
    options: CanonicalOptions,
    data: DataEngineResult,
    hidden: HiddenLegend,
  ): Map<string, string> {
    const marks = new Map<string, string>();
    if (!this.selectedKeys.size) return marks;
    for (const s of options.series) {
      if (s.spec.type !== 'pie' && hidden.series.has(s.id)) continue;
      const table = data.tables.get(s.id);
      if (!table) continue;
      // Positional keys already identify the row. Avoid allocating and scanning
      // a million keys for a single click or a data replacement.
      if (!table.keyed && this.selectedKeys.size < table.rawData.length) {
        const indices: number[] = [];
        for (const { seriesId, key } of this.selectedKeys.values()) {
          if (
            seriesId !== s.id ||
            typeof key !== 'number' ||
            !Number.isInteger(key) ||
            key < 0 ||
            key >= table.rawData.length ||
            !(key in table.rawData)
          )
            continue;
          if (s.spec.type === 'pie' && hidden.slices.has(pieLegendId(s.id, key))) continue;
          indices.push(key);
        }
        // Markerless lines synthesize selected markers in this paint order.
        if (indices.length > 1) indices.sort((a, b) => a - b);
        for (const i of indices) {
          marks.set(selectionToken(s.id, i), markStateKey(s.id, i));
        }
        continue;
      }
      const keys = table.keys;
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i]!;
        const token = selectionToken(s.id, key);
        if (!this.selectedKeys.has(token)) continue;
        if (s.spec.type === 'pie' && hidden.slices.has(pieLegendId(s.id, key))) continue;
        marks.set(token, markStateKey(s.id, i));
      }
    }
    return marks;
  }

  private getSelectedMarks(): Set<string> | undefined {
    if (this.selectionDirty) {
      const marks = this.visibleSelection(this.canonical, this.dataResult, this.hiddenLegend);
      this.cachedSelectedMarks = marks.size ? new Set(marks.values()) : undefined;
      this.selectionDirty = false;
    }
    return this.cachedSelectedMarks;
  }

  private applyCurrentInteraction(frame: Scene, meta = this.interactionMeta): Scene {
    if (!meta) return frame;
    const selected = this.getSelectedMarks();
    if (this.hovered === null && selected === undefined) return frame;
    return applyInteractionStates(frame, meta, {
      hovered: this.hovered,
      ...(selected !== undefined && { selected }),
      ...(this.animator?.active && frame === this.animator.currentScene && { animated: true }),
    });
  }

  private pruneSelection(
    options: CanonicalOptions,
    data: DataEngineResult,
    hidden: HiddenLegend,
  ): Selection {
    if (options.interaction.selection === 'none' || this.selectedKeys.size === 0) {
      return new Map();
    }
    const valid = this.visibleSelection(options, data, hidden);
    const kept = [...this.selectedKeys].filter(([tok]) => valid.has(tok));
    if (options.interaction.selection === 'single' && kept.length > 1) {
      return new Map([kept[kept.length - 1]!]);
    }
    return new Map(kept);
  }

  private toggleSelection(seriesId: string, dataIndex: number): boolean {
    const mode = this.canonical.interaction.selection;
    if (mode === 'none') return false;
    const table = this.dataResult.tables.get(seriesId);
    if (!table || !(dataIndex in table.rawData)) return false;
    const key = table.keyed ? table.keys[dataIndex] : dataIndex;
    if (key === undefined) return false;
    const tok = selectionToken(seriesId, key);
    const selected = this.selectedKeys.delete(tok);
    if (mode === 'single') this.selectedKeys.clear();
    if (!selected) this.selectedKeys.set(tok, { seriesId, key });
    return true;
  }

  protected defaultUsables(): readonly Usable[] {
    return [];
  }

  private syncGlobalUsables(): void {
    if (this.customRegistry) return;
    const registrations = Chart.sharedCheck.registrations;
    if (this.registeredSynced < registrations.length) {
      this.registry.use(registrations.slice(this.registeredSynced));
      this.registeredSynced = registrations.length;
    }
  }

  private resolveNormalizer(type: string): SeriesNormalizer {
    const compiler = this.registry.require<SeriesCompiler>('series', type);
    if (!compiler.normalizer) invalidOption(`Series compiler '${type}' is missing a normalizer`);
    return compiler.normalizer;
  }

  private validateOptions(raw: AnyRow, canonical: CanonicalOptions): void {
    const theme = resolveTheme(canonical.theme, canonical.palette, this.registry);
    validateCanonicalTokens(canonical, theme);
    if (
      raw['animation'] !== undefined &&
      canonical.animation.enabled &&
      !this.registry.has('component', 'animate')
    ) {
      throw new OrdinateError(
        'unknown-type',
        "Unknown component 'animate'. Register it with Chart.use(animate)",
        { path: 'animation' },
      );
    }
    if (canonical.zoom.enabled) this.registry.require('component', 'zoom');
    if (raw['tooltip'] !== undefined && canonical.tooltip.enabled) {
      this.registry.require('component', 'tooltip');
    }
    if (raw['aria'] !== undefined && canonical.aria.enabled) {
      this.registry.require('component', 'a11y');
    }
  }

  private syncAriaHost(): void {
    const a11yComp = this.registry.get<A11yComponentDefinition>('component', 'a11y');
    if (!a11yComp || !this.ariaModel) return;
    this.host.setAria?.(
      a11yComp.toAriaHostState(this.ariaModel, this.focusedIndex, (sid, key) =>
        this.selectedKeys.has(selectionToken(sid, key)),
      ),
    );
  }

  private lineCache: ReadonlyMap<string, SeriesCompilerResult> | undefined;

  private invalidateGeometry(): void {
    this.lineCache = undefined;
    this.baseScene = null;
    this.pointHitIndex = null;
    this.tooltipIndex = null;
  }

  private invalidateResize(): void {
    this.invalidateGeometry();
    this.skipNextAnimation = true;
    this.hideTooltip();
    this.emit('resize', { width: this.width, height: this.height });
    this.scheduler.invalidate(Dirty.LAYOUT | Dirty.RENDER);
  }

  private compileScene(fullResolution = false) {
    this.syncGlobalUsables();
    const { series, slices } = this.hiddenLegend;
    return compileSceneCore(this.displayedOptions, this.dataResult, {
      width: this.width,
      height: this.height,
      measurer: this.adapter.measurer,
      layout: this.layout!,
      previousLines: fullResolution || this.customRegistry ? undefined : this.lineCache,
      registry: this.registry,
      ...((series.size || slices.size) && { hidden: series, hiddenSlices: slices }),
      ...(fullResolution && { fullResolution }),
    });
  }

  private commit(flags: number, revision: number): void {
    this.handleDprChange();
    if (flags & Dirty.DATA) {
      this.dataResult = prepareData(
        this.canonical,
        this.hiddenLegend.series,
        this.dataResult.tables,
      );
      this.selectionDirty = true;
    }
    const layoutChanged = (flags & (Dirty.DATA | Dirty.LAYOUT)) !== 0 || !this.layout;
    if (layoutChanged) {
      this.lineCache = undefined;
      this.layout = layoutChart(this.displayedOptions, this.dataResult, {
        width: this.width,
        height: this.height,
        measurer: this.adapter.measurer,
      });
    }
    const structural = layoutChanged || (flags & Dirty.STYLE) !== 0 || !this.baseScene;
    if (structural) {
      const compiled = this.compileScene();
      if (!this.customRegistry) this.lineCache = compiled.lines;
      this.baseScene = compiled.scene;
      this.interactionMeta = compiled.interactionMeta;
      // Built-in themes change colors only. Injected compilers may also change geometry.
      const reuseGeometry = !layoutChanged && !this.customRegistry;
      if (!reuseGeometry || !this.pointHitIndex) {
        this.pointHitIndex = indexPoints(compiled.anchors, this.baseScene);
      }
      this.origins = compiled.origins;
      const tipComp = this.registry.get<TooltipComponentDefinition>('component', 'tooltip');
      this.tooltipIndex =
        tipComp && this.canonical.tooltip.enabled
          ? tipComp.indexTooltip(
              this.baseScene,
              this.displayedOptions,
              this.dataResult,
              this.layout!,
              compiled.theme,
              compiled.anchors,
              this.pointHitIndex,
              reuseGeometry ? this.tooltipIndex : null,
              compiled.axisFormats,
            )
          : null;
      const a11yComp = this.registry.get<A11yComponentDefinition>('component', 'a11y');
      if (a11yComp && (!reuseGeometry || !this.ariaModel)) {
        this.ariaModel = a11yComp.indexAria(
          this.displayedOptions,
          this.dataResult,
          this.hiddenLegend.series,
          compiled.anchors,
          this.hiddenLegend.slices,
          compiled.axisFormats,
          this.tooltipIndex?.byRef,
        );
      }
      if (
        this.focusedIndex !== null &&
        (!this.ariaModel ||
          !this.ariaModel.enabled ||
          !this.ariaModel.keyboard ||
          this.focusedIndex >= this.ariaModel.count)
      ) {
        this.focusedIndex = null;
      }
      this.syncAriaHost();
    }

    this.scene = this.applyCurrentInteraction(this.baseScene!);
    if (!this.animator?.active && this.scene !== this.baseScene) {
      linkHitTestScene(this.scene, this.baseScene!);
    }

    if (!structural && (flags & Dirty.INTERACTION) !== 0 && this.animator?.active) {
      const activeFrame = this.animator.currentScene;
      if (activeFrame) this.adapter.render(this.applyCurrentInteraction(activeFrame));
      this.skipNextAnimation = false;
      this.emit('rendered', { revision });
      return;
    }

    const animation =
      structural &&
      this.host.requestFrame &&
      this.registry.get<{
        createAnimator: typeof createAnimator;
        shouldAnimate: typeof shouldAnimate;
      }>('component', 'animate');
    const skip = this.skipNextAnimation;
    this.skipNextAnimation = false;
    if (animation) {
      this.animator ??= animation.createAnimator({
        requestFrame: (cb) => this.host.requestFrame!(cb),
        now: () => this.host.now?.() ?? Date.now(),
        onFrame: (frame) => {
          if (this.disposed) return;
          const rendered = this.applyCurrentInteraction(frame);
          if (!this.animator?.active && this.baseScene && frame === this.baseScene) {
            this.scene = rendered;
            if (rendered !== this.baseScene) linkHitTestScene(rendered, this.baseScene);
          }
          this.adapter.render(rendered);
        },
      });
      const immediate =
        skip ||
        !animation.shouldAnimate(
          this.canonical.animation,
          this.host.prefersReducedMotion?.() ?? false,
        );
      this.animator.start(this.baseScene!, this.canonical.animation, this.origins, immediate);
    } else {
      this.adapter.render(this.scene);
    }
    this.emit('rendered', { revision });
  }

  private hideTooltip(): void {
    this.host.setTooltip?.(null);
  }

  private clearLegendHover(): void {
    if (!this.legendHovered) return;
    this.legendHovered = false;
    this.host.setCursor?.('');
  }

  private retainedLegendIds(options: CanonicalOptions, data: DataEngineResult): HiddenLegend {
    const retained = createHiddenLegend();
    const { series, slices } = this.hiddenLegend;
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

  private buildDataEvent(hit: HitResult, event?: Event): DataEvent<Row> | null {
    const { seriesId, dataIndex } = hit.ref;
    const table = this.dataResult.tables.get(seriesId);
    const series = this.canonical.series.find((s) => s.id === seriesId);
    if (!table || !series || dataIndex < 0 || dataIndex >= table.rawData.length) return null;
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

  private hitTestWithAnchors(x: number, y: number, retainHover = false): HitResult | null {
    const hit = this.adapter.hitTest(x, y);
    if (hit || this.animator?.active) return hit;
    if (retainHover && this.hovered && this.baseScene) {
      const neutral = hitTest(this.baseScene, x, y);
      if (
        neutral?.ref.seriesId === this.hovered.seriesId &&
        neutral.ref.dataIndex === this.hovered.dataIndex
      ) {
        return neutral;
      }
    }
    return this.pointHitIndex ? findNearestPointHit(this.pointHitIndex, x, y) : null;
  }

  private handleClick(x: number, y: number, event?: Event): void {
    if (this.disposed) return;
    if (this.canonical.legend.interactive) {
      const item = hitTestLegend(this.layout, x, y);
      if (item) {
        const id = item.id ?? item.label;
        const hidden = this.hiddenLegend[this.layout?.legend?.scope ?? 'series'];
        if (!hidden.delete(id)) hidden.add(id);
        this.selectedKeys = this.pruneSelection(this.canonical, this.dataResult, this.hiddenLegend);
        this.selectionDirty = true;
        this.invalidateGeometry();
        this.hovered = null;
        this.focusedIndex = null;
        this.hideTooltip();
        this.viewAxes = undefined;
        this.scheduler.invalidate(Dirty.DATA | Dirty.LAYOUT | Dirty.RENDER);
        return;
      }
    }
    const hit = this.hitTestWithAnchors(x, y);
    if (!hit) {
      if (this.selectedKeys.size > 0) {
        this.selectedKeys.clear();
        this.selectionDirty = true;
        this.syncAriaHost();
        this.scheduler.invalidate(Dirty.INTERACTION | Dirty.RENDER);
      }
      return;
    }
    if (this.toggleSelection(hit.ref.seriesId, hit.ref.dataIndex)) {
      this.selectionDirty = true;
      this.syncAriaHost();
      this.scheduler.invalidate(Dirty.INTERACTION | Dirty.RENDER);
    }
    const payload = this.buildDataEvent(hit, event);
    if (payload) this.emit('click', payload);
  }

  private setHovered(
    next: { seriesId: string; dataIndex: number } | null,
    x: number,
    y: number,
    event?: Event,
  ): void {
    const prev = this.hovered;
    const same =
      next !== null &&
      prev !== null &&
      next.seriesId === prev.seriesId &&
      next.dataIndex === prev.dataIndex;
    if (same || (next === null && prev === null)) return;
    if (prev) {
      const leave = this.buildDataEvent({ ref: prev, x, y }, event);
      if (leave) this.emit('pointerleave', leave);
    }
    this.hovered = next;
    if (next) {
      const enter = this.buildDataEvent({ ref: next, x, y }, event);
      if (enter) this.emit('pointerenter', enter);
    }
    if (this.hasHoverVisualState()) {
      this.scheduler.invalidate(Dirty.INTERACTION | Dirty.RENDER);
    }
  }

  private handlePointerMove(x: number, y: number, event?: Event): void {
    if (this.disposed) return;
    if (this.focusedIndex !== null) {
      this.focusedIndex = null;
      this.syncAriaHost();
    }
    const onLegend = this.canonical.legend.interactive && hitTestLegend(this.layout, x, y) !== null;
    if (onLegend !== this.legendHovered) {
      this.legendHovered = onLegend;
      this.host.setCursor?.(onLegend ? 'pointer' : this.hovered ? 'pointer' : '');
    }
    if (onLegend) {
      this.setHovered(null, x, y, event);
      this.hideTooltip();
      return;
    }
    if (!this.canonical.interaction.hover) return;
    const hit = this.hitTestWithAnchors(x, y, true);
    this.setHovered(
      hit ? { seriesId: hit.ref.seriesId, dataIndex: hit.ref.dataIndex } : null,
      x,
      y,
      event,
    );
    this.showTooltip(x, y, hit);
  }

  private showTooltip(x: number, y: number, hit: HitResult | null): void {
    if (!this.tooltipIndex) return;
    const tipComp = this.registry.get<TooltipComponentDefinition>('component', 'tooltip');
    if (tipComp) {
      this.host.setTooltip?.(
        tipComp.resolveTooltip(this.tooltipIndex, x, y, hit, (error) =>
          this.emit('error', { error }),
        ),
      );
    }
  }

  private handlePointerLeave(event?: Event): void {
    if (this.disposed) return;
    this.clearLegendHover();
    this.hideTooltip();
    this.setHovered(null, 0, 0, event);
  }

  private focusAriaItem(index: number, event?: Event): void {
    const item = this.ariaModel?.itemAt(index);
    if (!item) return;
    this.focusedIndex = index;
    const ref = { seriesId: item.seriesId, dataIndex: item.dataIndex };
    if (this.canonical.interaction.hover) {
      this.setHovered(ref, item.x, item.y, event);
    }
    this.showTooltip(item.x, item.y, { ref, x: item.x, y: item.y });
    this.syncAriaHost();
  }

  private handleKeyDown(key: string, event?: Event): void {
    if (this.disposed || !this.ariaModel?.enabled || !this.ariaModel.keyboard) return;
    const { count, itemAt } = this.ariaModel;
    if (
      key === 'ArrowRight' ||
      key === 'ArrowDown' ||
      key === 'ArrowLeft' ||
      key === 'ArrowUp' ||
      key === 'Home' ||
      key === 'End'
    ) {
      if (count === 0) return;
      event?.preventDefault?.();
      const cur = this.focusedIndex;
      const next =
        key === 'Home'
          ? 0
          : key === 'End'
            ? count - 1
            : key === 'ArrowRight' || key === 'ArrowDown'
              ? cur === null
                ? 0
                : (cur + 1) % count
              : cur === null
                ? count - 1
                : (cur - 1 + count) % count;
      this.focusAriaItem(next, event);
      return;
    }
    if (key === 'Enter' || key === ' ') {
      if (this.focusedIndex === null) return;
      const item = itemAt(this.focusedIndex);
      if (!item) return;
      event?.preventDefault?.();
      if (this.toggleSelection(item.seriesId, item.dataIndex)) {
        this.selectionDirty = true;
        this.scheduler.invalidate(Dirty.INTERACTION | Dirty.RENDER);
      }
      const payload = this.buildDataEvent(
        { ref: { seriesId: item.seriesId, dataIndex: item.dataIndex }, x: item.x, y: item.y },
        event,
      );
      if (payload) this.emit('click', payload);
      this.syncAriaHost();
      return;
    }
    if (key === 'Escape') {
      const hadSelection = this.selectedKeys.size > 0;
      const hadFocus = this.focusedIndex !== null;
      this.focusedIndex = null;
      this.hideTooltip();
      this.setHovered(null, 0, 0, event);
      if (hadSelection) {
        this.selectedKeys.clear();
        this.selectionDirty = true;
        this.scheduler.invalidate(Dirty.INTERACTION | Dirty.RENDER);
      }
      if (hadFocus || hadSelection) this.syncAriaHost();
    }
  }

  private handleBlur(event?: Event): void {
    if (this.disposed) return;
    const hadFocus = this.focusedIndex !== null;
    this.focusedIndex = null;
    this.hideTooltip();
    this.setHovered(null, 0, 0, event);
    if (hadFocus) this.syncAriaHost();
  }

  private emit<E extends keyof EventMap<Row>>(event: E, payload: EventMap<Row>[E]): void {
    for (const entry of [...this.listeners]) {
      if (entry.event !== event) continue;
      if (entry.selector && DATA_EVENTS.has(event)) {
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

  private commitOptions(candidateRaw: AnyRow, replacing: boolean, onlyTheme = false): this {
    this.syncGlobalUsables();
    const candidateCanonical = onlyTheme
      ? {
          ...this.canonical,
          ...normalizeAppearance(
            candidateRaw,
            this.registry.get<SeriesCompiler>('series', this.canonical.series[0].type)?.normalizer,
          ),
        }
      : normalizeOptionsCore(candidateRaw, (type) => this.resolveNormalizer(type));
    this.validateOptions(candidateRaw, candidateCanonical);
    if (!onlyTheme) {
      const full = prepareData(candidateCanonical);
      const hidden = replacing
        ? createHiddenLegend()
        : this.retainedLegendIds(candidateCanonical, full);
      const data = hidden.series.size
        ? prepareData(candidateCanonical, hidden.series, full.tables)
        : full;
      this.selectedKeys = replacing
        ? new Map()
        : this.pruneSelection(candidateCanonical, data, hidden);
      this.hiddenLegend = hidden;
      this.dataResult = data;
      this.selectionDirty = true;
      this.invalidateGeometry();
      this.interactionMeta = null;
    }

    // Commit only after validation + data preparation succeed.
    this.rawOptions = candidateRaw;
    this.canonical = candidateCanonical;
    this.syncResizeObserver();
    this.syncKeyboard();
    if (!onlyTheme) this.syncZoom();
    if (this.syncAutoSize() || replacing) {
      this.invalidateGeometry();
      this.layout = null;
    }
    this.hovered = null;
    this.focusedIndex = null;
    this.skipNextAnimation = false;
    if (replacing) this.animator?.reset();
    this.clearLegendHover();
    this.hideTooltip();
    this.scheduler.invalidate(
      onlyTheme ? Dirty.STYLE | Dirty.RENDER : Dirty.LAYOUT | Dirty.STYLE | Dirty.RENDER,
    );
    return this;
  }

  /** Atomically validate and merge a partial patch; invalid patches leave the previous model intact. */
  update(patch: ChartPatch<NoInfer<Row>, A>): this {
    this.assertAlive();
    const candidateRaw = applyChartPatch(this.rawOptions, patch, true);
    const patchObj = patch as Record<string, unknown>;
    const onlyTheme =
      (patchObj['theme'] !== undefined || patchObj['palette'] !== undefined) &&
      Object.keys(patchObj).every(
        (k) => patchObj[k] === undefined || k === 'theme' || k === 'palette',
      );
    return this.commitOptions(candidateRaw, false, onlyTheme);
  }

  /** Atomically replace full options, resetting transient view state while reusing host & adapter. */
  replace(options: ChartOptions<Row, A, I>): this {
    this.assertAlive();
    return this.commitOptions(cloneOptionSnapshot(options as unknown as AnyRow), true);
  }

  /** Returns a detached public-shape snapshot without materialized defaults or transient state. */
  getOption(): ChartOptions<Row, A, string> {
    this.assertAlive();
    return cloneOptionSnapshot(this.rawOptions) as unknown as ChartOptions<Row, A, string>;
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
    this.assertAlive();
    let selector: Selector<I> | undefined;
    let handler: (event: never) => void;
    if (typeof selectorOrHandler === 'function') {
      handler = selectorOrHandler;
    } else {
      if (!DATA_EVENTS.has(event)) {
        invalidOption(`Event '${event}' does not support scoped selectors`);
      }
      if (!selectorOrHandler || typeof selectorOrHandler.series !== 'string') {
        invalidOption('Event selector requires a series id');
      }
      const seriesIds = this.canonical.series.map((s) => s.id);
      if (!seriesIds.includes(selectorOrHandler.series)) {
        throw new OrdinateError(
          'invalid-binding',
          unknownMessage('series', selectorOrHandler.series, seriesIds),
        );
      }
      if (typeof maybeHandler !== 'function') {
        invalidOption('Event handler must be a function');
      }
      selector = selectorOrHandler;
      handler = maybeHandler;
    }

    const entry: ListenerEntry = {
      event,
      ...(selector !== undefined && { selector }),
      handler,
    };
    this.listeners.add(entry);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.listeners.delete(entry);
    };
  }

  /** Remeasures host container and schedules layout & render. */
  resize(): this {
    this.assertAlive();
    const next = this.resolveSize();
    this.width = next.width;
    this.height = next.height;
    this.dpr = this.resolveDpr();
    this.resizeAdapter();
    this.invalidateResize();
    return this;
  }

  /** Waits for the currently scheduled revision to commit (does not wait for future updates). */
  flush(): Promise<void> {
    return this.scheduler.flush();
  }

  /** Flushes pending updates and exports the committed final scene as vector SVG or raster Blob. */
  export(format: 'png' | 'jpeg' | 'webp', options?: RasterExportOptions): Promise<Blob>;
  export(format: 'svg', options?: SvgExportOptions): Promise<string>;
  async export(
    format: string,
    options: RasterExportOptions & SvgExportOptions = {},
  ): Promise<Blob | string> {
    this.assertAlive();
    if (format !== 'svg' && !RASTER_FORMATS.has(format)) {
      throw new OrdinateError(
        'unsupported',
        unknownMessage('export format', format, ['svg', 'png', 'jpeg', 'webp']),
      );
    }
    await this.flush();
    this.assertAlive();
    if (!this.scene) throw new OrdinateError('not-rendered', 'Nothing has been rendered yet');

    const bg =
      options.background !== undefined
        ? resolveColor(
            options.background,
            resolveTheme(this.canonical.theme, this.canonical.palette, this.registry).tokens,
            'export.background',
          )
        : undefined;

    const fullResolution = checkBool(options.fullResolution, false, 'export.fullResolution');
    let exportScene = this.scene;
    if (fullResolution && this.layout) {
      const compiled = this.compileScene(true);
      exportScene = this.applyCurrentInteraction(compiled.scene, compiled.interactionMeta);
    }

    if (format === 'svg') {
      const renderSvg = this.registry.require<(scene: Scene) => string>('renderer', 'svg');
      const target = bg !== undefined ? { ...exportScene, background: bg } : exportScene;
      return renderSvg(target);
    }

    const scale = checkPositive(options.scale ?? 1, 'export.scale');
    if (options.quality !== undefined) checkNumber(options.quality, 'export.quality', 0, 1);
    return this.adapter.toBlob({
      format: format as 'png' | 'jpeg' | 'webp',
      scale,
      ...(bg !== undefined && { background: bg }),
      ...(options.quality !== undefined && { quality: options.quality }),
      ...((this.animator?.active || options.fullResolution) && { scene: exportScene }),
    });
  }

  /** Idempotently releases observers, listeners, scheduled work, and the graphics adapter. */
  dispose(): void {
    if (this.disposed) return;
    this.emit('dispose', { type: 'dispose' });
    this.disposed = true;
    this.animator?.cancel();
    this.scheduler.dispose();
    this.stopZoom?.();
    this.stopResize?.();
    this.stopResize = null;
    this.stopKeyboard?.();
    this.stopKeyboard = null;
    while (this.teardowns.length > 0) this.teardowns.pop()!();
    this.listeners.clear();
    this.hiddenLegend = createHiddenLegend();
    this.selectedKeys.clear();
    this.clearLegendHover();
    this.hideTooltip();
    this.host.setAria?.(null);
    this.host.dispose?.();
    this.adapter.dispose();
    this.invalidateGeometry();
    this.interactionMeta = null;
    this.cachedSelectedMarks = undefined;
    this.scene = null;
    this.layout = null;
    this.ariaModel = null;
    this.hovered = null;
    this.focusedIndex = null;
  }
}
