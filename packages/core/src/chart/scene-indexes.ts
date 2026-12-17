// Array and scene-only adapters for /internal. Chart passes columns directly.
import type { Format } from '../api/ordinate-api.js';
import { mergeAnchorChunks, materializeAnchor } from '../compile/anchors.js';
import type { AnchorColumns, DatumAnchor } from '../compile/series-compiler.js';
import type { DataEngineResult } from '../data/types.js';
import { resolveAxisFormatMap } from '../layout/layout.js';
import type { ChartLayout } from '../layout/types.js';
import type { CanonicalOptions } from '../normalize/types.js';
import { indexPoints, type PointGeometry } from '../scene/point-hit.js';
import type { ArcNode, CircleNode, NodeRef, RectNode, Scene, SceneNode } from '../scene/types.js';
import type { ResolvedTheme } from '../theme/theme.js';
import { indexAria, type AriaDataItem, type AriaIndex } from './a11y.js';
import { valueReader } from './mark-utils.js';
import { indexTooltip, type TooltipGeometry } from './tooltip.js';

const columns = new WeakMap<readonly DatumAnchor[], AnchorColumns>();

/** Keep array access for internal consumers without allocating every point or ARIA item. */
function makeLazyArrayView<T>(length: number, read: (index: number) => T): readonly T[] {
  const indexOf = (prop: PropertyKey) => {
    const i = typeof prop === 'string' ? +prop : -1;
    return Number.isInteger(i) && i >= 0 && i < length && String(i) === prop ? i : -1;
  };
  return new Proxy<T[]>([], {
    get(target, prop, receiver) {
      if (prop === 'length') return length;
      if (prop === Symbol.iterator)
        return function* () {
          for (let i = 0; i < length; i++) yield read(i);
        };
      const i = indexOf(prop);
      return i < 0 ? Reflect.get(target, prop, receiver) : read(i);
    },
    has: (target, prop) => indexOf(prop) >= 0 || Reflect.has(target, prop),
    ownKeys: () =>
      Array.from({ length: length + 1 }, (_, i) => (i === length ? 'length' : String(i))),
    getOwnPropertyDescriptor(target, prop) {
      if (prop === 'length') return { value: length, writable: true };
      const i = indexOf(prop);
      return i < 0
        ? Reflect.getOwnPropertyDescriptor(target, prop)
        : { enumerable: true, configurable: true, get: () => read(i) };
    },
  });
}

/** Ordinary arrays also enter here for scene-only and hand-built internal fixtures. */
function getAnchorCols(anchors: readonly DatumAnchor[]): AnchorColumns {
  return columns.get(anchors) ?? mergeAnchorChunks([anchors]);
}

export function anchorView(cols: AnchorColumns): readonly DatumAnchor[] {
  const view = makeLazyArrayView(cols.count, (i) => materializeAnchor(cols, i));
  columns.set(view, cols);
  return view;
}

/** Visit only referenced datum marks, in scene traversal order. */
function visitDatumMarks(
  node: SceneNode,
  visit: (node: RectNode | CircleNode | ArcNode, ref: NodeRef, x: number, y: number) => void,
): void {
  if (node.kind === 'group') {
    for (const child of node.children) visitDatumMarks(child, visit);
  } else if (node.ref && (node.kind === 'rect' || node.kind === 'circle' || node.kind === 'arc')) {
    if (node.kind === 'rect')
      visit(node, node.ref, node.x + node.width / 2, node.y + node.height / 2);
    else visit(node, node.ref, node.cx, node.cy);
  }
}

function collectSceneAnchors(
  scene: Scene,
  options: CanonicalOptions,
  data: DataEngineResult,
  theme?: ResolvedTheme,
): readonly DatumAnchor[] {
  const seriesMeta = new Map(
    options.series.map((series, order) => {
      const table = data.tables.get(series.id);
      const valueAt = table && valueReader(series, table);
      return [series.id, { series, order, table, valueAt }];
    }),
  );
  const pieTotals = new Map<string, number>();
  const collected: Array<Omit<DatumAnchor, 'pieTotal'> & { pieTotal?: number }> = [];
  visitDatumMarks(scene.root, (node, ref, x, y) => {
    const { seriesId, dataIndex } = ref;
    const meta = seriesMeta.get(seriesId);
    if (!meta?.table || !meta.valueAt || dataIndex < 0 || dataIndex >= meta.table.rawData.length)
      return;
    const { series, order, table } = meta;
    const isPie = series.spec.type === 'pie';
    const value = meta.valueAt(dataIndex);
    if (node.kind === 'arc' && isPie && value !== null && value > 0) {
      if (!theme) {
        const mid = (node.startAngle + node.endAngle) / 2;
        const r = (node.innerRadius + node.outerRadius) / 2;
        x += r * Math.sin(mid);
        y -= r * Math.cos(mid);
      }
      pieTotals.set(seriesId, (pieTotals.get(seriesId) ?? 0) + value);
    }
    collected.push({
      seriesId,
      dataIndex,
      key: table.keyed ? table.keys[dataIndex]! : dataIndex,
      x,
      y,
      color:
        node.style?.fill ??
        theme?.palette[(isPie ? dataIndex : order) % theme.palette.length] ??
        '',
      kind: node.kind,
      value,
      ...(isPie && { pieTotal: 0 }),
    });
  });
  for (const a of collected) {
    if (a.pieTotal !== undefined) a.pieTotal = pieTotals.get(a.seriesId) ?? 0;
  }
  return collected;
}

export interface PointHitIndex extends PointGeometry {
  readonly points: readonly DatumAnchor[];
}

export function createPointHitIndex(anchors: readonly DatumAnchor[], scene?: Scene): PointHitIndex {
  const columns = getAnchorCols(anchors);
  const index = indexPoints(columns, scene);
  // Keep private value and style columns out of the /internal index.
  if (index === columns) {
    const { count, xs, ys, dataIndices, seriesIds, seriesIndices, ordered } = columns;
    return {
      count,
      xs,
      ys,
      dataIndices,
      seriesIds,
      ...(seriesIndices && { seriesIndices }),
      ...(ordered && { ordered }),
      points: anchors,
    };
  }
  const { kept } = index;
  return {
    ...index,
    points: kept ? makeLazyArrayView(index.count, (i) => anchors[kept[i]!]!) : anchors,
  };
}

export interface TooltipIndex extends TooltipGeometry {
  readonly anchors: readonly DatumAnchor[];
}

/** Pre-indexes full-resolution `DatumAnchor` entries (or fallback scene nodes) for fast tooltip lookup. */
export function buildTooltipIndex(
  scene: Scene,
  options: CanonicalOptions,
  data: DataEngineResult,
  layout: ChartLayout,
  theme: ResolvedTheme,
  anchors?: readonly DatumAnchor[],
  pointHitIndex?: PointHitIndex,
  previousGeometry?: TooltipIndex | null,
  axisFormats?: ReadonlyMap<string, Format | undefined>,
): TooltipIndex {
  const sourceAnchors = options.tooltip.enabled
    ? (anchors ?? collectSceneAnchors(scene, options, data, theme))
    : [];
  const resolvedFormats =
    sourceAnchors.length > 0
      ? (axisFormats ?? layout.axisFormats ?? resolveAxisFormatMap(options, data))
      : undefined;

  const cols = getAnchorCols(sourceAnchors);
  const index = indexTooltip(
    scene,
    options,
    data,
    layout,
    theme,
    cols,
    pointHitIndex ?? indexPoints(cols, scene),
    previousGeometry,
    resolvedFormats,
  );
  return { ...index, anchors: sourceAnchors };
}

export interface AriaModel extends AriaIndex {
  readonly items: readonly AriaDataItem[];
}

/**
 * Pure, DOM-free accessibility descriptor builder. Produces semantic label/description,
 * ordered keyboard-navigable datum descriptors, and an optional tabular `dataTable`.
 */
export function buildAriaModel(
  scene: Scene,
  options: CanonicalOptions,
  data: DataEngineResult,
  hidden?: ReadonlySet<string>,
  anchors?: readonly DatumAnchor[],
  hiddenSlices = hidden,
  axisFormats?: ReadonlyMap<string, Format | undefined>,
): AriaModel {
  const cols = getAnchorCols(
    anchors ?? (options.aria.enabled ? collectSceneAnchors(scene, options, data) : []),
  );
  const model = indexAria(
    options,
    data,
    hidden,
    cols,
    hiddenSlices,
    axisFormats ?? resolveAxisFormatMap(options, data),
  );
  return { ...model, items: makeLazyArrayView(model.count, (i) => model.itemAt(i)!) };
}
