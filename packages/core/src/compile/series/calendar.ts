import type { CalendarStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import {
  checkArray,
  checkNumber,
  checkObj,
  GRAPHIC_STYLE_SCHEMA,
  isFiniteNum,
  joinPath,
  styleValidator,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { checkBarPieStyle, isDarkBg, LABEL_FONT, middleTextNode } from './helpers.js';

const DEFAULT_CALENDAR_PALETTE = ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'];
const DARK_CALENDAR_PALETTE = ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const CALENDAR_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  cellGap: (v, p) => checkNumber(v, p, 0),
  borderRadius: (v, p) => checkNumber(v, p, 0),
};

type CalendarRow = {
  readonly date: string;
  readonly ms: number;
  readonly value: number | null;
};

type CalendarChartState = {
  readonly legend: false | 'top' | 'bottom';
};

function parseUtcDate(input: unknown, path: string): { iso: string; ms: number } {
  if (input instanceof Date) {
    const t = input.getTime();
    if (!Number.isFinite(t)) invalidOption('Invalid Date', path);
    const ms = Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate());
    return { iso: new Date(ms).toISOString().slice(0, 10), ms };
  }
  if (typeof input === 'string') {
    const m = ISO_DATE_RE.exec(input);
    if (!m) invalidOption('Expected ISO date YYYY-MM-DD or Date', path);
    const y = Number(m[1]),
      mo = Number(m[2]) - 1,
      d = Number(m[3]);
    const ms = Date.UTC(y, mo, d);
    const check = new Date(ms);
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo || check.getUTCDate() !== d) {
      invalidOption('Invalid calendar date', path);
    }
    return { iso: input, ms };
  }
  invalidOption('Expected ISO date string or Date', path);
}

function parseCalendarData(input: unknown, path: string) {
  const arr = checkArray(input, path);
  if (!arr.length) invalidOption('Calendar requires at least one datum', path);
  const seen = new Set<string>();
  const rows: CalendarRow[] = [];
  const rawData: { date: string; value: number | null }[] = [];
  for (let i = 0; i < arr.length; i++) {
    const p = `${path}[${i}]`;
    const el = arr[i];
    let rawDate: unknown;
    let rawVal: unknown;
    if (Array.isArray(el)) {
      if (el.length !== 2) invalidOption('Expected [date, value]', p);
      [rawDate, rawVal] = el;
    } else {
      const obj = checkObj(el, ['date', 'value'], 'calendar datum field', p);
      rawDate = obj['date'];
      rawVal = obj['value'];
    }
    const { iso, ms } = parseUtcDate(rawDate, p);
    if (seen.has(iso)) invalidOption(`Duplicate calendar date '${iso}'`, p);
    seen.add(iso);
    const value = rawVal === null ? null : checkNumber(rawVal, `${p}.value`);
    rows.push({ date: iso, ms, value });
    rawData.push({ date: iso, value });
  }
  return { rows, rawData };
}

function rampColor(
  value: number | null,
  min: number,
  max: number,
  colors: readonly string[],
  missing: string,
): string {
  if (value === null || !isFiniteNum(value) || min > max) return missing;
  if (min === max) return colors[colors.length - 1]!;
  const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const idx = Math.min(colors.length - 1, Math.floor(ratio * colors.length));
  return colors[idx]!;
}

/** Registered Scene IR compiler for UTC week-by-weekday `calendar` heatmap grids. */
export const calendarSeriesCompiler: SeriesCompiler = {
  type: 'calendar',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style year'),
    exclusiveMessage: 'Cannot mix calendar with other series',
    checkStyle: /* @__PURE__ */ styleValidator(CALENDAR_STYLE_SCHEMA),
    checkStateStyle: checkBarPieStyle,
    normalizeAppearance(theme, palette) {
      if (palette && palette.length < 2) {
        invalidOption('Calendar needs at least two colors', 'palette');
      }
      if (isPlainObject(theme) && Array.isArray(theme['palette']) && theme['palette'].length < 2) {
        invalidOption('Calendar needs at least two colors', 'theme.palette');
      }
      return { theme, palette };
    },
    initChart({ input, legend, tooltip, types }): CalendarChartState {
      if (types?.every((t) => t === 'calendar')) {
        if (input['axes'] !== undefined) invalidOption('Calendar does not support axes', 'axes');
        if (tooltip.trigger === 'axis') {
          invalidOption('Calendar uses item tooltips', 'tooltip.trigger');
        }
        if (legend.position === 'left' || legend.position === 'right') {
          invalidOption('Use top or bottom', 'legend.position');
        }
        const rawLeg = isPlainObject(input['legend']) ? input['legend'] : {};
        if (rawLeg['interactive'] === true) {
          invalidOption('Color scale is static', 'legend.interactive');
        }
        return {
          legend:
            legend.enabled !== false &&
            ((rawLeg['position'] as 'top' | 'bottom' | undefined) ?? 'bottom'),
        };
      }
      return { legend: false };
    },
    parseSeries({ raw, path, chartState }) {
      let year: number | undefined;
      if (raw['year'] !== undefined) {
        year = checkNumber(raw['year'], joinPath(path, 'year'), 1970, 9999);
        if (!Number.isInteger(year))
          invalidOption('Year must be an integer', joinPath(path, 'year'));
      }
      const state = chartState as CalendarChartState;
      return { specFields: { legend: state.legend, ...(year !== undefined && { year }) } };
    },
    parseSource({ raw, path }) {
      const { rows, rawData } = parseCalendarData(raw['data'], joinPath(path, 'data'));
      return {
        source: { kind: 'records', rows, rawData, dataKey: 'date' },
        encode: { x: 'date', y: 'value', color: 'value' },
      };
    },
    compose() {
      return {
        coordinate: { type: 'calendar' },
        marks: [{ type: 'rect', encode: { x: 'date', y: 'value', color: 'value' } }],
      };
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const { series: s, seriesIndex, table, theme, plot, measurer, nodeRef, states, hidden } = ctx;
    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'calendar' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes, anchors };
    }
    const spec = s.spec as Extract<SeriesSpec, { type: 'calendar' }> & {
      readonly legend?: false | 'top' | 'bottom';
    };
    const rows = table.rows as readonly CalendarRow[];
    const userStyle = (s.style ?? {}) as CalendarStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
    const colors = theme.hasPalette
      ? theme.palette
      : isDarkBg(theme.background)
        ? DARK_CALENDAR_PALETTE
        : DEFAULT_CALENDAR_PALETTE;
    if (colors.length < 2) invalidOption('Calendar needs at least two colors', 'theme.palette');
    const missing = theme.tokens['border'] ?? '#e2e8f0';
    const gap = userStyle.cellGap ?? 2;
    const radius = userStyle.borderRadius ?? 2;
    const legend = spec.legend ?? 'bottom';

    let minVal = Infinity,
      maxVal = -Infinity,
      minMs = Infinity,
      maxMs = -Infinity;
    const yearStart = spec.year !== undefined ? Date.UTC(spec.year, 0, 1) : -Infinity;
    const yearEnd = spec.year !== undefined ? Date.UTC(spec.year, 11, 31) : Infinity;
    const rowByMs = new Map<number, { row: CalendarRow; index: number }>();
    rows.forEach((row, index) => {
      if (row.ms < yearStart || row.ms > yearEnd) return;
      if (row.ms < minMs) minMs = row.ms;
      if (row.ms > maxMs) maxMs = row.ms;
      if (row.value !== null && isFiniteNum(row.value)) {
        if (row.value < minVal) minVal = row.value;
        if (row.value > maxVal) maxVal = row.value;
      }
      rowByMs.set(row.ms, { row, index });
    });

    const startDay = spec.year !== undefined ? yearStart : minMs;
    const endDay = spec.year !== undefined ? yearEnd : maxMs;
    if (!Number.isFinite(startDay) || !Number.isFinite(endDay)) return { nodes, anchors };
    const startDow = new Date(startDay).getUTCDay();
    const gridStart = startDay - startDow * DAY_MS;
    const totalDays = Math.floor((endDay - gridStart) / DAY_MS) + 1;
    const weeks = Math.max(1, Math.ceil(totalDays / 7));

    const keyH = legend && plot.height > 75 ? 24 : 0;
    const headerH = 18;
    const leftW = 30;
    const availW = Math.max(1, plot.width - leftW - 4);
    const availH = Math.max(1, plot.height - keyH - headerH - 4);
    const step = Math.max(1, Math.min(availW / weeks, availH / 7));
    const cell = Math.max(0.75, step - Math.min(gap, step * 0.35));
    const gridW = weeks * step;
    const gridH = 7 * step;
    const gridX = plot.x + leftW + Math.max(0, (availW - gridW) / 2);
    const gridY =
      plot.y + (legend === 'top' ? keyH : 0) + headerH + Math.max(0, (availH - gridH) / 2);

    // Weekday ticks (skip crowding when rows are very short)
    if (leftW >= 24 && step >= 7) {
      for (const [dow, label] of [
        [1, 'Mon'],
        [3, 'Wed'],
        [5, 'Fri'],
      ] as const) {
        nodes.push(
          middleTextNode(label, gridX - 6, gridY + (dow + 0.5) * step, theme.mutedText, 'end'),
        );
      }
    }

    // Month labels aligned to the week column containing the 1st of each month (or startDay).
    let lastMonthX = -Infinity;
    for (let ms = startDay; ms <= endDay; ms += DAY_MS) {
      const dt = new Date(ms);
      if (ms !== startDay && dt.getUTCDate() !== 1) continue;
      const weekIdx = Math.floor((ms - gridStart) / (7 * DAY_MS));
      const mx = gridX + weekIdx * step;
      if (mx - lastMonthX >= 26 && mx + 20 <= gridX + gridW + 12) {
        nodes.push(
          middleTextNode(MONTHS[dt.getUTCMonth()]!, mx, gridY - 9, theme.mutedText, 'start'),
        );
        lastMonthX = mx;
      }
    }

    // Grid cells: neutral background for every day in range, keyed RectNode for supplied data.
    for (let ms = startDay; ms <= endDay; ms += DAY_MS) {
      const offset = Math.floor((ms - gridStart) / DAY_MS);
      const col = Math.floor(offset / 7);
      const dow = offset % 7;
      const x = round(gridX + col * step);
      const y = round(gridY + dow * step);
      const entry = rowByMs.get(ms);
      if (!entry) {
        nodes.push({
          kind: 'rect',
          x,
          y,
          width: round(cell),
          height: round(cell),
          radius,
          style: { fill: theme.tokens['border'] ?? '#f1f5f9', opacity: 0.45 },
        });
        continue;
      }
      const fill = rampColor(entry.row.value, minVal, maxVal, colors, missing);
      nodes.push({
        kind: 'rect',
        id: `day-${entry.index}`,
        x,
        y,
        width: round(cell),
        height: round(cell),
        radius,
        style: { ...resolved, fill },
        ref: nodeRef(entry.index),
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: entry.index,
        key: table.keyed ? table.keys[entry.index]! : entry.row.date,
        x: round(x + cell / 2),
        y: round(y + cell / 2),
        color: fill,
        kind: 'rect',
        value: entry.row.value,
      });
    }

    if (seriesIndex === 0 && keyH) {
      const ly = legend === 'top' ? plot.y + 9 : gridY + gridH + 14;
      const center = plot.x + plot.width / 2;
      const label = (t: string, x: number, anchor: 'middle' | 'end' | 'start' = 'middle') =>
        nodes.push(middleTextNode(t, x, ly, theme.mutedText, anchor));
      if (minVal > maxVal) {
        label('No data', center);
      } else {
        const ramp = minVal === maxVal ? [colors[colors.length - 1]!] : colors;
        const lo = String(minVal);
        const hi = minVal === maxVal ? '' : String(maxVal);
        const w = (t: string) => measurer.measure(t, LABEL_FONT).width;
        const sw = Math.min(22, (plot.width - w(lo) - w(hi) - 16) / ramp.length);
        if (sw > 0) {
          const sx = center - (sw * ramp.length + w(hi) - w(lo)) / 2;
          label(lo, sx - 6, 'end');
          ramp.forEach((fill, i) =>
            nodes.push({
              kind: 'rect',
              x: round(sx + i * sw),
              y: round(ly - 5),
              width: round(sw),
              height: 10,
              style: { fill },
            }),
          );
          if (hi) label(hi, sx + sw * ramp.length + 6, 'start');
        }
      }
    }

    return {
      nodes,
      anchors,
      meta: { seriesId: s.id, type: 'calendar', states },
    };
  },
};
