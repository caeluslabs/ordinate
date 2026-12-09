import type { Key } from '../api/ordinate-api.js';
import type { DatumAnchor } from '../compile/series-compiler.js';
import type { DataEngineResult } from '../data/types.js';
import { createValueFormatter, pieLegendId, resolveAxisFormatMap } from '../layout/layout.js';
import type { CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import type { Scene, SceneNode } from '../scene/types.js';

export interface AriaDataItem {
  readonly seriesId: string;
  readonly dataIndex: number;
  readonly key: Key;
  readonly x: number;
  readonly y: number;
  readonly announcement: string;
}

// One formatter per series, not one closure or formatted string per datum.
class DeferredAriaItem implements AriaDataItem {
  constructor(
    readonly seriesId: string,
    readonly dataIndex: number,
    readonly key: Key,
    readonly x: number,
    readonly y: number,
    private readonly announce: (index: number) => string,
  ) {}

  get announcement(): string {
    return this.announce(this.dataIndex);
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
const refKey = (seriesId: string, dataIndex: number): string => `${seriesId}:${dataIndex}`;

function seriesTitle(s: NormalizedSeries): string {
  return s.name ?? (s.explicitId ? s.id : '');
}

function chartKindLabel(options: CanonicalOptions): string {
  const types = [...new Set(options.series.map((s) => s.type))];
  if (types.length === 1) {
    const t = types[0]!;
    return `${t[0]!.toUpperCase()}${t.slice(1)} chart`;
  }
  return 'Combo chart';
}

function indexMarkAnchors(root: SceneNode): Map<string, { x: number; y: number }> {
  const anchors = new Map<string, { x: number; y: number }>();
  const visit = (node: SceneNode): void => {
    if (node.kind === 'group') {
      for (const child of node.children) visit(child);
      return;
    }
    if (!node.ref) return;
    if (node.kind === 'rect') {
      anchors.set(refKey(node.ref.seriesId, node.ref.dataIndex), {
        x: node.x + node.width / 2,
        y: node.y + node.height / 2,
      });
    } else if (node.kind === 'circle') {
      anchors.set(refKey(node.ref.seriesId, node.ref.dataIndex), { x: node.cx, y: node.cy });
    } else if (node.kind === 'arc') {
      // Polar convention: radians, 0 at 12 o'clock, increasing clockwise.
      const mid = (node.startAngle + node.endAngle) / 2;
      const midR = (node.innerRadius + node.outerRadius) / 2;
      anchors.set(refKey(node.ref.seriesId, node.ref.dataIndex), {
        x: node.cx + midR * Math.sin(mid),
        y: node.cy - midR * Math.cos(mid),
      });
    }
  };
  visit(root);
  return anchors;
}

function indexAnchors(
  root: SceneNode,
  anchors?: readonly DatumAnchor[],
): Map<string, { x: number; y: number }> {
  if (anchors) {
    const map = new Map<string, { x: number; y: number }>();
    for (const a of anchors) map.set(refKey(a.seriesId, a.dataIndex), a);
    return map;
  }
  return indexMarkAnchors(root);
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
  const axisFormats = resolveAxisFormatMap(options, data);
  const formatValue = createValueFormatter(options.locale);
  const multiSeries = options.series.length > 1;
  const items: AriaDataItem[] = [];
  const tableRows: string[][] = [];
  const allPie = options.series.every((s) => s.spec.type === 'pie');

  let visibleSeriesCount = 0;

  for (const s of options.series) {
    const table = data.tables.get(s.id);
    if (!table) continue;
    const sLabel = seriesTitle(s);
    const prefix = multiSeries && sLabel ? `${sLabel}, ` : '';

    if (s.spec.type === 'pie') {
      const valField = s.spec.encode.value;
      const nameField = s.spec.encode.name;
      let total = 0;
      for (let i = 0; i < table.rows.length; i++) {
        if (hidden?.has(pieLegendId(s.id, table.keys[i] ?? i))) continue;
        const v = table.rows[i]?.[valField];
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) total += v;
      }
      if (total <= 0) continue;
      visibleSeriesCount++;

      for (let i = 0; i < table.rows.length; i++) {
        const key = table.keys[i] ?? i;
        if (hidden?.has(pieLegendId(s.id, key))) continue;
        const anchor = anchorMap.get(refKey(s.id, i));
        if (!anchor) continue;
        const row = table.rows[i]!;
        const v = row[valField];
        if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
        const sliceName = String(row[nameField] ?? key);
        const valText = formatValue(v, undefined);
        const pct = `${Number(((v / total) * 100).toFixed(1))}%`;
        items.push({
          seriesId: s.id,
          dataIndex: i,
          key,
          x: anchor.x,
          y: anchor.y,
          announcement: `${prefix}${sliceName}: ${valText} (${pct})`,
        });
        if (options.aria.dataTable) {
          tableRows.push(
            multiSeries ? [sLabel || s.id, sliceName, valText, pct] : [sliceName, valText, pct],
          );
        }
      }
      continue;
    }

    if (hidden?.has(s.id)) continue;
    const horiz = s.spec.type === 'bar' && s.spec.orientation === 'horizontal';
    const catField = horiz ? s.spec.encode.y : s.spec.encode.x;
    const valField = horiz ? s.spec.encode.x : s.spec.encode.y;
    const catAxisId = horiz ? s.axis?.y : s.axis?.x;
    const valAxisId = horiz ? s.axis?.x : s.axis?.y;
    const catFmt = catAxisId ? axisFormats.get(catAxisId) : undefined;
    const valFmt = valAxisId ? axisFormats.get(valAxisId) : undefined;
    let added = false;
    const announce = (i: number) => {
      const row = table.rows[i]!;
      const rawVal = row[valField];
      const catText = formatValue(row[catField], catFmt);
      const valText =
        typeof rawVal === 'number' && Number.isFinite(rawVal) ? formatValue(rawVal, valFmt) : '—';
      return `${prefix}${catText}: ${valText}`;
    };
    const defer =
      !options.aria.dataTable && typeof catFmt !== 'function' && typeof valFmt !== 'function';

    for (let i = 0; i < table.rows.length; i++) {
      const anchor = anchorMap.get(refKey(s.id, i));
      if (!anchor) continue;
      const row = table.rows[i]!;
      const rawCat = row[catField];
      const key = table.keys[i] ?? i;
      if (defer && (typeof rawCat === 'number' || typeof rawCat === 'string')) {
        items.push(new DeferredAriaItem(s.id, i, key, anchor.x, anchor.y, announce));
        added = true;
        continue;
      }
      const rawVal = row[valField];
      const catText = formatValue(rawCat, catFmt);
      const valText =
        typeof rawVal === 'number' && Number.isFinite(rawVal) ? formatValue(rawVal, valFmt) : '—';
      items.push({
        seriesId: s.id,
        dataIndex: i,
        key,
        x: anchor.x,
        y: anchor.y,
        announcement: `${prefix}${catText}: ${valText}`,
      });
      if (options.aria.dataTable) {
        tableRows.push(multiSeries ? [sLabel || s.id, catText, valText] : [catText, valText]);
      }
      added = true;
    }
    if (added) visibleSeriesCount++;
  }

  let description: string;
  if (options.aria.description !== undefined) {
    description = options.aria.description;
  } else if (items.length === 0) {
    description = `${kind} with no visible data.`;
  } else {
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
    let headers: string[];
    if (allPie) {
      headers = multiSeries
        ? ['Series', 'Category', 'Value', 'Share']
        : ['Category', 'Value', 'Share'];
    } else {
      const firstCart = options.series.find((s) => s.spec.type !== 'pie');
      const horiz = firstCart?.spec.type === 'bar' && firstCart.spec.orientation === 'horizontal';
      const catAxis = horiz ? firstCart?.axis?.y : firstCart?.axis?.x;
      const valAxis = horiz ? firstCart?.axis?.x : firstCart?.axis?.y;
      const catHdr = (catAxis ? options.axes[catAxis]?.title : undefined) ?? 'Category';
      const valHdr = (valAxis ? options.axes[valAxis]?.title : undefined) ?? 'Value';
      headers = multiSeries ? ['Series', catHdr, valHdr] : [catHdr, valHdr];
    }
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
  const item =
    focusedIndex !== null && focusedIndex >= 0 && focusedIndex < model.items.length
      ? model.items[focusedIndex]
      : undefined;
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
