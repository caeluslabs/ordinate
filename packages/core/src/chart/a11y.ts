import type { Format, Key } from '../api/ordinate-api.js';
import type { AnchorColumns } from '../compile/series-compiler.js';
import type { DataEngineResult } from '../data/types.js';
import { createValueFormatter } from '../layout/format.js';
import { pieLegendId } from '../layout/legend.js';
import type { CanonicalOptions } from '../normalize/types.js';
import { channels, valueReader } from './mark-utils.js';
import {
  aggregatedLabel,
  percentLabel,
  markFields,
  categoryText,
  valueText,
  indexAnchorRefs,
} from './mark-fields.js';

export interface AriaDataItem {
  readonly seriesId: string;
  readonly dataIndex: number;
  readonly key: Key;
  readonly x: number;
  readonly y: number;
  readonly announcement: string;
}

export interface AriaDataTable {
  readonly caption: string;
  readonly headers: readonly string[];
  readonly rowCount?: number;
  /** Stream large snapshots to a native table without retaining a second copy. */
  readonly rowAt?: (index: number) => readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** Renderer-agnostic ARIA state applied to the container element by `HostEnvironment`. */
export interface AriaHostState {
  legend?: {
    items: import('../layout/types.js').LegendLayout['items'];
    hidden: ReadonlySet<string>;
    activate: (x: number, y: number) => void;
  };
  readonly role: 'img' | 'group' | 'region';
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

export const TABLE_DISCLOSURE_LIMIT = 1000;
const PREVIEW_LIMIT = 8;

function chartKindLabel(options: CanonicalOptions): string {
  const t = options.series[0]?.type;
  if (!t || !options.series.every((s) => s.type === t)) return 'Combo chart';
  const label =
    t === 'ohlc'
      ? 'OHLC'
      : t[0]!.toUpperCase() + t.slice(1).replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
  return `${label} chart`;
}

/** Wrap arrow navigation and leave unrelated keys to the host. */
export function nextFocus(key: string, current: number | null, count: number) {
  if (!count) return;
  switch (key) {
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    case 'ArrowRight':
    case 'ArrowDown':
      return ((current ?? -1) + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return ((current ?? 0) + count - 1) % count;
  }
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

  const { series, aria, axes, title, subtitle } = options;
  const kind = chartKindLabel(options);
  const label = title ? (subtitle ? `${title.text} — ${subtitle.text}` : title.text) : kind;

  // A clipped line can still be in source order. Avoid building and scanning
  // a full-data reverse index for a small visible window.
  let direct = !!cols.identity;
  if (
    !direct &&
    cols.ordered &&
    !cols.seriesIndices &&
    cols.seriesIds.length === 1 &&
    series.some((s) => s.id === cols.seriesIds[0] && s.spec.type === 'line')
  ) {
    direct = true;
    for (let i = 1; i < cols.count; i++) {
      if (cols.dataIndices[i]! <= cols.dataIndices[i - 1]!) {
        direct = false;
        break;
      }
    }
  }
  const byRef = direct ? undefined : (refsBySeries ?? indexAnchorRefs(cols, data));

  const format = createValueFormatter(options.locale);
  // Default en-US groups thousands and rounds to three fractional digits.
  // Leave decimal ties (including floating point uncertainty) to Intl.
  const fast =
    aria.dataTable &&
    cols.count > TABLE_DISCLOSURE_LIMIT &&
    new Intl.NumberFormat(options.locale).resolvedOptions().locale === 'en-US';
  const formatValue: typeof format = (v, fmt) => {
    if (fast && fmt === undefined && typeof v === 'number' && v >= 1 && v < 999999.9995) {
      const scaled = v * 1000;
      const rounded = Math.round(scaled);
      if (Math.abs(scaled - rounded) < 0.499999) {
        const text = String(rounded / 1000);
        if (rounded < 1000000) return text;
        const split = rounded < 1e7 ? 1 : rounded < 1e8 ? 2 : 3;
        return text.slice(0, split) + ',' + text.slice(split);
      }
    }
    return format(v, fmt);
  };
  const multiSeries = series.length > 1;

  const order = direct ? undefined : new Uint32Array(cols.count);
  let itemCount = 0;
  const handlers = new Map<
    string,
    {
      readonly keyAt: (i: number) => Key;
      readonly cells: (i: number) => string[];
      readonly announce: (i: number) => string;
    }
  >();

  let visibleSeriesCount = 0;

  const seriesAt = (ai: number) => cols.seriesIds[cols.seriesIndices?.[ai] ?? 0]!;
  const hasCart = series.some((s) => s.spec.type !== 'pie');
  for (const s of series) {
    const table = data.tables.get(s.id);
    const refs = byRef?.get(s.id);
    if (!table || (direct ? s.id !== cols.seriesIds[0] : !refs)) continue;
    const len = table.rawData.length;
    const agg = s.spec.type === 'hexbin' || s.spec.type === 'contour';
    const keyAt = (i: number) => {
      if (agg) {
        const ai = refs?.[i] ?? -1;
        return (ai >= 0 ? cols.keys?.[ai] : undefined) ?? i;
      }
      return table.keyed ? table.keys[i]! : i;
    };
    const fields = markFields(s, table, axisFormats);
    const { isPie: pie, label: sLabel, getCat } = fields;
    const prefix = multiSeries && sLabel ? `${sLabel}, ` : '';

    if (!pie && hidden?.has(s.id)) continue;
    const visible = (i: number) => !pie || !hiddenSlices?.has(pieLegendId(s.id, keyAt(i)));
    const getVal = valueReader(s, table);
    let total = 0;
    if (pie) {
      for (let i = 0; i < len; i++) {
        if (visible(i)) total += getVal(i) ?? 0;
      }
      if (total <= 0) continue;
    }

    const before = itemCount;
    const texts = (i: number) => {
      if (agg) {
        const ai = refs?.[i] ?? -1;
        const val = ai >= 0 ? cols.values[ai]! : null;
        return [
          aggregatedLabel(s.spec.type, i)!,
          val !== null && Number.isFinite(val) ? formatValue(val, undefined) : '—',
        ];
      }
      const value = getVal(i);
      const text = valueText(fields, i, value, formatValue);
      if (pie) {
        const share = percentLabel(value ?? 0, total);
        const name = String(getCat(i) ?? keyAt(i));
        return hasCart ? [name, `${text} (${share})`] : [name, text, share];
      }
      return [categoryText(fields, i, formatValue), text];
    };
    const announce = (i: number, cells = texts(i)) =>
      `${prefix}${cells[0]}: ${cells[1]}${pie && !hasCart ? ` (${cells[2]})` : ''}`;

    handlers.set(s.id, {
      keyAt,
      announce,
      cells: multiSeries ? (i) => [sLabel || s.id, ...texts(i)] : texts,
    });
    if (!order) itemCount = cols.count;
    else if (agg) {
      for (let ai = 0; ai < cols.count; ai++) {
        if (seriesAt(ai) === s.id) order[itemCount++] = ai;
      }
    } else {
      for (let i = 0; i < len; i++) {
        const ai = refs![i]!;
        if (ai < 0 || !visible(i) || (pie && !getVal(i))) continue;
        order[itemCount++] = ai;
      }
    }
    if (itemCount > before) visibleSeriesCount++;
  }

  const itemAt = (idx: number) => {
    if (idx < 0 || idx >= itemCount) return;
    const ai = order?.[idx] ?? idx;
    const sid = seriesAt(ai);
    const h = handlers.get(sid)!;
    const di = cols.dataIndices[ai]!;
    return {
      seriesId: sid,
      dataIndex: di,
      key: h.keyAt(di),
      x: cols.xs[ai]!,
      y: cols.ys[ai]!,
      get announcement() {
        return h.announce(di);
      },
    };
  };

  let description = aria.description ?? `${kind} with no visible data.`;
  if (aria.description === undefined && itemCount > 0) {
    const previewParts: string[] = [];
    for (let i = 0; i < Math.min(PREVIEW_LIMIT, itemCount); i++)
      previewParts.push(itemAt(i)!.announcement);
    const more = itemCount > PREVIEW_LIMIT ? `; … and ${itemCount - PREVIEW_LIMIT} more` : '';
    const ptWord = itemCount === 1 ? 'data point' : 'data points';
    description = `${kind} with ${visibleSeriesCount} series and ${itemCount} ${ptWord}. ${previewParts.join('; ')}${more}.`;
  }

  let dataTable: AriaDataTable | undefined;
  if (aria.dataTable) {
    const firstCart = series.find((s) => s.spec.type !== 'pie');
    let headers = ['Category', 'Value', 'Share'];
    if (firstCart) {
      const { cat, val } = channels(firstCart.spec);
      const { type, axis, traits } = firstCart;
      const [category, value] =
        type === 'scatter'
          ? ['X', 'Y']
          : type === 'histogram'
            ? ['Range', 'Count']
            : type === 'hexbin'
              ? ['Bin', 'Count']
              : type === 'contour'
                ? ['Level', 'Density']
                : ['Category', 'Value'];
      headers = [
        axes[axis?.[cat] ?? '']?.title ?? category,
        axes[axis?.[val] ?? '']?.title ?? traits?.valueHeader ?? value,
      ];
    }
    if (multiSeries) headers.unshift('Series');
    // Disclosures need only the count until opened. Keep a stable row snapshot
    // for repeat reads and for hosts that do not implement a disclosure.
    let rows: string[][] | undefined;
    const rowAt =
      cols.identity && itemCount
        ? handlers.get(seriesAt(0))!.cells
        : (i: number) => {
            const ai = order?.[i] ?? i;
            return handlers.get(seriesAt(ai))!.cells(cols.dataIndices[ai]!);
          };
    // Cache mixed-width rows and callback results. Reopening a disclosure
    // must not rerun a user formatter on the same snapshot.
    const stream =
      (!firstCart || series.every((s) => s.spec.type !== 'pie')) &&
      ![...(axisFormats?.values() ?? [])].some((format) => typeof format === 'function');
    dataTable = {
      caption: label,
      headers,
      ...(itemCount > TABLE_DISCLOSURE_LIMIT && { rowCount: itemCount, ...(stream && { rowAt }) }),
      get rows() {
        return (rows ??= Array.from({ length: itemCount }, (_, i) => rowAt(i)));
      },
    };
  }

  return {
    enabled: true,
    keyboard: aria.keyboard,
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
    // Images flatten descendants, including the live region used by keyboard navigation.
    role: model.dataTable ? 'region' : model.keyboard && model.count > 0 ? 'group' : 'img',
    roleDescription: 'chart',
    label: model.label,
    description: model.description,
    focusable: model.keyboard && model.count > 0,
    announcement,
    ...(model.dataTable !== undefined && { dataTable: model.dataTable }),
  };
}
