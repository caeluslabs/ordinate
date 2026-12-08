import { createBrowserHost, type HostEnvironment } from '../adapter/dom-host.js';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import {
  createAnimator,
  shouldAnimate,
  type Animator,
  type SeriesOrigin,
} from '../animate/reconciler.js';
import type {
  ChartOptions,
  ChartPatch,
  DataEvent,
  DataEventName,
  Datum,
  EventMap,
  FullOptions,
  InitOptions,
  Key,
  NumericData,
  PieData,
  PointData,
  RasterExportOptions,
  Selector,
  ShorthandOptions,
  SvgExportOptions,
  Unsubscribe,
  Usable as PublicUsable,
} from '../api/ordinate-api.js';
import {
  applyInteractionStates,
  compileSceneCore,
  markStateKey,
  type CompiledInteractionMeta,
  type DatumAnchor,
} from '../compile/compile-scene-core.js';
import { prepareData } from '../data/engine.js';
import type { DataEngineResult } from '../data/types.js';
import { OrdinateError } from '../diagnostics/errors.js';
import { unknownMessage } from '../diagnostics/suggest.js';
import { hitTestLegend, layoutChart, pieLegendId } from '../layout/layout.js';
import type { ChartLayout } from '../layout/types.js';
import { normalizeInit, normalizeOptions } from '../normalize/normalize.js';
import type { AnyRow, CanonicalOptions, NormalizedInit } from '../normalize/types.js';
import { createRegistry, type Registry, type Usable } from '../registry/registry.js';
import { createScheduler, Dirty, type ScheduleFn, type Scheduler } from '../scheduler/scheduler.js';
import { hitTest, linkHitTestScene, type HitResult } from '../scene/hit-test.js';
import {
  createPointHitIndex,
  findNearestPointHit,
  type PointHitIndex,
} from '../scene/point-hit.js';
import type { Scene } from '../scene/types.js';
import { resolveColor, resolveTheme } from '../theme/theme.js';
import type { AriaModel, buildAriaModel, toAriaHostState } from './a11y.js';
import { applyChartPatch, cloneOptionSnapshot } from './patch.js';
import type { buildTooltipIndex, resolveTooltip, TooltipIndex } from './tooltip.js';

interface TooltipComponentDefinition {
  readonly buildTooltipIndex: typeof buildTooltipIndex;
  readonly resolveTooltip: typeof resolveTooltip;
}

interface A11yComponentDefinition {
  readonly buildAriaModel: typeof buildAriaModel;
  readonly toAriaHostState: typeof toAriaHostState;
}

export type { ChartOptions } from '../api/ordinate-api.js';

type InferData<Row> = { data?: readonly Row[] | NumericData | PointData | PieData };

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

function validateStyleTokens(
  style: { readonly fill?: string | undefined; readonly stroke?: string | undefined } | undefined,
  tokens: Readonly<Record<string, string>>,
  path: string,
): void {
  if (!style) return;
  if (style.fill !== undefined) resolveColor(style.fill, tokens, `${path}.fill`);
  if (style.stroke !== undefined) resolveColor(style.stroke, tokens, `${path}.stroke`);
}

/** Eagerly resolves all option color tokens so constructor/update/replace fail synchronously & atomically. */
function validateCanonicalTokens(
  options: CanonicalOptions,
  tokens: Readonly<Record<string, string>>,
): void {
  for (const [id, cfg] of Object.entries(options.axes)) {
    if (typeof cfg.grid === 'object' && cfg.grid.style) {
      validateStyleTokens(cfg.grid.style, tokens, `axes.${id}.grid.style`);
    }
  }
  options.series.forEach((s, i) => {
    const p = `series[${i}]`;
    if (s.color !== undefined) resolveColor(s.color, tokens, `${p}.color`);
    validateStyleTokens(s.style, tokens, `${p}.style`);
    if (s.area?.style) validateStyleTokens(s.area.style, tokens, `${p}.area.style`);
    if (s.states) {
      validateStyleTokens(s.states.hover, tokens, `${p}.states.hover`);
      validateStyleTokens(s.states.selected, tokens, `${p}.states.selected`);
      validateStyleTokens(s.states.dimmed, tokens, `${p}.states.dimmed`);
    }
  });
}

const selectionToken = (seriesId: string, key: Key): string =>
  `${seriesId}\0${typeof key}:${String(key)}`;

interface ListenerEntry {
  readonly event: string;
  readonly selector?: { readonly series: string; readonly key?: Key };
  readonly handler: (payload: never) => void;
}

/**
 * The main Ordinate chart controller implementing the v0.4 public contract.
 * Coordinates normalization, data engine, layout, scene compilation, scheduling,
 * scoped events, resize observation, and SVG / raster export.
 */
export class Chart<Row = never, const A extends string = never, const I extends string = string> {
  private static readonly sharedCheck = createRegistry();
  private static readonly registeredUsables: Usable[] = [];

  /** Registers chart types, components, renderers, or plugins for subsequently created charts. */
  static use(items: PublicUsable | readonly PublicUsable[]): void {
    const internal = items as Usable | readonly Usable[];
    Chart.sharedCheck.use(internal);
    const list = Array.isArray(internal) ? internal : [internal];
    for (const item of list) Chart.registeredUsables.push(item as Usable);
  }

  private rawOptions: AnyRow;
  private canonical: CanonicalOptions;
  private dataResult: DataEngineResult;
  private layout: ChartLayout | null = null;
  private baseScene: Scene | null = null;
  private interactionMeta: CompiledInteractionMeta | null = null;
  private anchors: readonly DatumAnchor[] = [];
  private pointHitIndex: PointHitIndex | null = null;
  private origins: ReadonlyMap<string, SeriesOrigin> = new Map();
  private cachedSelectedMarks: Set<string> | undefined = undefined;
  private selectionDirty = true;
  private scene: Scene | null = null;
  private tooltipIndex: TooltipIndex | null = null;
  private ariaModel: AriaModel | null = null;
  private readonly registry: Registry;
  private readonly customRegistry: boolean;
  private registeredSynced = 0;
  private readonly initCfg: NormalizedInit;
  private readonly adapter: GraphicsAdapter;
  private readonly host: HostEnvironment;
  private readonly scheduler: Scheduler;
  private readonly animator: Animator | null;
  private readonly listeners = new Set<ListenerEntry>();
  private readonly teardowns: Array<() => void> = [];
  private stopResize: (() => void) | null = null;
  private stopKeyboard: (() => void) | null = null;
  private width: number;
  private height: number;
  private dpr: number;
  private hovered: { seriesId: string; dataIndex: number } | null = null;
  private focusedIndex: number | null = null;
  private readonly selectedKeys = new Set<string>();
  private readonly hiddenLegend = new Set<string>();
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
      this.syncGlobalUsables();
    }

    this.initCfg = normalizeInit(init);
    this.rawOptions = cloneOptionSnapshot(options as unknown as AnyRow);
    this.canonical = normalizeOptions(this.rawOptions);
    const resolvedTheme = resolveTheme(this.canonical.theme, this.canonical.palette);
    validateCanonicalTokens(this.canonical, resolvedTheme.tokens);
    this.validateCapabilities(this.rawOptions, this.canonical);
    this.dataResult = prepareData(this.canonical);

    const adapterFactory = services.adapter
      ? undefined
      : this.registry.require<() => GraphicsAdapter>('renderer', this.initCfg.renderer);
    this.host = services.host ?? createBrowserHost(container);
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

    this.animator = this.host.requestFrame
      ? createAnimator({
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
        })
      : null;

    this.scheduler = createScheduler((flags, rev) => this.commit(flags, rev), {
      ...(services.schedule !== undefined && { schedule: services.schedule }),
      onError: (error) => this.emit('error', { error }),
    });

    this.syncResizeObserver();
    this.syncKeyboard();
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

  private handleDprChange(): void {
    if (this.disposed) return;
    const nextDpr = this.resolveDpr();
    if (nextDpr === this.dpr) return;
    this.dpr = nextDpr;
    this.adapter.resize(Math.max(1, this.width), Math.max(1, this.height), this.dpr);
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
      this.stopResize = this.host.observeResize(() => this.handleHostResize());
    } else if (!want && this.stopResize) {
      this.stopResize();
      this.stopResize = null;
    }
  }

  private syncAutoSize(): void {
    const nextDpr = this.resolveDpr();
    const autoSize = this.initCfg.width === 'auto' || this.initCfg.height === 'auto';
    const next = autoSize ? this.resolveSize() : { width: this.width, height: this.height };
    if (next.width === this.width && next.height === this.height && nextDpr === this.dpr) return;
    this.width = next.width;
    this.height = next.height;
    this.dpr = nextDpr;
    this.adapter.resize(Math.max(1, this.width), Math.max(1, this.height), this.dpr);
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

  private isDatumSelected(seriesId: string, key: Key): boolean {
    return this.selectedKeys.has(selectionToken(seriesId, key));
  }

  private resolveSelectedMarks(): Set<string> | undefined {
    if (this.selectedKeys.size === 0) return undefined;
    const out = new Set<string>();
    for (const s of this.canonical.series) {
      if (s.spec.type !== 'pie' && this.hiddenLegend.has(s.id)) continue;
      const table = this.dataResult.tables.get(s.id);
      if (!table) continue;
      for (let i = 0; i < table.keys.length; i++) {
        const key = table.keys[i]!;
        if (s.spec.type === 'pie' && this.hiddenLegend.has(pieLegendId(s.id, key))) continue;
        if (this.selectedKeys.has(selectionToken(s.id, key))) {
          out.add(markStateKey(s.id, i));
        }
      }
    }
    return out.size > 0 ? out : undefined;
  }

  private getSelectedMarks(): Set<string> | undefined {
    if (this.selectionDirty) {
      this.cachedSelectedMarks = this.resolveSelectedMarks();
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
    hidden: ReadonlySet<string>,
  ): Set<string> {
    if (options.interaction.selection === 'none' || this.selectedKeys.size === 0) {
      return new Set();
    }
    const valid = new Set<string>();
    for (const s of options.series) {
      if (s.spec.type !== 'pie' && hidden.has(s.id)) continue;
      const table = data.tables.get(s.id);
      if (!table) continue;
      for (let i = 0; i < table.keys.length; i++) {
        const key = table.keys[i]!;
        if (s.spec.type === 'pie' && hidden.has(pieLegendId(s.id, key))) continue;
        valid.add(selectionToken(s.id, key));
      }
    }
    const kept = [...this.selectedKeys].filter((tok) => valid.has(tok));
    if (options.interaction.selection === 'single' && kept.length > 1) {
      return new Set([kept[kept.length - 1]!]);
    }
    return new Set(kept);
  }

  private toggleSelection(seriesId: string, dataIndex: number): boolean {
    const mode = this.canonical.interaction.selection;
    if (mode === 'none') return false;
    const key = this.dataResult.tables.get(seriesId)?.keys[dataIndex];
    if (key === undefined) return false;
    const tok = selectionToken(seriesId, key);
    if (mode === 'single') {
      if (this.selectedKeys.size === 1 && this.selectedKeys.has(tok)) {
        this.selectedKeys.clear();
      } else {
        this.selectedKeys.clear();
        this.selectedKeys.add(tok);
      }
    } else if (this.selectedKeys.has(tok)) {
      this.selectedKeys.delete(tok);
    } else {
      this.selectedKeys.add(tok);
    }
    return true;
  }

  protected defaultUsables(): readonly Usable[] {
    return [];
  }

  private syncGlobalUsables(): void {
    if (this.customRegistry) return;
    while (this.registeredSynced < Chart.registeredUsables.length) {
      this.registry.use(Chart.registeredUsables[this.registeredSynced++]!);
    }
  }

  private validateCapabilities(raw: AnyRow, canonical: CanonicalOptions): void {
    this.syncGlobalUsables();
    for (const s of canonical.series) this.registry.require('series', s.type);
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
        this.isDatumSelected(sid, key),
      ),
    );
  }

  private handleHostResize(): void {
    if (this.disposed) return;
    const next = this.resolveSize();
    const nextDpr = this.resolveDpr();
    const sizeChanged = next.width !== this.width || next.height !== this.height;
    if (!sizeChanged && nextDpr === this.dpr) return;
    this.width = next.width;
    this.height = next.height;
    this.dpr = nextDpr;
    this.adapter.resize(Math.max(1, this.width), Math.max(1, this.height), this.dpr);
    if (!sizeChanged) return;
    this.pointHitIndex = null;
    this.tooltipIndex = null;
    this.skipNextAnimation = true;
    this.hideTooltip();
    this.emit('resize', { width: this.width, height: this.height });
    this.scheduler.invalidate(Dirty.LAYOUT | Dirty.RENDER);
  }

  private commit(flags: number, revision: number): void {
    const nextDpr = this.resolveDpr();
    if (nextDpr !== this.dpr) {
      this.dpr = nextDpr;
      this.adapter.resize(Math.max(1, this.width), Math.max(1, this.height), this.dpr);
    }
    if (flags & Dirty.DATA) {
      this.dataResult = prepareData(this.canonical, this.hiddenLegend);
      this.selectionDirty = true;
    }
    if (flags & (Dirty.DATA | Dirty.LAYOUT) || !this.layout) {
      this.layout = layoutChart(this.canonical, this.dataResult, {
        width: this.width,
        height: this.height,
        measurer: this.adapter.measurer,
      });
    }
    const structural =
      (flags & (Dirty.DATA | Dirty.LAYOUT | Dirty.STYLE)) !== 0 ||
      !this.baseScene ||
      !this.interactionMeta;
    if (structural) {
      this.syncGlobalUsables();
      const compiled = compileSceneCore(this.canonical, this.dataResult, {
        width: this.width,
        height: this.height,
        measurer: this.adapter.measurer,
        layout: this.layout,
        registry: this.registry,
        ...(this.hiddenLegend.size > 0 && { hidden: this.hiddenLegend }),
      });
      this.baseScene = compiled.scene;
      this.interactionMeta = compiled.interactionMeta;
      this.anchors = compiled.anchors;
      this.pointHitIndex = createPointHitIndex(this.anchors);
      this.origins = compiled.origins;
      const tipComp = this.registry.get<TooltipComponentDefinition>('component', 'tooltip');
      this.tooltipIndex = tipComp
        ? tipComp.buildTooltipIndex(
            this.baseScene,
            this.canonical,
            this.dataResult,
            this.layout,
            compiled.theme,
            this.anchors,
            this.pointHitIndex,
          )
        : null;
      const a11yComp = this.registry.get<A11yComponentDefinition>('component', 'a11y');
      this.ariaModel = a11yComp
        ? a11yComp.buildAriaModel(
            this.baseScene,
            this.canonical,
            this.dataResult,
            this.hiddenLegend,
            this.anchors,
          )
        : null;
      if (
        this.focusedIndex !== null &&
        (!this.ariaModel ||
          !this.ariaModel.enabled ||
          !this.ariaModel.keyboard ||
          this.focusedIndex >= this.ariaModel.items.length)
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

    const immediate =
      this.skipNextAnimation ||
      (!structural && (flags & Dirty.INTERACTION) !== 0) ||
      !shouldAnimate(this.canonical.animation, this.host.prefersReducedMotion?.() ?? false);
    this.skipNextAnimation = false;
    if (this.animator) {
      if (structural) {
        this.animator.start(this.baseScene!, this.canonical.animation, this.origins, immediate);
      } else {
        this.adapter.render(this.scene);
      }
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

  private validLegendIds(options: CanonicalOptions, data: DataEngineResult): Set<string> {
    const ids = new Set<string>();
    for (const s of options.series) {
      if (s.spec.type === 'pie') {
        const table = data.tables.get(s.id);
        const rows = table?.rows ?? [];
        for (let i = 0; i < rows.length; i++) ids.add(pieLegendId(s.id, table?.keys[i] ?? i));
      } else {
        ids.add(s.id);
      }
    }
    return ids;
  }

  private buildDataEvent(hit: HitResult, event?: Event): DataEvent<Row> | null {
    const { seriesId, dataIndex } = hit.ref;
    const table = this.dataResult.tables.get(seriesId);
    const series = this.canonical.series.find((s) => s.id === seriesId);
    if (!table || !series || dataIndex < 0 || dataIndex >= table.rows.length) return null;
    const row = table.rows[dataIndex]!;
    const valField =
      series.spec.type === 'pie'
        ? series.spec.encode.value
        : series.spec.type === 'bar' && series.spec.orientation === 'horizontal'
          ? series.spec.encode.x
          : series.spec.encode.y;
    const rawVal = row[valField];
    const value = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : null;
    return {
      seriesId,
      dataIndex,
      key: table.keys[dataIndex]!,
      datum: table.rawData[dataIndex] as Datum<Row>,
      value,
      position: { x: hit.x, y: hit.y },
      ...(event !== undefined && { event }),
    };
  }

  private hitTestWithAnchors(x: number, y: number, retainHover = false): HitResult | null {
    const hit = this.adapter.hitTest(x, y);
    if (
      retainHover &&
      !hit &&
      this.hovered &&
      this.pointHitIndex &&
      this.baseScene &&
      !this.animator?.active
    ) {
      const neutral = hitTest(this.baseScene, x, y);
      if (
        neutral?.ref.seriesId === this.hovered.seriesId &&
        neutral.ref.dataIndex === this.hovered.dataIndex
      ) {
        return neutral;
      }
    }
    if (hit) return hit;
    return this.pointHitIndex && !this.animator?.active
      ? findNearestPointHit(this.pointHitIndex, x, y)
      : null;
  }

  private handleClick(x: number, y: number, event?: Event): void {
    if (this.disposed) return;
    if (this.canonical.legend.interactive) {
      const item = hitTestLegend(this.layout, x, y);
      if (item) {
        const id = item.id ?? item.label;
        if (this.hiddenLegend.has(id)) this.hiddenLegend.delete(id);
        else this.hiddenLegend.add(id);
        const kept = this.pruneSelection(this.canonical, this.dataResult, this.hiddenLegend);
        this.selectedKeys.clear();
        for (const tok of kept) this.selectedKeys.add(tok);
        this.selectionDirty = true;
        this.pointHitIndex = null;
        this.tooltipIndex = null;
        this.hovered = null;
        this.focusedIndex = null;
        this.hideTooltip();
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
    const tipComp = this.tooltipIndex
      ? this.registry.get<TooltipComponentDefinition>('component', 'tooltip')
      : undefined;
    if (tipComp && this.tooltipIndex) {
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
    const item = this.ariaModel?.items[index];
    if (!item) return;
    this.focusedIndex = index;
    const ref = { seriesId: item.seriesId, dataIndex: item.dataIndex };
    if (this.canonical.interaction.hover) {
      this.setHovered(ref, item.x, item.y, event);
    }
    const tipComp = this.tooltipIndex
      ? this.registry.get<TooltipComponentDefinition>('component', 'tooltip')
      : undefined;
    if (tipComp && this.tooltipIndex) {
      this.host.setTooltip?.(
        tipComp.resolveTooltip(
          this.tooltipIndex,
          item.x,
          item.y,
          { ref, x: item.x, y: item.y },
          (error) => this.emit('error', { error }),
        ),
      );
    }
    this.syncAriaHost();
  }

  private handleKeyDown(key: string, event?: Event): void {
    if (this.disposed || !this.ariaModel?.enabled || !this.ariaModel.keyboard) return;
    const items = this.ariaModel.items;
    if (
      key === 'ArrowRight' ||
      key === 'ArrowDown' ||
      key === 'ArrowLeft' ||
      key === 'ArrowUp' ||
      key === 'Home' ||
      key === 'End'
    ) {
      if (items.length === 0) return;
      event?.preventDefault?.();
      const cur = this.focusedIndex;
      const next =
        key === 'Home'
          ? 0
          : key === 'End'
            ? items.length - 1
            : key === 'ArrowRight' || key === 'ArrowDown'
              ? cur === null
                ? 0
                : (cur + 1) % items.length
              : cur === null
                ? items.length - 1
                : (cur - 1 + items.length) % items.length;
      this.focusAriaItem(next, event);
      return;
    }
    if (key === 'Enter' || key === ' ') {
      if (this.focusedIndex === null) return;
      const item = items[this.focusedIndex];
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

  /** Atomically validate and merge a partial patch; invalid patches leave the previous model intact. */
  update(patch: ChartPatch<NoInfer<Row>, A>): this {
    this.assertAlive();
    const candidateRaw = applyChartPatch(this.rawOptions, patch);
    const candidateCanonical = normalizeOptions(candidateRaw);
    const resolvedTheme = resolveTheme(candidateCanonical.theme, candidateCanonical.palette);
    validateCanonicalTokens(candidateCanonical, resolvedTheme.tokens);
    this.validateCapabilities(candidateRaw, candidateCanonical);
    const fullData = prepareData(candidateCanonical);
    const validIds = this.validLegendIds(candidateCanonical, fullData);
    const nextHidden = new Set([...this.hiddenLegend].filter((id) => validIds.has(id)));
    const candidateData =
      nextHidden.size > 0 ? prepareData(candidateCanonical, nextHidden) : fullData;

    // Commit only after validation + data preparation succeed.
    const patchObj = patch as Record<string, unknown>;
    const onlyTheme = Object.keys(patchObj).every(
      (k) => patchObj[k] === undefined || k === 'theme' || k === 'palette',
    );
    this.rawOptions = candidateRaw;
    this.canonical = candidateCanonical;
    this.syncResizeObserver();
    this.syncKeyboard();
    this.syncAutoSize();
    this.hiddenLegend.clear();
    for (const id of nextHidden) this.hiddenLegend.add(id);
    const nextSelected = this.pruneSelection(candidateCanonical, candidateData, nextHidden);
    this.selectedKeys.clear();
    for (const tok of nextSelected) this.selectedKeys.add(tok);
    this.selectionDirty = true;
    this.baseScene = null;
    this.interactionMeta = null;
    this.anchors = [];
    this.pointHitIndex = null;
    this.tooltipIndex = null;
    this.dataResult = candidateData;
    this.hovered = null;
    this.focusedIndex = null;
    this.skipNextAnimation = false;
    this.clearLegendHover();
    this.hideTooltip();
    this.scheduler.invalidate(
      onlyTheme ? Dirty.STYLE | Dirty.RENDER : Dirty.LAYOUT | Dirty.STYLE | Dirty.RENDER,
    );
    return this;
  }

  /** Atomically replace full options, resetting transient view state while reusing host & adapter. */
  replace(options: ChartOptions<Row, A, I>): this {
    this.assertAlive();
    const candidateRaw = cloneOptionSnapshot(options as unknown as AnyRow);
    const candidateCanonical = normalizeOptions(candidateRaw);
    const resolvedTheme = resolveTheme(candidateCanonical.theme, candidateCanonical.palette);
    validateCanonicalTokens(candidateCanonical, resolvedTheme.tokens);
    this.validateCapabilities(candidateRaw, candidateCanonical);
    const candidateData = prepareData(candidateCanonical);

    this.rawOptions = candidateRaw;
    this.canonical = candidateCanonical;
    this.syncResizeObserver();
    this.syncKeyboard();
    this.syncAutoSize();
    this.hiddenLegend.clear();
    this.selectedKeys.clear();
    this.selectionDirty = true;
    this.baseScene = null;
    this.interactionMeta = null;
    this.anchors = [];
    this.pointHitIndex = null;
    this.tooltipIndex = null;
    this.dataResult = candidateData;
    this.layout = null;
    this.hovered = null;
    this.focusedIndex = null;
    this.skipNextAnimation = false;
    this.animator?.reset();
    this.clearLegendHover();
    this.hideTooltip();
    this.scheduler.invalidate(Dirty.LAYOUT | Dirty.STYLE | Dirty.RENDER);
    return this;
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
        throw new OrdinateError(
          'invalid-option',
          `Event '${event}' does not support scoped selectors`,
        );
      }
      if (!selectorOrHandler || typeof selectorOrHandler.series !== 'string') {
        throw new OrdinateError('invalid-option', 'Event selector requires a series id');
      }
      const seriesIds = this.canonical.series.map((s) => s.id);
      if (!seriesIds.includes(selectorOrHandler.series)) {
        throw new OrdinateError(
          'invalid-binding',
          unknownMessage('series', selectorOrHandler.series, seriesIds),
        );
      }
      if (typeof maybeHandler !== 'function') {
        throw new OrdinateError('invalid-option', 'Event handler must be a function');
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
    this.pointHitIndex = null;
    this.tooltipIndex = null;
    this.skipNextAnimation = true;
    this.hideTooltip();
    this.adapter.resize(Math.max(1, this.width), Math.max(1, this.height), this.dpr);
    this.emit('resize', { width: this.width, height: this.height });
    this.scheduler.invalidate(Dirty.LAYOUT | Dirty.RENDER);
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
    if (this.disposed) throw new OrdinateError('disposed', 'The chart has been disposed');
    if (format !== 'svg' && !RASTER_FORMATS.has(format)) {
      throw new OrdinateError(
        'unsupported',
        unknownMessage('export format', format, ['svg', 'png', 'jpeg', 'webp']),
      );
    }
    await this.flush();
    if (this.disposed) throw new OrdinateError('disposed', 'The chart has been disposed');
    if (!this.scene) throw new OrdinateError('not-rendered', 'Nothing has been rendered yet');

    const bg =
      options.background !== undefined
        ? resolveColor(
            options.background,
            resolveTheme(this.canonical.theme, this.canonical.palette).tokens,
            'export.background',
          )
        : undefined;

    if (options.fullResolution !== undefined && typeof options.fullResolution !== 'boolean') {
      throw new OrdinateError('invalid-option', 'Export fullResolution must be a boolean', {
        path: 'export.fullResolution',
      });
    }

    let exportScene = this.scene;
    if (options.fullResolution && this.layout) {
      this.syncGlobalUsables();
      const compiled = compileSceneCore(this.canonical, this.dataResult, {
        width: this.width,
        height: this.height,
        measurer: this.adapter.measurer,
        layout: this.layout,
        registry: this.registry,
        ...(this.hiddenLegend.size > 0 && { hidden: this.hiddenLegend }),
        fullResolution: true,
      });
      exportScene = this.applyCurrentInteraction(compiled.scene, compiled.interactionMeta);
    }

    if (format === 'svg') {
      const renderSvg = this.registry.require<(scene: Scene) => string>('renderer', 'svg');
      const target = bg !== undefined ? { ...exportScene, background: bg } : exportScene;
      return renderSvg(target);
    }

    const scale = options.scale ?? 1;
    if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0) {
      throw new OrdinateError('invalid-option', 'Export scale must be a positive finite number');
    }
    if (
      options.quality !== undefined &&
      (typeof options.quality !== 'number' ||
        !Number.isFinite(options.quality) ||
        options.quality < 0 ||
        options.quality > 1)
    ) {
      throw new OrdinateError('invalid-option', 'Export quality must be between 0 and 1');
    }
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
    this.stopResize?.();
    this.stopResize = null;
    this.stopKeyboard?.();
    this.stopKeyboard = null;
    while (this.teardowns.length > 0) this.teardowns.pop()!();
    this.listeners.clear();
    this.hiddenLegend.clear();
    this.selectedKeys.clear();
    this.clearLegendHover();
    this.hideTooltip();
    this.host.setAria?.(null);
    this.host.dispose?.();
    this.adapter.dispose();
    this.baseScene = null;
    this.interactionMeta = null;
    this.anchors = [];
    this.pointHitIndex = null;
    this.cachedSelectedMarks = undefined;
    this.scene = null;
    this.layout = null;
    this.tooltipIndex = null;
    this.ariaModel = null;
    this.hovered = null;
    this.focusedIndex = null;
  }
}
