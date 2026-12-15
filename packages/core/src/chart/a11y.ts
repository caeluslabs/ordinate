import type { Format, Key } from '../api/ordinate-api.js';
import type { DatumAnchor } from '../compile/series-compiler.js';
import type { DataEngineResult } from '../data/types.js';
import { createValueFormatter, pieLegendId, resolveAxisFormatMap } from '../layout/layout.js';
import type { CanonicalOptions } from '../normalize/types.js';
import { getAnchorCols, makeLazyArrayView } from '../scene/point-hit.js';
import type { Scene, SceneNode } from '../scene/types.js';
import {
  channels,
  datumValue,
  percentLabel,
  seriesLabel,
  sizeLabel,
  visitDatumMarks,
} from './mark-utils.js';

export interface AriaDataItem {
  readonly seriesId: string;
  readonly dataIndex: number;
  readonly key: Key;
  readonly x: number;
  readonly y: number;
  readonly announcement: string;
}

class IndexedAriaItem implements AriaDataItem {
  constructor(
    readonly seriesId: string,
    readonly dataIndex: number,
    readonly key: Key,
    readonly x: number,
    readonly y: number,
    private readonly content: string | ((index: number) => string),
  ) {}

  get announcement(): string {
    return typeof this.content === 'string' ? this.content : this.content(this.dataIndex);
  }
}

export interface AriaDataTable {
  readonly caption: string;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** Renderer-agnostic ARIA state applied to the container element by `HostEnvironment`. */
export interface AriaHostState {
  readonly role: 'img' | 'region';
  readonly roleDescription: string;
  readonly label: string;
  readonly description: string;
  readonly focusable: boolean;
  readonly announcement: string;
  readonly dataTable?: AriaDataTable;
}

export interface AriaModel {
  readonly enabled: boolean;
  readonly keyboard: boolean;
  readonly label: string;
  readonly description: string;
  readonly items: readonly AriaDataItem[];
  readonly dataTable?: AriaDataTable;
}

const PREVIEW_LIMIT = 8;

function chartKindLabel(options: CanonicalOptions): string {
  const t = options.series[0]?.type;
  return t && options.series.every((s) => s.type === t)
    ? `${t[0]!.toUpperCase()}${t.slice(1)} chart`
    : 'Combo chart';
}

function indexAnchors(
  root: SceneNode,
  anchors?: readonly DatumAnchor[],
): Map<string, ({ readonly x: number; readonly y: number } | undefined)[]> {
  const map = new Map<string, ({ readonly x: number; readonly y: number } | undefined)[]>();
  let lastSid = '';
  let lastArr: ({ readonly x: number; readonly y: number } | undefined)[] = [];
  const put = (sid: string, di: number, pt: { readonly x: number; readonly y: number }) => {
    if (sid !== lastSid) {
      lastSid = sid;
      lastArr = map.get(sid) ?? [];
      if (!map.has(sid)) map.set(sid, lastArr);
    }
    lastArr[di] = pt;
  };
  if (anchors) {
    for (const a of anchors) put(a.seriesId, a.dataIndex, a);
    return map;
  }
  visitDatumMarks(root, (node, ref, x, y) => {
    if (node.kind === 'arc') {
      const mid = (node.startAngle + node.endAngle) / 2;
      const r = (node.innerRadius + node.outerRadius) / 2;
      x += r * Math.sin(mid);
      y -= r * Math.cos(mid);
    }
    put(ref.seriesId, ref.dataIndex, { x, y });
  });
  return map;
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
  if (!options.aria.enabled) {
    return { enabled: false, keyboard: false, label: '', description: '', items: [] };
  }

  const kind = chartKindLabel(options);
  const label = options.title
    ? options.subtitle
      ? `${options.title.text} — ${options.subtitle.text}`
      : options.title.text
    : kind;

  const anchorCols = anchors ? getAnchorCols(anchors) : undefined;
  let anchorMap:
    Map<string, ({ readonly x: number; readonly y: number } | undefined)[]> | undefined;
  let soaBySeriesId: Map<string, Int32Array> | undefined;
  if (anchorCols) {
    soaBySeriesId = new Map<string, Int32Array>();
    const refBySi = anchorCols.seriesIds.map((sid) => {
      const tbl = data.tables.get(sid);
      const arr = tbl ? new Int32Array(tbl.rawData.length).fill(-1) : undefined;
      if (arr) soaBySeriesId!.set(sid, arr);
      return arr;
    });
    const { seriesIndices, dataIndices } = anchorCols;
    for (let ai = 0; ai < anchorCols.count; ai++) {
      const arr = refBySi[seriesIndices[ai]!];
      const di = dataIndices[ai]!;
      if (arr && di >= 0 && di < arr.length) arr[di] = ai;
    }
  } else {
    anchorMap = indexAnchors(scene.root, anchors);
  }
  const resolvedFormats = axisFormats ?? resolveAxisFormatMap(options, data);
  const formatValue = createValueFormatter(options.locale);
  const multiSeries = options.series.length > 1;
  const needTable = options.aria.dataTable;
  const tableRows: string[][] = [];

  const itemXs = anchorCols ? new Float64Array(anchorCols.count) : ([] as number[]);
  const itemYs = anchorCols ? new Float64Array(anchorCols.count) : ([] as number[]);
  const itemDIs = anchorCols ? new Int32Array(anchorCols.count) : ([] as number[]);
  const itemSIs = anchorCols ? new Uint32Array(anchorCols.count) : ([] as number[]);
  let itemCount = 0;
  const handlers: Array<{
    readonly seriesId: string;
    readonly keyAt: (i: number) => Key;
    readonly announce: (i: number) => string;
  }> = [];

  let visibleSeriesCount = 0;

  for (const s of options.series) {
    const table = data.tables.get(s.id);
    if (!table) continue;
    const len = table.rawData.length;
    const keyAt = table.keyed ? (i: number) => table.keys[i]! : (i: number) => i;
    const sLabel = seriesLabel(s);
    const prefix = multiSeries && sLabel ? `${sLabel}, ` : '';

    const { spec } = s;
    const pie = spec.type === 'pie';
    if (!pie && hidden?.has(s.id)) continue;
    const visible = (i: number) => !pie || !hiddenSlices?.has(pieLegendId(s.id, keyAt(i)));
    let total = 0;
    if (pie) {
      for (let i = 0; i < len; i++) {
        if (visible(i)) total += datumValue(spec, table.rows[i]!) ?? 0;
      }
      if (total <= 0) continue;
    }

    const { cat, val } = channels(spec);
    const catField = pie ? spec.encode.name : spec.encode[cat];
    const valField = pie
      ? spec.encode.value
      : spec.type === 'heatmap'
        ? spec.encode.color
        : spec.encode[val];
    const rows = table.col ? undefined : table.rows;
    const getCat = table.col ? table.col(catField) : (i: number) => rows![i]?.[catField];
    const getVal = table.col ? table.col(valField) : (i: number) => rows![i]?.[valField];
    const sizeField = s.size?.field;
    const catFmt = resolvedFormats.get(s.axis?.[cat] ?? '');
    const valFmt = resolvedFormats.get(s.axis?.[val] ?? '');
    const before = itemCount;

    const texts = (i: number) => {
      if (pie) {
        const row = table.rows[i]!;
        const value = datumValue(spec, row);
        const text = value === null ? '—' : formatValue(value, valFmt);
        return [String(row[catField] ?? keyAt(i)), text, percentLabel(value ?? 0, total)];
      }
      const rawV = getVal(i);
      const value = typeof rawV === 'number' && Number.isFinite(rawV) ? rawV : null;
      const text = value === null ? '—' : formatValue(value, valFmt);
      const extra = sizeField ? sizeLabel(sizeField, table.rows[i]!, formatValue) : '';
      return [formatValue(getCat(i), catFmt), text + extra];
    };
    const announce = (i: number, cells = texts(i)) =>
      `${prefix}${cells[0]}: ${cells[1]}${pie ? ` (${cells[2]})` : ''}`;

    const handlerIdx = handlers.length;
    handlers.push({ seriesId: s.id, keyAt, announce });

    const soaRefs = soaBySeriesId?.get(s.id);
    if (anchorCols && soaRefs) {
      const { xs, ys } = anchorCols;
      for (let i = 0; i < len; i++) {
        const ai = soaRefs[i]!;
        if (ai < 0 || !visible(i) || (pie && !datumValue(spec, table.rows[i]!))) continue;
        if (needTable) {
          const cells = texts(i);
          tableRows.push(multiSeries ? [sLabel || s.id, ...cells] : cells);
        }
        itemXs[itemCount] = xs[ai]!;
        itemYs[itemCount] = ys[ai]!;
        itemDIs[itemCount] = i;
        itemSIs[itemCount] = handlerIdx;
        itemCount++;
      }
    } else if (anchorMap) {
      const seriesAnchors = anchorMap.get(s.id);
      if (!seriesAnchors) continue;
      for (let i = 0; i < len; i++) {
        const a = seriesAnchors[i];
        if (!a || !visible(i) || (pie && !datumValue(spec, table.rows[i]!))) continue;
        if (needTable) {
          const cells = texts(i);
          tableRows.push(multiSeries ? [sLabel || s.id, ...cells] : cells);
        }
        itemXs[itemCount] = a.x;
        itemYs[itemCount] = a.y;
        itemDIs[itemCount] = i;
        itemSIs[itemCount] = handlerIdx;
        itemCount++;
      }
    }
    if (itemCount > before) visibleSeriesCount++;
  }

  const items: readonly AriaDataItem[] = makeLazyArrayView(itemCount, (idx) => {
    const h = handlers[itemSIs[idx]!]!;
    const di = itemDIs[idx]!;
    return new IndexedAriaItem(h.seriesId, di, h.keyAt(di), itemXs[idx]!, itemYs[idx]!, h.announce);
  });

  let description = options.aria.description ?? `${kind} with no visible data.`;
  if (options.aria.description === undefined && items.length > 0) {
    const previewParts: string[] = [];
    for (let i = 0; i < Math.min(PREVIEW_LIMIT, items.length); i++)
      previewParts.push(items[i]!.announcement);
    const more = items.length > PREVIEW_LIMIT ? `; … and ${items.length - PREVIEW_LIMIT} more` : '';
    const ptWord = items.length === 1 ? 'data point' : 'data points';
    description = `${kind} with ${visibleSeriesCount} series and ${items.length} ${ptWord}. ${previewParts.join('; ')}${more}.`;
  }

  let dataTable: AriaDataTable | undefined;
  if (options.aria.dataTable) {
    const firstCart = options.series.find((s) => s.spec.type !== 'pie');
    let headers = ['Category', 'Value', 'Share'];
    if (firstCart) {
      const { cat, val } = channels(firstCart.spec);
      headers = [
        options.axes[firstCart.axis?.[cat] ?? '']?.title ??
          (firstCart.type === 'scatter' ? 'X' : 'Category'),
        options.axes[firstCart.axis?.[val] ?? '']?.title ??
          (firstCart.type === 'scatter' ? 'Y' : 'Value'),
      ];
    }
    if (multiSeries) headers.unshift('Series');
    dataTable = { caption: label, headers, rows: tableRows };
  }

  return {
    enabled: true,
    keyboard: options.aria.keyboard,
    label,
    description,
    items,
    ...(dataTable !== undefined && { dataTable }),
  };
}

/** Projects the pure `AriaModel` and current focus/selection index into a `HostEnvironment` snapshot. */
export function toAriaHostState(
  model: AriaModel | null,
  focusedIndex: number | null,
  isSelected: (seriesId: string, key: Key) => boolean,
): AriaHostState | null {
  if (!model || !model.enabled) return null;
  const item = focusedIndex === null ? undefined : model.items[focusedIndex];
  const announcement = item
    ? `${item.announcement}${isSelected(item.seriesId, item.key) ? ', selected' : ''} (${focusedIndex! + 1} of ${model.items.length})`
    : '';
  return {
    // role="img" hides descendant semantics per WAI-ARIA 1.2; use role="region" when a table is present.
    role: model.dataTable ? 'region' : 'img',
    roleDescription: 'chart',
    label: model.label,
    description: model.description,
    focusable: model.keyboard && model.items.length > 0,
    announcement,
    ...(model.dataTable !== undefined && { dataTable: model.dataTable }),
  };
}
