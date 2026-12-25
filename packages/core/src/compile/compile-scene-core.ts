import { dataLabels } from './data-labels.js';
import type { buildSliderNodes } from '../chart/zoom-slider.js';
import type { Format } from '../api/ordinate-api.js';
import type { SeriesOrigin } from '../animate/reconciler.js';
import { computeChartAdjustments } from '../data/adjustments.js';
import { categoryKey } from '../data/category.js';
import type { DataEngineResult, DataRow, InferredAxis } from '../data/types.js';
import { containsPoint } from '../scene/bounds.js';
import { anchorChunkOverflows, mergeAnchorChunks } from './anchors.js';
import {
  createValueFormatter,
  layoutChart,
  resolveAxisFormat,
  resolveAxisTicks,
} from '../layout/layout.js';
import { horizontalAxis } from '../layout/position.js';
import { legendScope } from '../layout/legend.js';
import type { ChartLayout, Padding } from '../layout/types.js';
import type { CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import { createRegistry, type Registry } from '../registry/registry.js';
import { createBandScale } from '../scales/band.js';
import { createLinearScale } from '../scales/linear.js';
import { createLogScale } from '../scales/log.js';
import { createTimeScale } from '../scales/time.js';
import type { GroupNode, NodeRef, Scene, SceneNode, SceneStyle, TextNode } from '../scene/types.js';
import { truncateLabel, type TextMeasurer } from '../text/measurer.js';
import { resolveColor, resolveTheme, type ResolvedTheme } from '../theme/theme.js';
import {
  barRadii,
  mapCoord,
  gridStyleFor,
  resolveStates,
  round,
  type BuiltAxisScale,
  type CompiledInteractionMeta,
  type AnchorChunk,
  type AnchorColumns,
  type DrillTarget,
  type LinkHitTarget,
  type ResolvedSeriesStates,
  type SeriesCompiler,
  type SeriesCompilerResult,
  type SeriesInteractionMeta,
} from './series-compiler.js';

export type {
  BuiltAxisScale,
  CompiledInteractionMeta,
  DatumAnchor,
  DrillTarget,
  LinkHitTarget,
  ResolvedSeriesStates,
  SeriesCompiler,
  SeriesCompilerContext,
  SeriesCompilerResult,
  SeriesInteractionMeta,
} from './series-compiler.js';

const FONT = 'Inter, system-ui, sans-serif';

const linePath = (x1: number, y1: number, x2: number, y2: number): string =>
  `M ${round(x1)} ${round(y1)} L ${round(x2)} ${round(y2)}`;
const segmentLine = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  style: SceneStyle,
): SceneNode => {
  const segments = [round(x1), round(y1), round(x2), round(y2)] as const;
  let d: string | undefined;
  return {
    kind: 'path',
    get d() {
      return (d ??= `M ${segments[0]} ${segments[1]} L ${segments[2]} ${segments[3]}`);
    },
    segments,
    style,
  };
};
const ALIGN_TO_ANCHOR = { left: 'start', center: 'middle', right: 'end' } as const;
const crossPlot = (plot: ChartLayout['plot'], horizontal: boolean, coord: number): string =>
  horizontal
    ? linePath(coord, plot.y, coord, plot.y + plot.height)
    : linePath(plot.x, coord, plot.x + plot.width, coord);

function rectangleOverflowsPlot(node: SceneNode, plot: ChartLayout['plot']): boolean {
  if (node.kind === 'group')
    return node.children.some((child) => rectangleOverflowsPlot(child, plot));
  // Rounded x/y and width/height can shift an endpoint by one hundredth when added.
  return (
    node.kind === 'rect' &&
    (!containsPoint(plot, node.x, node.y, 0.01) ||
      !containsPoint(plot, node.x + node.width, node.y + node.height, 0.01))
  );
}

/** Stable key identifying a single compiled data mark for transient interaction states. */
export const markStateKey = (seriesId: string, dataIndex: number): string =>
  `${seriesId}:${dataIndex}`;

/** Transient pointer/selection state applied via `series[].states` overrides during compilation. */
export interface CompileInteractionState {
  readonly hovered?: { readonly seriesId: string; readonly dataIndex: number } | null;
  readonly hoveredLink?: { readonly seriesId: string; readonly linkIndex: number } | null;
  readonly selected?: ReadonlySet<string>;
  readonly animated?: boolean;
}

const DEFAULT_DIMMED_OPACITY = 0.45;

export interface CompileSceneConfig {
  readonly width: number;
  readonly height: number;
  readonly measurer: TextMeasurer;
  readonly padding?: number | Padding;
  readonly targetTicks?: number;
  readonly layout?: ChartLayout;
  /** Hidden series IDs. Also accepts slice IDs when hiddenSlices is omitted. */
  readonly hidden?: ReadonlySet<string>;
  /** Hidden slice IDs, independent of raw series IDs. */
  readonly hiddenSlices?: ReadonlySet<string>;
  /** Transient hover/selection state for `series[].states` styling. */
  readonly interaction?: CompileInteractionState;
  /** Series compiler registry; must have required series types registered before compilation. */
  readonly registry?: Registry;
  /** Bypass adaptive screen-space decimation and marker suppression (used for high-res exports). */
  readonly fullResolution?: boolean;
  /** Unzoomed canonical axes used to render full-domain zoom sliders. */
  readonly fullAxes?: CanonicalOptions['axes'];
  /** Active hierarchical drill-down paths keyed by series ID. */
  readonly drillPaths?: ReadonlyMap<string, readonly string[]>;
  /** User-dragged Sankey node offsets keyed by series ID -> node dataIndex -> [dx, dy]. */
  readonly nodeOffsets?: ReadonlyMap<string, ReadonlyMap<number, readonly [number, number]>>;
}

export interface CompiledScene {
  readonly scene: Scene;
  readonly layout: ChartLayout;
  readonly theme: ResolvedTheme;
  readonly origins: ReadonlyMap<string, SeriesOrigin>;
  readonly interactionMeta: CompiledInteractionMeta;
  readonly anchors: AnchorColumns;
  readonly axisFormats: ReadonlyMap<string, Format | undefined>;
  readonly drillTargets: readonly DrillTarget[];
  readonly linkTargets: readonly LinkHitTarget[];
}

/**
 * Pure, DOM-free Scene IR compiler decoupled from concrete built-in series implementations.
 * Dispatches every series type through `config.registry` so `@caelushq/ordinate/core` can
 * tree-shake unregistered chart types cleanly.
 */
export function compileSceneCore(
  options: CanonicalOptions,
  data: DataEngineResult,
  config: CompileSceneConfig & {
    previousLines?: ReadonlyMap<string, SeriesCompilerResult> | undefined;
  },
): CompiledScene & { lines: ReadonlyMap<string, SeriesCompilerResult> } {
  const lines = new Map<string, SeriesCompilerResult>();
  const theme = resolveTheme(options.theme, options.palette, config.registry);
  const tickCount = config.targetTicks ?? 5;
  const layout = config.layout ?? layoutChart(options, data, config);
  const { plot } = layout;
  const { x: left, y: top } = plot;
  const right = left + plot.width,
    bottom = top + plot.height;
  const { mutedText } = theme;
  const textColor = theme.tokens['text'] ?? '#334155';
  const borderColor = theme.tokens['border'] ?? '#e2e8f0';

  const nodes: SceneNode[] = [];
  const origins = new Map<string, SeriesOrigin>();
  const seriesMeta = new Map<string, SeriesInteractionMeta>();
  const anchorChunks: AnchorChunk[] = [];
  const drillTargets: DrillTarget[] = [];
  const linkTargets: LinkHitTarget[] = [];
  const offsets = new Map<string, number>();
  const baselineOffset = (size: number, weight?: number) => {
    const key = `${weight ?? 400}:${size}`;
    let offset = offsets.get(key);
    if (offset === undefined) {
      const { ascent } = config.measurer.measure('H', {
        family: FONT,
        size,
        ...(weight && { weight }),
      });
      offset = ascent && ascent > 0 ? ascent / 2 : size * 0.35;
      offsets.set(key, offset);
    }
    return offset;
  };
  function textNode(
    x: number,
    y: number,
    text: string,
    anchor: NonNullable<TextNode['anchor']>,
    fontSize: number,
    fill: string,
    fontWeight?: number,
    rotation = 0,
  ): TextNode {
    const offset = baselineOffset(fontSize, fontWeight);
    return {
      kind: 'text',
      x: round(rotation ? x - offset * Math.sin(rotation) : x),
      y: round(y + (rotation ? offset * Math.cos(rotation) : offset)),
      text,
      anchor,
      baseline: 'alphabetic',
      fontSize,
      ...(fontWeight !== undefined && { fontWeight }),
      fontFamily: FONT,
      ...(rotation !== 0 && { rotation }),
      style: { fill },
    };
  }

  // 1. Title & Subtitle
  for (const item of [layout.title, layout.subtitle]) {
    if (!item) continue;
    const isTitle = item === layout.title;
    const size = isTitle ? 16 : 12;
    const weight = isTitle ? 600 : undefined;
    nodes.push(
      textNode(
        item.x,
        item.y,
        item.text,
        ALIGN_TO_ANCHOR[item.align],
        size,
        isTitle ? textColor : mutedText,
        weight,
      ),
    );
  }

  // 2. Build scales for all inferred cartesian axes
  const cached = layout.targetTicks === tickCount ? layout.resolvedAxes : undefined;
  const scales = new Map<string, BuiltAxisScale>();
  const buildAxisScale = (id: string, inferred: InferredAxis): BuiltAxisScale => {
    const axisLayout = layout.axes.get(id);
    const isHoriz = axisLayout ? horizontalAxis(axisLayout.position) : id.startsWith('x');
    const range: readonly [number, number] = isHoriz ? [left, right] : [bottom, top];

    const cfg = options.axes[id];
    const pre = cached?.get(id);
    const resolved = pre?.ticks ?? resolveAxisTicks(inferred, cfg, tickCount);
    const format = pre ? pre.format : resolveAxisFormat(resolved, cfg?.format, options.locale);
    if (resolved.kind === 'category') {
      const bandRange: readonly [number, number] = isHoriz ? range : [top, bottom];
      const scale = createBandScale(resolved.ticks, bandRange, {
        paddingInner: 0.28,
        paddingOuter: 0.14,
      });
      return { kind: 'band', scale, ticks: scale.domain, format };
    }
    const { kind, ticks, domain } = resolved;
    if (kind === 'time') return { kind, ticks, format, scale: createTimeScale(domain, range) };
    if (kind === 'log') return { kind, ticks, format, scale: createLogScale(domain, range) };
    return { kind, ticks, format, scale: createLinearScale(domain, range) };
  };

  for (const [id, inferred] of data.axes) {
    scales.set(id, buildAxisScale(id, inferred));
  }
  const axisFormats: ReadonlyMap<string, Format | undefined> =
    cached && layout.axisFormats
      ? layout.axisFormats
      : new Map([...scales].map(([id, s]) => [id, s.format]));

  // 3. Axes, Gridlines & Tick Labels
  if (plot.width > 0 && plot.height > 0) {
    const gridNodes: SceneNode[] = [];
    const axisNodes: SceneNode[] = [];
    const formatTick = createValueFormatter(options.locale);

    for (const [id, built] of scales) {
      const axisLayout = layout.axes.get(id);
      if (!axisLayout) continue;
      const cfg = options.axes[id];
      const pos = axisLayout.position;
      const isHoriz = horizontalAxis(pos);
      const showGrid = cfg?.grid ?? id === 'y';
      const gridStyle: SceneStyle = {
        stroke: borderColor,
        strokeWidth: 1,
        ...gridStyleFor(cfg, id, theme),
      };

      // Use the measured maximum extent and actual band step, not the category count
      // alone. Keep the first label; later labels follow a uniform, nonoverlapping stride.
      const stride =
        built.kind === 'band'
          ? Math.ceil(
              ((isHoriz ? axisLayout.maxLabelWidth : axisLayout.maxLabelHeight) + 4) /
                built.scale.step,
            )
          : 1;
      const cachedLabels = cached?.get(id)?.labels;
      const tickFont = { family: FONT, size: 11 };
      const zoomed = Boolean(options.zoom.axes?.includes(id));
      let tickIndex = 0;
      let nextLabel = 0;
      for (let i = 0; i < built.ticks.length; i++) {
        const tick = built.ticks[i]!;
        const coord = mapCoord(built, tick);
        if (coord === undefined) continue;
        const label = cachedLabels?.[i] ?? formatTick(tick, built.format);
        if (showGrid) {
          gridNodes.push(
            isHoriz
              ? segmentLine(coord, plot.y, coord, plot.y + plot.height, gridStyle)
              : segmentLine(plot.x, coord, plot.x + plot.width, coord, gridStyle),
          );
        }
        if (tickIndex++ % stride) continue;
        let tx = isHoriz ? coord : pos === 'left' ? left - 8 : right + 8;
        let anchor: 'start' | 'middle' | 'end' = isHoriz
          ? 'middle'
          : pos === 'left'
            ? 'end'
            : 'start';
        if (isHoriz && (built.kind !== 'band' || zoomed)) {
          const lw =
            built.kind === 'band'
              ? axisLayout.maxLabelWidth
              : config.measurer.measure(label, tickFont).width;
          const half = lw / 2;
          if (coord - half < nextLabel) continue;
          if (coord + half > config.width) {
            if (zoomed || (tx = config.width - 2) - lw < nextLabel) continue;
            anchor = 'end';
          }
          nextLabel = (anchor === 'end' ? tx : coord + half) + 6;
        }
        axisNodes.push(
          textNode(
            tx,
            isHoriz ? (pos === 'bottom' ? bottom + 12 : top - 12) : coord,
            isHoriz
              ? label
              : truncateLabel(label, axisLayout.maxLabelWidth, tickFont, config.measurer),
            anchor,
            11,
            mutedText,
          ),
        );
      }

      const edge = { top, bottom, left, right }[pos];
      const axisStyle = { stroke: borderColor, strokeWidth: 1 };
      axisNodes.push(
        !isHoriz
          ? segmentLine(edge, plot.y, edge, plot.y + plot.height, axisStyle)
          : segmentLine(plot.x, edge, plot.x + plot.width, edge, axisStyle),
      );

      const title = axisLayout.titlePos;
      if (cfg?.title && title) {
        const rotation = title.rotated ? (pos === 'left' ? -Math.PI / 2 : Math.PI / 2) : 0;

        axisNodes.push(
          textNode(title.x, title.y, cfg.title, 'middle', 12, mutedText, 500, rotation),
        );
      }
    }

    if (gridNodes.length) nodes.push({ kind: 'group', id: 'grid', children: gridNodes });
    if (axisNodes.length) nodes.push({ kind: 'group', id: 'axes', children: axisNodes });

    // 4. Annotations (line)
    for (const ann of options.annotations) {
      const built = scales.get(ann.axis);
      const axisLayout = layout.axes.get(ann.axis);
      if (!built || !axisLayout) continue;
      const coord = mapCoord(built, ann.value);
      if (coord === undefined) continue;
      const isHoriz = horizontalAxis(axisLayout.position);
      if (
        options.zoom.axes?.includes(ann.axis) &&
        (isHoriz ? coord < left || coord > right : coord < top || coord > bottom)
      )
        continue;
      const d = crossPlot(plot, isHoriz, coord);
      nodes.push({
        kind: 'path',
        id: `annotation-${ann.id}`,
        d,
        style: { stroke: mutedText, strokeWidth: 1.5, lineDash: [4, 4] },
      });
      if (ann.label) {
        nodes.push(
          textNode(
            isHoriz ? coord + 4 : right - 4,
            isHoriz ? top + 10 : coord - 8,
            ann.label,
            isHoriz ? 'start' : 'end',
            11,
            mutedText,
          ),
        );
      }
    }

    // 5. Series geometry
    const { hidden, hiddenSlices = hidden } = config;
    const sliceLegend = (layout.legend?.scope ?? legendScope(options)) === 'slices';
    const adjustments =
      data.adjustments ??
      computeChartAdjustments(
        options,
        data.tables,
        new Map([...data.axes].map(([id, a]) => [id, a.type])),
        hidden,
      );
    const colorMap = new Map<string, string>();
    const paletteColor = (i: number): string => theme.palette[i % theme.palette.length]!;
    const encodeColorFor = (row: DataRow, field: string | undefined, fallback: string): string => {
      if (!field) return fallback;
      const key = categoryKey(row[field]);
      let c = colorMap.get(key);
      if (!c) {
        c = paletteColor(colorMap.size);
        colorMap.set(key, c);
      }
      return c;
    };

    const colorByLegendId = new Map<string, string>();
    const seriesColorByLabelOrIndex = new Map<string | number, string>();
    const registry = config.registry ?? createRegistry();

    const stackContext = { series: options.series, tables: data.tables, samples: new Map() };
    options.series.forEach((s: NormalizedSeries, seriesIdx: number) => {
      const { id, spec, type } = s;
      const baseColor = s.color
        ? resolveColor(s.color, theme.tokens, `series[${seriesIdx}].color`)
        : paletteColor(seriesIdx);
      if (!sliceLegend) {
        colorByLegendId.set(id, baseColor);
        seriesColorByLabelOrIndex.set(s.name ?? id, baseColor);
        seriesColorByLabelOrIndex.set(seriesIdx, baseColor);
      }
      const table = data.tables.get(id);
      if (!table || table.rawData.length === 0) return;
      const states = resolveStates(s, seriesIdx, theme);
      const nodeRef = (i: number): NodeRef =>
        table.keyed
          ? { seriesId: id, dataIndex: i, key: table.keys[i]! }
          : { seriesId: id, dataIndex: i };

      const compiler = registry.require<SeriesCompiler>('series', type);
      const isPie = spec.type === 'pie';
      const hiddenItems = isPie ? hiddenSlices : hidden;
      const drillPath = config.drillPaths?.get(id);
      const nodeOffsets = config.nodeOffsets?.get(id);
      const result = compiler.compile({
        previous: config.previousLines?.get(id),
        ...(drillPath !== undefined && { drillPath }),
        ...(nodeOffsets !== undefined && { nodeOffsets }),
        series: s,
        seriesIndex: seriesIdx,
        table,
        baseColor,
        states,
        theme,
        plot,
        measurer: config.measurer,
        scales,
        ...(hiddenItems !== undefined && { hidden: hiddenItems }),
        showLegend: options.legend.enabled !== false,
        nodeRef,
        encodeColor: encodeColorFor,
        paletteColor,
        adjustments,
        stackContext,
        ...(config.fullResolution !== undefined && { fullResolution: config.fullResolution }),
        ...(options.zoom.enabled && !config.fullResolution && { cullToPlot: true }),
      });

      if (type === 'line') lines.set(id, result);
      if (result.origin) origins.set(id, result.origin);
      if (result.meta) seriesMeta.set(id, result.meta);
      if (result.drillTargets?.length) drillTargets.push(...result.drillTargets);
      if (result.linkTargets?.length) linkTargets.push(...result.linkTargets);
      const chunk = result.anchors;
      if ('count' in chunk ? chunk.count : chunk.length) anchorChunks.push(chunk);
      if (result.legendColors && isPie === sliceLegend) {
        for (const [id, col] of result.legendColors) colorByLegendId.set(id, col);
      }
      if (result.nodes.length > 0) {
        const bounded =
          s.axis &&
          [s.axis.x, s.axis.y].some(
            (id) => options.axes[id]?.min !== undefined || options.axes[id]?.max !== undefined,
          );
        const overflows =
          spec.type === 'contour' ||
          (bounded &&
            ((spec.type === 'line' &&
              (options.zoom.enabled ||
                typeof spec.smooth === 'number' ||
                (s.area?.enabled && spec.stack))) ||
              s.traits?.clipBounded ||
              (('count' in chunk ? chunk.overflows : undefined) ??
                anchorChunkOverflows(chunk, plot)) ||
              result.nodes.some((node) => rectangleOverflowsPlot(node, plot))));
        nodes.push({
          kind: 'group',
          id: `series-${id}`,
          children: result.nodes,
          ...(overflows && { clip: plot }),
        });
      }
    });

    // 6. Legend
    if (layout.legend) {
      const hiddenItems = sliceLegend ? hiddenSlices : hidden;
      const legendNodes = layout.legend.items.map((item, i): GroupNode => {
        const itemId = item.id ?? item.label;
        const isHidden = hiddenItems?.has(itemId);
        const swatchColor =
          colorByLegendId.get(itemId) ??
          seriesColorByLabelOrIndex.get(item.label) ??
          seriesColorByLabelOrIndex.get(i) ??
          paletteColor(i);
        const cy = item.y + item.height / 2;
        const itemNodes: SceneNode[] = [
          {
            kind: 'rect',
            x: round(item.x),
            y: round(cy - 5),
            width: 10,
            height: 10,
            radius: 3,
            style: { fill: swatchColor },
          },
          textNode(item.x + 16, cy, item.label, 'start', 12, textColor),
        ];
        if (isHidden) {
          itemNodes.push({
            kind: 'path',
            d: linePath(item.x + 16, cy, item.x + item.width, cy),
            style: { stroke: textColor, strokeWidth: 1 },
          });
        }
        return {
          kind: 'group',
          ...(isHidden && { style: { opacity: 0.4 } }),
          children: itemNodes,
        };
      });
      nodes.push({ kind: 'group', id: 'legend', children: legendNodes });
    }

    // 7. Data zoom slider (optional, registered on the modular `zoom` component)
    if (options.zoom.enabled && options.zoom.slider && layout.slider) {
      const z = registry.get<{ buildSliderNodes?: typeof buildSliderNodes }>('component', 'zoom');
      const sliderNodes = z?.buildSliderNodes?.(
        resolveAxisTicks,
        options,
        data,
        layout,
        theme,
        config.fullAxes ?? options.axes,
        options.axes,
      );
      if (sliderNodes?.length) {
        nodes.push({ kind: 'group', id: 'zoom-slider', children: sliderNodes });
      }
    }
  }

  const baseScene: Scene = {
    width: config.width,
    height: config.height,
    background: theme.background,
    root: { kind: 'group', children: nodes },
  };
  const anchors = mergeAnchorChunks(anchorChunks, options.zoom.enabled ? plot : undefined);
  if (options.series.some((s) => s.dataLabels))
    nodes.push(
      dataLabels(
        options,
        anchors,
        plot,
        config.measurer,
        textColor,
        theme.background,
        theme.tokens,
        nodes,
      ),
    );
  const interactionMeta: CompiledInteractionMeta = { textColor, series: seriesMeta };
  const scene = applyInteractionStates(baseScene, interactionMeta, config.interaction);
  return {
    scene,
    layout,
    theme,
    origins,
    interactionMeta,
    anchors,
    axisFormats,
    lines,
    drillTargets,
    linkTargets,
  };
}

function applyMarkStateStyle(
  base: SceneStyle,
  states: ResolvedSeriesStates,
  textColor: string,
  hasSelection: boolean,
  isHovered: boolean,
  isSelected: boolean,
  kind: 'mark' | 'stroke' | 'marker' = 'mark',
): SceneStyle {
  // A line marker takes its fill from the stroke of its parent line.
  const marker = kind === 'marker';
  const merge = (style: SceneStyle, state: SceneStyle, width = true) =>
    marker ? mergePointStyle(style, state, width) : { ...style, ...state };
  if (!isHovered && !isSelected) {
    if (states.dimmed) return merge(base, states.dimmed, false);
    if (hasSelection) {
      return {
        ...base,
        opacity: marker
          ? DEFAULT_DIMMED_OPACITY
          : round((base.opacity ?? 1) * DEFAULT_DIMMED_OPACITY),
      };
    }
    return base;
  }
  let out = base;
  if (isSelected) {
    out = states.selected
      ? merge(out, states.selected)
      : kind === 'stroke'
        ? { ...out, strokeWidth: Math.max(3, (out.strokeWidth ?? 2) + 1) }
        : {
            ...out,
            stroke: textColor,
            strokeWidth: marker ? 2 : Math.max(2, (out.strokeWidth ?? 0) + 1),
          };
  }
  if (isHovered && states.hover) {
    out = merge(out, states.hover);
  }
  return out;
}

function mergePointStyle(base: SceneStyle, state: SceneStyle, withWidth = true): SceneStyle {
  return {
    ...base,
    ...(state.stroke !== undefined && { fill: state.stroke }),
    ...(withWidth && state.strokeWidth !== undefined && { strokeWidth: state.strokeWidth }),
    ...(state.opacity !== undefined && { opacity: state.opacity }),
  };
}

/**
 * Pure, DOM-free interaction pass over a cached neutral base `Scene`.
 * Retains exact object identity (`===`) for all unaffected groups and nodes so hover and selection
 * commits bypass scale resolution, text measurement, and series geometry compilation.
 */
export function applyInteractionStates(
  baseScene: Scene,
  meta: CompiledInteractionMeta,
  interaction: CompileInteractionState | undefined,
): Scene {
  const hoveredRef = interaction?.hovered ?? null;
  const hoveredLink = interaction?.hoveredLink ?? null;
  const selectedSet = interaction?.selected;
  const hasSelection = !!selectedSet?.size;
  if (hoveredRef === null && !hoveredLink && !hasSelection) return baseScene;

  let rootChanged = false;
  const nextRootChildren = baseScene.root.children.map((topNode) => {
    if (topNode.kind !== 'group' || !topNode.id?.startsWith('series-')) return topNode;
    const seriesId = topNode.id.slice(7);
    const sMeta = meta.series.get(seriesId);
    if (!sMeta) return topNode;

    const { states } = sMeta;
    const seriesHovered = hoveredRef?.seriesId === seriesId;
    const linkHovered = hoveredLink?.seriesId === seriesId;
    const prefix = `${seriesId}:`;
    const active = new Set<number>();
    if (selectedSet) {
      for (const k of selectedSet) {
        if (k.startsWith(prefix)) {
          const i = Number(k.slice(prefix.length));
          if (markStateKey(seriesId, i) === k) active.add(i);
        }
      }
    }
    const seriesSelected = active.size > 0;

    if (sMeta.type === 'sankey' && sMeta.sankeyLinks) {
      if (!seriesHovered && !linkHovered && !seriesSelected) return topNode;
      const links = sMeta.sankeyLinks;
      const activeLinks = new Set<number>();
      const activeNodes = new Set<number>(active);
      if (linkHovered) {
        const li = hoveredLink.linkIndex;
        const link = links[li];
        if (!link) return topNode;
        activeLinks.add(li);
        activeNodes.add(link.source);
        activeNodes.add(link.target);
      } else {
        if (seriesHovered) activeNodes.add(hoveredRef.dataIndex);
        const seeds = new Set(activeNodes);
        for (let li = 0; li < links.length; li++) {
          const link = links[li]!;
          if (seeds.has(link.source) || seeds.has(link.target)) {
            activeLinks.add(li);
            activeNodes.add(link.source);
            activeNodes.add(link.target);
          }
        }
      }
      let groupChanged = false;
      const nextChildren = topNode.children.map((child) => {
        if (child.kind === 'path' && child.id?.startsWith('link-')) {
          const li = Number(child.id.slice(5));
          const opacity = activeLinks.has(li) ? 0.72 : (states.dimmed?.opacity ?? 0.1);
          if (child.style?.opacity === opacity) return child;
          groupChanged = true;
          return { ...child, style: { ...child.style, opacity } };
        }
        if (child.kind === 'rect' && child.ref) {
          const baseStyle = child.style ?? {};
          const di = child.ref.dataIndex;
          const isHov = seriesHovered && di === hoveredRef.dataIndex;
          const isSel = active.has(di);
          const nextStyle = activeNodes.has(di)
            ? isHov && states.hover
              ? { ...baseStyle, ...states.hover }
              : isSel
                ? states.selected
                  ? { ...baseStyle, ...states.selected }
                  : { ...baseStyle, stroke: meta.textColor, strokeWidth: 2 }
                : baseStyle
            : { ...baseStyle, opacity: states.dimmed?.opacity ?? 0.35 };
          if (nextStyle === baseStyle) return child;
          groupChanged = true;
          return { ...child, style: nextStyle };
        }
        return child;
      });
      if (!groupChanged) return topNode;
      rootChanged = true;
      return { ...(topNode as GroupNode), children: nextChildren };
    }
    if (!hasSelection && !seriesHovered && !states.dimmed) return topNode;

    let groupChanged = false;
    const profile = sMeta.type === 'line' || sMeta.type === 'radar' || sMeta.type === 'density';
    const range = sMeta.type === 'rangeArea';
    const styleFor = (
      base: SceneStyle,
      hovered: boolean,
      selected: boolean,
      kind?: 'marker' | 'stroke',
    ) => applyMarkStateStyle(base, states, meta.textColor, hasSelection, hovered, selected, kind);
    const mark = (child: SceneNode): SceneNode => {
      // Strokes and band areas respond to the series. Markers, bars and slices
      // respond to individual data even when the series itself is selected.
      const baseStyle = child.style ?? {};
      if ((profile || range) && child.kind === 'path') {
        const area = child.id?.startsWith('area-');
        if (child.id?.startsWith('line-') || (range && area)) {
          const style = styleFor(
            baseStyle,
            seriesHovered,
            seriesSelected,
            range ? undefined : 'stroke',
          );
          if (style === baseStyle) return child;
          return { ...child, style };
        }
        if (area) {
          if (seriesHovered || seriesSelected) return child;
          const baseOp = sMeta.baseAreaOpacity ?? child.style?.opacity ?? 0.15;
          const factor =
            states.dimmed?.opacity ?? (hasSelection ? DEFAULT_DIMMED_OPACITY : undefined);
          const nextOp = factor === undefined ? undefined : round(baseOp * factor);
          if (nextOp === undefined || nextOp === child.style?.opacity) return child;
          return { ...child, style: { ...child.style, opacity: nextOp } };
        }
      }
      if (
        !child.ref ||
        (child.kind !== 'circle' &&
          (profile ||
            range ||
            (child.kind !== 'rect' && child.kind !== 'arc' && child.kind !== 'path')))
      )
        return child;
      const isHovered = seriesHovered && hoveredRef.dataIndex === child.ref.dataIndex;
      const isSelected = active.has(child.ref.dataIndex);
      const nextStyle = styleFor(
        baseStyle,
        isHovered,
        isSelected,
        profile ? 'marker' : sMeta.type === 'parallel' ? 'stroke' : undefined,
      );
      if (child.kind === 'path') {
        if (nextStyle === baseStyle) return child;
        return { ...child, style: nextStyle };
      }
      if (child.kind === 'circle') {
        const r = child.r + (isSelected ? 1.5 : isHovered && states.hover ? 1 : 0);
        if (nextStyle === baseStyle && r === child.r) return child;
        return { ...child, r, style: nextStyle };
      }
      const activeRadius =
        !isHovered && !isSelected
          ? states.dimmedRadius
          : isHovered && states.hoverRadius !== undefined
            ? states.hoverRadius
            : isSelected
              ? states.selectedRadius
              : undefined;

      if (child.kind === 'rect') {
        const mask = sMeta.outerBarMasks?.get(child.ref.dataIndex);
        const radiusChanged =
          mask !== undefined && activeRadius !== undefined && activeRadius !== sMeta.borderRadius;
        if (nextStyle === baseStyle && !radiusChanged) return child;
        const rect = { ...child, style: nextStyle };
        if (radiusChanged) {
          const radius = barRadii(mask, activeRadius);
          if (radius) rect.radius = radius;
          else delete rect.radius;
        }
        return rect;
      }

      const cornerRadius = activeRadius ?? child.cornerRadius;
      if (nextStyle === baseStyle && cornerRadius === child.cornerRadius) return child;
      return { ...child, ...(cornerRadius !== undefined && { cornerRadius }), style: nextStyle };
    };
    const nextChildren = topNode.children.map((child) => {
      const next = mark(child);
      if (next !== child) groupChanged = true;
      return next;
    });
    // Synthesized points have target coordinates, not interpolated geometry. Restore them only
    // on the settled frame; selection itself remains intact throughout the transition.
    if (
      !interaction?.animated &&
      (sMeta.type === 'line' || sMeta.type === 'rangeArea') &&
      sMeta.markerlessAnchors &&
      (seriesHovered || seriesSelected)
    ) {
      // Hover takes precedence in synthetic marker paint order.
      const indices = seriesHovered ? new Set([hoveredRef.dataIndex, ...active]) : active;
      for (const di of indices) {
        const anchor = sMeta.markerlessAnchors.get(di);
        if (anchor) {
          groupChanged = true;
          nextChildren.push(
            mark({
              kind: 'circle',
              id: `active-marker-${di}`,
              cx: anchor.x,
              cy: anchor.y,
              r: 3.5,
              style: {
                fill: anchor.color ?? sMeta.baseLineStroke ?? meta.textColor,
                stroke: sMeta.backgroundColor ?? '#ffffff',
                strokeWidth: 1.5,
              },
              ref: { seriesId, dataIndex: di },
            }),
          );
        }
      }
    }

    if (!groupChanged) return topNode;
    rootChanged = true;
    return { ...(topNode as GroupNode), children: nextChildren };
  });

  if (!rootChanged) return baseScene;
  return { ...baseScene, root: { ...baseScene.root, children: nextRootChildren } };
}
