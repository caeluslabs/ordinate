import type { Format, Key } from '../api/ordinate-api.js';
import type { AnchorColumns } from '../compile/series-compiler.js';
import type { DataEngineResult } from '../data/types.js';
import { createValueFormatter, pieLegendId, resolveAxisFormatMap } from '../layout/layout.js';
import type { CanonicalOptions } from '../normalize/types.js';
import {
  channels,
  valueReader,
  percentLabel,
  rangeFields,
  seriesLabel,
  sizeLabel,
  indexAnchorRefs,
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

export interface AriaIndex {
  readonly enabled: boolean;
  readonly keyboard: boolean;
  readonly label: string;
  readonly description: string;
  readonly count: number;
  readonly itemAt: (index: number) => AriaDataItem | undefined;
  readonly dataTable?: AriaDataTable;
}

const PREVIEW_LIMIT = 8;

function chartKindLabel(options: CanonicalOptions): string {
  const t = options.series[0]?.type;
  return t && options.series.every((s) => s.type === t)
    ? `${t[0]!.toUpperCase()}${t.slice(1)} chart`
    : 'Combo chart';
}

export function indexAria(
  options: CanonicalOptions,
  data: DataEngineResult,
  hidden: ReadonlySet<string> | undefined,
  cols: AnchorColumns,
  hiddenSlices = hidden,
  axisFormats?: ReadonlyMap<string, Format | undefined>,
  refsBySeries?: ReadonlyMap<string, Int32Array>,
): AriaIndex {
  if (!options.aria.enabled) {
    return {
      enabled: false,
      keyboard: false,
      label: '',
      description: '',
      count: 0,
      itemAt: () => undefined,
    };
  }

  const kind = chartKindLabel(options);
  const label = options.title
    ? options.subtitle
      ? `${options.title.text} — ${options.subtitle.text}`
      : options.title.text
    : kind;

  const byRef = refsBySeries ?? indexAnchorRefs(cols, data);
  const resolvedFormats = axisFormats ?? resolveAxisFormatMap(options, data);
  const formatValue = createValueFormatter(options.locale);
  const multiSeries = options.series.length > 1;
  const needTable = options.aria.dataTable;
  const tableRows: string[][] = [];

  const order = new Uint32Array(cols.count);
  let itemCount = 0;
  const handlers = new Map<
    string,
    {
      readonly keyAt: (i: number) => Key;
      readonly announce: (i: number) => string;
    }
  >();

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
    const getVal = valueReader(spec, table);
    let total = 0;
    if (pie) {
      for (let i = 0; i < len; i++) {
        if (visible(i)) total += getVal(i) ?? 0;
      }
      if (total <= 0) continue;
    }

    const { cat, val } = channels(spec);
    const catField = pie ? spec.encode.name : spec.encode[cat];
    const getCat = table.col(catField);
    const getCatEnd = spec.type === 'histogram' ? table.col(spec.encode.x2) : undefined;
    const range = rangeFields(spec);
    const getLo = range ? table.col(range[0]) : undefined;
    const getHi = range ? table.col(range[1]) : undefined;
    const sizeField = s.size?.field;
    const catFmt = resolvedFormats.get(s.axis?.[cat] ?? '');
    const valFmt = resolvedFormats.get(s.axis?.[val] ?? '');
    const before = itemCount;

    const texts = (i: number) => {
      const value = getVal(i);
      const pair = (a: unknown, b: unknown, fmt: Format | undefined) =>
        `${formatValue(a, fmt)}–${formatValue(b, fmt)}`;
      const text =
        value === null
          ? '—'
          : getLo && getHi
            ? pair(getLo(i), getHi(i), valFmt)
            : formatValue(value, valFmt);
      if (pie) return [String(getCat(i) ?? keyAt(i)), text, percentLabel(value ?? 0, total)];
      const catLabel = getCatEnd
        ? pair(getCat(i), getCatEnd(i), catFmt)
        : formatValue(getCat(i), catFmt);
      const extra = sizeField ? sizeLabel(sizeField, table.rows[i]!, formatValue) : '';
      return [catLabel, text + extra];
    };
    const announce = (i: number, cells = texts(i)) =>
      `${prefix}${cells[0]}: ${cells[1]}${pie ? ` (${cells[2]})` : ''}`;

    const refs = byRef.get(s.id);
    if (!refs) continue;
    handlers.set(s.id, { keyAt, announce });
    for (let i = 0; i < len; i++) {
      const ai = refs[i]!;
      if (ai < 0 || !visible(i) || (pie && !getVal(i))) continue;
      if (needTable) {
        const cells = texts(i);
        tableRows.push(multiSeries ? [sLabel || s.id, ...cells] : cells);
      }
      order[itemCount++] = ai;
    }
    if (itemCount > before) visibleSeriesCount++;
  }

  const itemAt = (idx: number) => {
    if (idx < 0 || idx >= itemCount) return;
    const ai = order[idx]!;
    const sid = cols.seriesIds[cols.seriesIndices?.[ai] ?? 0]!;
    const h = handlers.get(sid)!;
    const di = cols.dataIndices[ai]!;
    return new IndexedAriaItem(sid, di, h.keyAt(di), cols.xs[ai]!, cols.ys[ai]!, h.announce);
  };

  let description = options.aria.description ?? `${kind} with no visible data.`;
  if (options.aria.description === undefined && itemCount > 0) {
    const previewParts: string[] = [];
    for (let i = 0; i < Math.min(PREVIEW_LIMIT, itemCount); i++)
      previewParts.push(itemAt(i)!.announcement);
    const more = itemCount > PREVIEW_LIMIT ? `; … and ${itemCount - PREVIEW_LIMIT} more` : '';
    const ptWord = itemCount === 1 ? 'data point' : 'data points';
    description = `${kind} with ${visibleSeriesCount} series and ${itemCount} ${ptWord}. ${previewParts.join('; ')}${more}.`;
  }

  let dataTable: AriaDataTable | undefined;
  if (options.aria.dataTable) {
    const firstCart = options.series.find((s) => s.spec.type !== 'pie');
    let headers = ['Category', 'Value', 'Share'];
    if (firstCart) {
      const { cat, val } = channels(firstCart.spec);
      headers = [
        options.axes[firstCart.axis?.[cat] ?? '']?.title ??
          (firstCart.type === 'scatter'
            ? 'X'
            : firstCart.type === 'histogram'
              ? 'Range'
              : 'Category'),
        options.axes[firstCart.axis?.[val] ?? '']?.title ??
          (firstCart.type === 'scatter'
            ? 'Y'
            : firstCart.type === 'histogram'
              ? 'Count'
              : rangeFields(firstCart.spec)
                ? 'Range'
                : 'Value'),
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
    count: itemCount,
    itemAt,
    ...(dataTable !== undefined && { dataTable }),
  };
}

/** Projects the pure `AriaModel` and current focus/selection index into a `HostEnvironment` snapshot. */
export function toAriaHostState(
  model: AriaIndex | null,
  focusedIndex: number | null,
  isSelected: (seriesId: string, key: Key) => boolean,
): AriaHostState | null {
  if (!model || !model.enabled) return null;
  const item = focusedIndex === null ? undefined : model.itemAt(focusedIndex);
  const announcement = item
    ? `${item.announcement}${isSelected(item.seriesId, item.key) ? ', selected' : ''} (${focusedIndex! + 1} of ${model.count})`
    : '';
  return {
    // role="img" hides descendant semantics per WAI-ARIA 1.2; use role="region" when a table is present.
    role: model.dataTable ? 'region' : 'img',
    roleDescription: 'chart',
    label: model.label,
    description: model.description,
    focusable: model.keyboard && model.count > 0,
    announcement,
    ...(model.dataTable !== undefined && { dataTable: model.dataTable }),
  };
}
