import type { Format, Key } from '../api/ordinate-api.js';
import type { SeriesOrigin } from '../animate/reconciler.js';
import { computeChartAdjustments } from '../data/adjustments.js';
import { categoryKey } from '../data/category.js';
import type { DataEngineResult, DataRow, InferredAxis } from '../data/types.js';
import { OrdinateError } from '../diagnostics/errors.js';
import { containsPoint } from '../scene/bounds.js';
import { wrapAnchorColumns } from '../scene/point-hit.js';
import {
  createValueFormatter,
  layoutChart,
  resolveAxisFormat,
  resolveAxisTicks,
} from '../layout/layout.js';
import { legendScope } from '../layout/legend.js';
import type { ChartLayout, Padding } from '../layout/types.js';
import type { CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import { createRegistry, type Registry } from '../registry/registry.js';
import { createBandScale } from '../scales/band.js';
import { createLinearScale } from '../scales/linear.js';
import { createTimeScale } from '../scales/time.js';
import type {
  CircleNode,
  CornerRadii,
  GroupNode,
  NodeRef,
  Scene,
  SceneNode,
  SceneStyle,
  TextNode,
} from '../scene/types.js';
import type { TextMeasurer } from '../text/measurer.js';
import { resolveColor, resolveTheme, type ResolvedTheme } from '../theme/theme.js';
import {
  barRadii,
  mapCoord,
  resolveStyleColors,
  round,
  type AnchorColumns,
  type BuiltAxisScale,
  type CompiledInteractionMeta,
  type DatumAnchor,
  type ResolvedSeriesStates,
  type SeriesAnchorColumns,
  type SeriesCompiler,
  type SeriesInteractionMeta,
} from './series-compiler.js';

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

const FONT = 'Inter, system-ui, sans-serif';

const linePath = (x1: number, y1: number, x2: number, y2: number): string =>
  `M ${round(x1)} ${round(y1)} L ${round(x2)} ${round(y2)}`;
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
  return {
    kind: 'text',
    x: round(x),
    y,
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

type AnchorChunk =
  | { readonly kind: 'soa'; readonly cols: SeriesAnchorColumns }
  | { readonly kind: 'arr'; readonly anchors: readonly DatumAnchor[] };

const KIND_CODES: Record<DatumAnchor['kind'], 0 | 1 | 2> = { rect: 0, circle: 1, arc: 2 };

function anchorChunkOverflows(chunk: AnchorChunk, plot: ChartLayout['plot']): boolean {
  if (chunk.kind === 'soa') {
    const { count, xs, ys } = chunk.cols;
    for (let i = 0; i < count; i++) {
      if (!containsPoint(plot, xs[i]!, ys[i]!)) return true;
    }
    return false;
  }
  return chunk.anchors.some((anchor) => !containsPoint(plot, anchor.x, anchor.y));
}

function mergeAnchorChunks(
  chunks: readonly AnchorChunk[],
  plot: ChartLayout['plot'] | undefined,
): readonly DatumAnchor[] {
  if (chunks.length === 0) return [];
  let hasSoa = false;
  for (const ch of chunks) {
    if (ch.kind === 'soa') {
      hasSoa = true;
      break;
    }
  }
  if (!hasSoa) {
    const out: DatumAnchor[] = [];
    for (const ch of chunks) {
      if (ch.kind !== 'arr') continue;
      for (const a of ch.anchors) {
        if (!plot || containsPoint(plot, a.x, a.y)) out.push(a);
      }
    }
    return out;
  }
  if (chunks.length === 1 && chunks[0]!.kind === 'soa' && !plot) {
    const c = chunks[0]!.cols;
    return wrapAnchorColumns({
      count: c.count,
      allCircle: c.kindCode === 1,
      xs: c.xs,
      ys: c.ys,
      values: c.values,
      dataIndices: c.dataIndices,
      seriesIndices: new Uint32Array(c.count),
      kinds: new Uint8Array(c.count).fill(c.kindCode),
      seriesIds: [c.seriesId],
      seriesColors: [c.color],
      ...(c.keys !== undefined && { keys: c.keys }),
    });
  }

  let total = 0;
  let allCircle = true;
  let hasKeys = false;
  let hasColors = false;
  let hasPieTotals = false;
  const seriesIds: string[] = [];
  const seriesColors: string[] = [];
  const seriesIdxMap = new Map<string, number>();
  const regSeries = (id: string, color: string): number => {
    let si = seriesIdxMap.get(id);
    if (si === undefined) {
      si = seriesIds.length;
      seriesIdxMap.set(id, si);
      seriesIds.push(id);
      seriesColors.push(color);
    }
    return si;
  };

  for (const ch of chunks) {
    if (ch.kind === 'soa') {
      const c = ch.cols;
      const si = regSeries(c.seriesId, c.color);
      if (c.color !== seriesColors[si]) hasColors = true;
      if (c.kindCode !== 1) allCircle = false;
      if (c.keys) hasKeys = true;
      if (!plot) {
        total += c.count;
      } else {
        for (let i = 0; i < c.count; i++) {
          if (containsPoint(plot, c.xs[i]!, c.ys[i]!)) total++;
        }
      }
    } else {
      for (const a of ch.anchors) {
        if (plot && !containsPoint(plot, a.x, a.y)) continue;
        const si = regSeries(a.seriesId, a.color);
        if (a.color !== seriesColors[si]) hasColors = true;
        if (a.kind !== 'circle') allCircle = false;
        if (a.key !== a.dataIndex) hasKeys = true;
        if (a.pieTotal !== undefined) hasPieTotals = true;
        total++;
      }
    }
  }

  const xs = new Float64Array(total);
  const ys = new Float64Array(total);
  const values = new Float64Array(total);
  const dataIndices = new Int32Array(total);
  const seriesIndices = new Uint32Array(total);
  const kinds = new Uint8Array(total);
  const colors = hasColors ? new Array<string | undefined>(total) : undefined;
  const keys = hasKeys ? new Array<Key | undefined>(total) : undefined;
  const pieTotals = hasPieTotals ? new Float64Array(total).fill(Number.NaN) : undefined;

  let offset = 0;
  for (const ch of chunks) {
    if (ch.kind === 'soa') {
      const c = ch.cols;
      const si = seriesIdxMap.get(c.seriesId)!;
      const diffColor = colors && c.color !== seriesColors[si];
      if (!plot) {
        xs.set(c.xs, offset);
        ys.set(c.ys, offset);
        values.set(c.values, offset);
        dataIndices.set(c.dataIndices, offset);
        seriesIndices.fill(si, offset, offset + c.count);
        kinds.fill(c.kindCode, offset, offset + c.count);
        if (diffColor) colors.fill(c.color, offset, offset + c.count);
        if (keys && c.keys) {
          for (let i = 0; i < c.count; i++) keys[offset + i] = c.keys[i];
        }
        offset += c.count;
      } else {
        for (let i = 0; i < c.count; i++) {
          const x = c.xs[i]!;
          const y = c.ys[i]!;
          if (!containsPoint(plot, x, y)) continue;
          xs[offset] = x;
          ys[offset] = y;
          values[offset] = c.values[i]!;
          dataIndices[offset] = c.dataIndices[i]!;
          seriesIndices[offset] = si;
          kinds[offset] = c.kindCode;
          if (diffColor) colors[offset] = c.color;
          if (keys && c.keys) keys[offset] = c.keys[i];
          offset++;
        }
      }
    } else {
      for (const a of ch.anchors) {
        if (plot && !containsPoint(plot, a.x, a.y)) continue;
        const si = seriesIdxMap.get(a.seriesId)!;
        xs[offset] = a.x;
        ys[offset] = a.y;
        values[offset] = a.value ?? Number.NaN;
        dataIndices[offset] = a.dataIndex;
        seriesIndices[offset] = si;
        kinds[offset] = KIND_CODES[a.kind];
        if (colors && a.color !== seriesColors[si]) colors[offset] = a.color;
        if (keys && a.key !== a.dataIndex) keys[offset] = a.key;
        if (pieTotals && a.pieTotal !== undefined) pieTotals[offset] = a.pieTotal;
        offset++;
      }
    }
  }

  const cols: AnchorColumns = {
    count: total,
    allCircle,
    xs,
    ys,
    values,
    dataIndices,
    seriesIndices,
    kinds,
    seriesIds,
    seriesColors,
    ...(colors !== undefined && { colors }),
    ...(keys !== undefined && { keys }),
    ...(pieTotals !== undefined && { pieTotals }),
  };
  return wrapAnchorColumns(cols);
}

/** Stable key identifying a single compiled data mark for transient interaction states. */
export const markStateKey = (seriesId: string, dataIndex: number): string =>
  `${seriesId}:${dataIndex}`;

/** Transient pointer/selection state applied via `series[].states` overrides during compilation. */
export interface CompileInteractionState {
  readonly hovered?: { readonly seriesId: string; readonly dataIndex: number } | null;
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
}

export interface CompiledScene {
  readonly scene: Scene;
  readonly layout: ChartLayout;
  readonly theme: ResolvedTheme;
  readonly origins: ReadonlyMap<string, SeriesOrigin>;
  readonly interactionMeta: CompiledInteractionMeta;
  readonly anchors: readonly DatumAnchor[];
  readonly axisFormats: ReadonlyMap<string, Format | undefined>;
}

/**
 * Pure, DOM-free Scene IR compiler decoupled from concrete built-in series implementations.
 * Dispatches every series type through `config.registry` so `@caelushq/ordinate/core` can
 * tree-shake unregistered chart types cleanly.
 */
export function compileSceneCore(
  options: CanonicalOptions,
  data: DataEngineResult,
  config: CompileSceneConfig,
): CompiledScene {
  const theme = resolveTheme(options.theme, options.palette, config.registry);
  const tickCount = config.targetTicks ?? 5;
  const layout =
    config.layout ??
    layoutChart(options, data, {
      width: config.width,
      height: config.height,
      measurer: config.measurer,
      targetTicks: tickCount,
      ...(config.padding !== undefined && { padding: config.padding }),
    });
  const { plot } = layout;
  const textColor = theme.tokens['text'] ?? '#334155';
  const borderColor = theme.tokens['border'] ?? '#e2e8f0';

  const nodes: SceneNode[] = [];
  const origins = new Map<string, SeriesOrigin>();
  const seriesMeta = new Map<string, SeriesInteractionMeta>();
  const anchorChunks: AnchorChunk[] = [];
  const baselineOffsets = new Map<string, number>();
  const baselineOffset = (size: number, weight?: number | string): number => {
    const key = `${weight ?? 400}:${size}`;
    let offset = baselineOffsets.get(key);
    if (offset === undefined) {
      const metrics = config.measurer.measure('H', {
        family: FONT,
        size,
        ...(weight !== undefined && { weight }),
      });
      offset =
        metrics.ascent !== undefined && metrics.ascent > 0 ? metrics.ascent / 2 : size * 0.35;
      baselineOffsets.set(key, offset);
    }
    return offset;
  };
  const centeredBaselineY = (centerY: number, size: number, weight?: number | string): number =>
    round(centerY + baselineOffset(size, weight));

  // 1. Title & Subtitle
  for (const item of [layout.title, layout.subtitle]) {
    if (!item) continue;
    const isTitle = item === layout.title;
    const size = isTitle ? 16 : 12;
    const weight = isTitle ? 600 : undefined;
    nodes.push(
      textNode(
        item.x,
        centeredBaselineY(item.y, size, weight),
        item.text,
        ALIGN_TO_ANCHOR[item.align],
        size,
        isTitle ? textColor : theme.mutedText,
        weight,
      ),
    );
  }

  // 2. Build scales for all inferred cartesian axes
  const reuseLayoutAxes = layout.targetTicks === tickCount && layout.resolvedAxes !== undefined;
  const scales = new Map<string, BuiltAxisScale>();
  const buildAxisScale = (id: string, inferred: InferredAxis): BuiltAxisScale => {
    const axisLayout = layout.axes.get(id);
    const pos = axisLayout?.position ?? (id.startsWith('x') ? 'bottom' : 'left');
    const isHoriz = pos === 'top' || pos === 'bottom';
    const range: readonly [number, number] = isHoriz
      ? [plot.x, plot.x + plot.width]
      : [plot.y + plot.height, plot.y];

    if (inferred.type === 'log') {
      throw new OrdinateError('unsupported', 'Log scale is not yet implemented', {
        path: `axes.${id}.type`,
      });
    }
    const cfg = options.axes[id];
    const pre = reuseLayoutAxes ? layout.resolvedAxes?.get(id) : undefined;
    const resolved = pre?.ticks ?? resolveAxisTicks(inferred, cfg, tickCount);
    const format = pre ? pre.format : resolveAxisFormat(resolved, cfg?.format, options.locale);
    if (resolved.kind === 'category') {
      const bandRange: readonly [number, number] = isHoriz
        ? [plot.x, plot.x + plot.width]
        : [plot.y, plot.y + plot.height];
      const scale = createBandScale(resolved.ticks, bandRange, {
        paddingInner: 0.28,
        paddingOuter: 0.14,
      });
      return { kind: 'band', scale, ticks: scale.domain, format };
    }
    if (resolved.kind === 'time') {
      const scale = createTimeScale(resolved.domain, range);
      return { kind: 'time', scale, ticks: resolved.ticks, format };
    }
    const scale = createLinearScale(resolved.domain, range);
    return { kind: 'linear', scale, ticks: resolved.ticks, format };
  };

  for (const [id, inferred] of data.axes) {
    scales.set(id, buildAxisScale(id, inferred));
  }
  const axisFormats: ReadonlyMap<string, Format | undefined> =
    reuseLayoutAxes && layout.axisFormats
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
      const isHoriz = pos === 'top' || pos === 'bottom';
      const showGrid = cfg?.grid === undefined ? id === 'y' : cfg.grid !== false;
      const customGridStyle =
        typeof cfg?.grid === 'object' && cfg.grid.style
          ? resolveStyleColors(cfg.grid.style, theme, `axes.${id}.grid.style`)
          : {};
      const gridStyle: SceneStyle = { stroke: borderColor, strokeWidth: 1, ...customGridStyle };

      // Use the measured maximum extent and actual band step, not the category count
      // alone. Keep the first label; later labels follow a uniform, nonoverlapping stride.
      const stride =
        built.kind === 'band'
          ? Math.ceil(
              ((isHoriz ? axisLayout.maxLabelWidth : axisLayout.maxLabelHeight) + 4) /
                built.scale.step,
            )
          : 1;
      const cachedLabels = reuseLayoutAxes ? layout.resolvedAxes?.get(id)?.labels : undefined;
      let tickIndex = 0;
      let nextLabel = 0;
      for (let i = 0; i < built.ticks.length; i++) {
        const tick = built.ticks[i]!;
        const coord = mapCoord(built, tick);
        if (coord === undefined) continue;
        const label = cachedLabels?.[i] ?? formatTick(tick, built.format);
        if (showGrid) {
          gridNodes.push({
            kind: 'path',
            d: crossPlot(plot, isHoriz, coord),
            style: gridStyle,
          });
        }
        if (tickIndex++ % stride) continue;
        if (isHoriz && options.zoom.axes?.includes(id)) {
          const half = axisLayout.maxLabelWidth / 2;
          if (coord - half < nextLabel || coord + half > config.width) continue;
          nextLabel = coord + half + 6;
        }
        axisNodes.push(
          textNode(
            isHoriz ? coord : pos === 'left' ? plot.x - 8 : plot.x + plot.width + 8,
            centeredBaselineY(
              isHoriz ? (pos === 'bottom' ? plot.y + plot.height + 12 : plot.y - 12) : coord,
              11,
            ),
            label,
            isHoriz ? 'middle' : pos === 'left' ? 'end' : 'start',
            11,
            theme.mutedText,
          ),
        );
      }

      const edge = isHoriz
        ? pos === 'bottom'
          ? plot.y + plot.height
          : plot.y
        : pos === 'left'
          ? plot.x
          : plot.x + plot.width;
      const lineD = crossPlot(plot, !isHoriz, edge);
      axisNodes.push({ kind: 'path', d: lineD, style: { stroke: borderColor, strokeWidth: 1 } });

      if (cfg?.title && axisLayout.titlePos) {
        const rotation = axisLayout.titlePos.rotated
          ? pos === 'left'
            ? -Math.PI / 2
            : Math.PI / 2
          : 0;
        const offset = baselineOffset(12, 500);
        axisNodes.push(
          textNode(
            axisLayout.titlePos.x - offset * Math.sin(rotation),
            round(axisLayout.titlePos.y + offset * Math.cos(rotation)),
            cfg.title,
            'middle',
            12,
            theme.mutedText,
            500,
            rotation,
          ),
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
      const isHoriz = axisLayout.position === 'top' || axisLayout.position === 'bottom';
      if (
        options.zoom.axes?.includes(ann.axis) &&
        (isHoriz
          ? coord < plot.x || coord > plot.x + plot.width
          : coord < plot.y || coord > plot.y + plot.height)
      )
        continue;
      const d = crossPlot(plot, isHoriz, coord);
      nodes.push({
        kind: 'path',
        id: `annotation-${ann.id}`,
        d,
        style: { stroke: theme.mutedText, strokeWidth: 1.5, lineDash: [4, 4] },
      });
      if (ann.label) {
        nodes.push(
          textNode(
            isHoriz ? coord + 4 : plot.x + plot.width - 4,
            centeredBaselineY(isHoriz ? plot.y + 10 : coord - 8, 11),
            ann.label,
            isHoriz ? 'start' : 'end',
            11,
            theme.mutedText,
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
    const resolveStates = (s: NormalizedSeries, idx: number): ResolvedSeriesStates => {
      const out: { -readonly [K in keyof ResolvedSeriesStates]: ResolvedSeriesStates[K] } = {};
      for (const key of ['hover', 'selected', 'dimmed'] as const) {
        const style = s.states?.[key];
        if (!style) continue;
        out[key] = resolveStyleColors(style, theme, `series[${idx}].states.${key}`);
        if ('borderRadius' in style && style.borderRadius !== undefined) {
          out[`${key}Radius`] = style.borderRadius;
        }
      }
      return out;
    };

    const registry = config.registry ?? createRegistry();

    const stackContext = { series: options.series, tables: data.tables, samples: new Map() };
    options.series.forEach((s: NormalizedSeries, seriesIdx: number) => {
      const baseColor = s.color
        ? resolveColor(s.color, theme.tokens, `series[${seriesIdx}].color`)
        : paletteColor(seriesIdx);
      if (!sliceLegend) {
        colorByLegendId.set(s.id, baseColor);
        seriesColorByLabelOrIndex.set(s.name ?? s.id, baseColor);
        seriesColorByLabelOrIndex.set(seriesIdx, baseColor);
      }
      const table = data.tables.get(s.id);
      if (!table || table.rawData.length === 0) return;
      const states = resolveStates(s, seriesIdx);
      const nodeRef = (i: number): NodeRef =>
        table.keyed
          ? { seriesId: s.id, dataIndex: i, key: table.keys[i]! }
          : { seriesId: s.id, dataIndex: i };

      const compiler = registry.require<SeriesCompiler>('series', s.type);
      const isPie = s.spec.type === 'pie';
      const hiddenItems = isPie ? hiddenSlices : hidden;
      const result = compiler.compile({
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
        nodeRef,
        encodeColor: encodeColorFor,
        paletteColor,
        adjustments,
        stackContext,
        ...(config.fullResolution !== undefined && { fullResolution: config.fullResolution }),
      });

      if (result.origin) origins.set(s.id, result.origin);
      if (result.meta) seriesMeta.set(s.id, result.meta);
      const chunk: AnchorChunk = result.anchorCols
        ? { kind: 'soa', cols: result.anchorCols }
        : { kind: 'arr', anchors: result.anchors };
      if (chunk.kind === 'soa' ? chunk.cols.count > 0 : chunk.anchors.length > 0) {
        anchorChunks.push(chunk);
      }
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
          bounded &&
          ((s.spec.type === 'line' &&
            (typeof s.spec.smooth === 'number' || (s.area?.enabled && s.spec.stack))) ||
            anchorChunkOverflows(chunk, plot) ||
            result.nodes.some((node) => rectangleOverflowsPlot(node, plot)));
        nodes.push({
          kind: 'group',
          id: `series-${s.id}`,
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
        const isHidden = hiddenItems?.has(itemId) === true;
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
            y: round(item.y + (item.height - 10) / 2),
            width: 10,
            height: 10,
            radius: 3,
            style: { fill: swatchColor },
          },
          textNode(item.x + 16, centeredBaselineY(cy, 12), item.label, 'start', 12, textColor),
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
  }

  const baseScene: Scene = {
    width: config.width,
    height: config.height,
    background: theme.background,
    root: { kind: 'group', children: nodes },
  };
  const anchors = mergeAnchorChunks(anchorChunks, options.zoom.enabled ? plot : undefined);
  const interactionMeta: CompiledInteractionMeta = { textColor, series: seriesMeta };
  const scene = applyInteractionStates(baseScene, interactionMeta, config.interaction);
  return { scene, layout, theme, origins, interactionMeta, anchors, axisFormats };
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
  const merge = (style: SceneStyle, state: SceneStyle) =>
    marker ? mergePointStyle(style, state) : { ...style, ...state };
  if (!isHovered && !isSelected) {
    if (states.dimmed)
      return marker ? mergePointStyle(base, states.dimmed, false) : { ...base, ...states.dimmed };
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
  const selectedSet = interaction?.selected;
  const hasSelection = (selectedSet?.size ?? 0) > 0;
  if (hoveredRef === null && !hasSelection) return baseScene;

  let rootChanged = false;
  const nextRootChildren = baseScene.root.children.map((topNode) => {
    if (topNode.kind !== 'group' || !topNode.id?.startsWith('series-')) return topNode;
    const seriesId = topNode.id.slice(7);
    const sMeta = meta.series.get(seriesId);
    if (!sMeta) return topNode;

    const { states } = sMeta;
    const seriesHovered = hoveredRef?.seriesId === seriesId;
    const prefix = `${seriesId}:`;
    const selectedIndices: number[] = [];
    if (selectedSet) {
      for (const k of selectedSet) {
        if (k.startsWith(prefix)) selectedIndices.push(Number(k.slice(prefix.length)));
      }
    }
    const seriesSelected = selectedIndices.length > 0;

    if (!hasSelection && !seriesHovered && !states.dimmed) return topNode;

    let groupChanged = false;
    const point = (child: CircleNode): CircleNode => {
      const i = child.ref!.dataIndex;
      const hovered = seriesHovered && hoveredRef!.dataIndex === i;
      const selected = selectedSet?.has(markStateKey(seriesId, i)) === true;
      const base = child.style ?? {};
      const style = applyMarkStateStyle(
        base,
        states,
        meta.textColor,
        hasSelection,
        hovered,
        selected,
        sMeta.type === 'line' || sMeta.type === 'radar' ? 'marker' : 'mark',
      );
      const r = child.r + (selected ? 1.5 : hovered && states.hover ? 1 : 0);
      if (style === base && r === child.r) return child;
      groupChanged = true;
      return { ...child, r, style };
    };
    const nextChildren = topNode.children.map((child): SceneNode => {
      if (child.kind === 'circle' && child.ref) return point(child);
      if (sMeta.type === 'line' || sMeta.type === 'radar') {
        if (child.kind === 'path' && child.id?.startsWith('area-')) {
          if (seriesHovered || seriesSelected) return child;
          const baseOp = sMeta.baseAreaOpacity ?? child.style?.opacity ?? 0.15;
          const nextOp =
            states.dimmed?.opacity !== undefined
              ? round(baseOp * states.dimmed.opacity)
              : hasSelection
                ? round(baseOp * DEFAULT_DIMMED_OPACITY)
                : undefined;
          if (nextOp === undefined || nextOp === child.style?.opacity) return child;
          groupChanged = true;
          return { ...child, style: { ...child.style, opacity: nextOp } };
        }
        if (child.kind === 'path' && child.id?.startsWith('line-')) {
          const baseStyle = child.style ?? {};
          const nextStyle = applyMarkStateStyle(
            baseStyle,
            states,
            meta.textColor,
            hasSelection,
            seriesHovered,
            seriesSelected,
            'stroke',
          );
          if (nextStyle === baseStyle) return child;
          groupChanged = true;
          return { ...child, style: nextStyle };
        }
        return child;
      }

      if (!child.ref || (child.kind !== 'rect' && child.kind !== 'arc')) return child;
      const isHovered = seriesHovered && hoveredRef!.dataIndex === child.ref.dataIndex;
      const isSelected = selectedSet?.has(markStateKey(seriesId, child.ref.dataIndex)) === true;
      const baseStyle = child.style ?? {};
      const nextStyle = applyMarkStateStyle(
        baseStyle,
        states,
        meta.textColor,
        hasSelection,
        isHovered,
        isSelected,
      );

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
        const nextRadius = radiusChanged ? barRadii(mask, activeRadius) : child.radius;
        groupChanged = true;
        if (nextRadius === undefined) {
          const rest = { ...child, style: nextStyle };
          delete (rest as { radius?: CornerRadii }).radius;
          return rest;
        }
        return { ...child, radius: nextRadius, style: nextStyle };
      }

      const cornerRadius = activeRadius ?? child.cornerRadius;
      if (nextStyle === baseStyle && cornerRadius === child.cornerRadius) return child;
      groupChanged = true;
      return { ...child, ...(cornerRadius !== undefined && { cornerRadius }), style: nextStyle };
    });

    let outChildren = nextChildren;
    // Synthesized points have target coordinates, not interpolated geometry. Restore them only
    // on the settled frame; selection itself remains intact throughout the transition.
    if (
      !interaction?.animated &&
      sMeta.type === 'line' &&
      sMeta.markerlessAnchors &&
      (seriesHovered || seriesSelected)
    ) {
      const active = new Set(
        seriesHovered ? [hoveredRef!.dataIndex, ...selectedIndices] : selectedIndices,
      );
      const extras: SceneNode[] = [];
      for (const di of active) {
        const anchor = sMeta.markerlessAnchors.get(di);
        if (anchor)
          extras.push(
            point({
              kind: 'circle',
              id: `active-marker-${di}`,
              cx: anchor.x,
              cy: anchor.y,
              r: 3.5,
              style: {
                fill: sMeta.baseLineStroke ?? meta.textColor,
                stroke: sMeta.backgroundColor ?? '#ffffff',
                strokeWidth: 1.5,
              },
              ref: { seriesId, dataIndex: di },
            }),
          );
      }
      if (extras.length) {
        outChildren = [...nextChildren, ...extras];
        groupChanged = true;
      }
    }

    if (!groupChanged) return topNode;
    rootChanged = true;
    return { ...(topNode as GroupNode), children: outChildren };
  });

  if (!rootChanged) return baseScene;
  return { ...baseScene, root: { ...baseScene.root, children: nextRootChildren } };
}
