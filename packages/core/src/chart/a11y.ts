import type { Format, Key } from '../api/ordinate-api.js';
import type { DatumAnchor } from '../compile/series-compiler.js';
import type { DataEngineResult } from '../data/types.js';
import { createValueFormatter, pieLegendId, resolveAxisFormatMap } from '../layout/layout.js';
import type { CanonicalOptions } from '../normalize/types.js';
import type { Scene, SceneNode } from '../scene/types.js';
import {
  channels,
  percentLabel,
  datumValue,
  refKey,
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

// One formatter per series, not one closure or formatted string per datum.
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
): Map<string, { x: number; y: number }> {
  const map = new Map<string, { x: number; y: number }>();
  if (anchors) {
    for (const a of anchors) map.set(refKey(a.seriesId, a.dataIndex), a);
    return map;
  }
  visitDatumMarks(root, (node, ref, x, y) => {
    if (node.kind === 'arc') {
      const mid = (node.startAngle + node.endAngle) / 2;
      const r = (node.innerRadius + node.outerRadius) / 2;
      x += r * Math.sin(mid);
      y -= r * Math.cos(mid);
    }
    map.set(refKey(ref.seriesId, ref.dataIndex), { x, y });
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

  const anchorMap = indexAnchors(scene.root, anchors);
  const resolvedFormats = axisFormats ?? resolveAxisFormatMap(options, data);
  const formatValue = createValueFormatter(options.locale);
  const multiSeries = options.series.length > 1;
  const items: AriaDataItem[] = [];
  const tableRows: string[][] = [];

  let visibleSeriesCount = 0;

  for (const s of options.series) {
    const table = data.tables.get(s.id);
    if (!table) continue;
    const sLabel = seriesLabel(s);
    const prefix = multiSeries && sLabel ? `${sLabel}, ` : '';

    const { spec } = s;
    const pie = spec.type === 'pie';
    if (!pie && hidden?.has(s.id)) continue;
    const visible = (i: number) =>
      !pie || !hiddenSlices?.has(pieLegendId(s.id, table.keys[i] ?? i));
    let total = 0;
    if (pie) {
      for (const [i, row] of table.rows.entries()) {
        if (visible(i)) total += datumValue(spec, row) ?? 0;
      }
      if (total <= 0) continue;
    }

    const { cat, val } = channels(spec);
    const catField = pie ? spec.encode.name : spec.encode[cat];
    const catFmt = resolvedFormats.get(s.axis?.[cat] ?? '');
    const valFmt = resolvedFormats.get(s.axis?.[val] ?? '');
    const before = items.length;
    const texts = (i: number) => {
      const row = table.rows[i]!;
      const value = datumValue(spec, row);
      const label = row[catField];
      const text = value === null ? '—' : formatValue(value, valFmt);
      if (pie) return [String(label ?? table.keys[i] ?? i), text, percentLabel(value ?? 0, total)];
      return [formatValue(label, catFmt), text + sizeLabel(s.size?.field, row, formatValue)];
    };
    const announce = (i: number, cells = texts(i)) =>
      `${prefix}${cells[0]}: ${cells[1]}${pie ? ` (${cells[2]})` : ''}`;
    const defer = !pie && !options.aria.dataTable && catFmt === undefined && valFmt === undefined;

    for (let i = 0; i < table.rows.length; i++) {
      const anchor = anchorMap.get(refKey(s.id, i));
      if (!anchor || !visible(i)) continue;
      const row = table.rows[i]!;
      if (pie && !datumValue(spec, row)) continue;
      const rawCat = row[catField];
      const key = table.keys[i] ?? i;
      let content: string | typeof announce = announce;
      if (!defer || (typeof rawCat !== 'number' && typeof rawCat !== 'string')) {
        const cells = texts(i);
        content = announce(i, cells);
        if (options.aria.dataTable) {
          tableRows.push(multiSeries ? [sLabel || s.id, ...cells] : cells);
        }
      }
      items.push(new IndexedAriaItem(s.id, i, key, anchor.x, anchor.y, content));
    }
    if (items.length > before) visibleSeriesCount++;
  }

  let description = options.aria.description ?? `${kind} with no visible data.`;
  if (options.aria.description === undefined && items.length > 0) {
    const preview = items
      .slice(0, PREVIEW_LIMIT)
      .map((item) => item.announcement)
      .join('; ');
    const more = items.length > PREVIEW_LIMIT ? `; … and ${items.length - PREVIEW_LIMIT} more` : '';
    const ptWord = items.length === 1 ? 'data point' : 'data points';
    description = `${kind} with ${visibleSeriesCount} series and ${items.length} ${ptWord}. ${preview}${more}.`;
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
