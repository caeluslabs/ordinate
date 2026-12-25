import type { StreamgraphStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import { isPlainObject } from '../../normalize/option-object.js';
import {
  checkArray,
  checkCategory,
  checkEnum,
  checkGraphicStyle,
  checkNumber,
  checkObj,
  checkString,
  GRAPHIC_STYLE_SCHEMA,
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
import { contrastText, LABEL_FONT, middleTextNode, pushGroupLegend } from './helpers.js';

const DATA_KEYS = /* @__PURE__ */ words('labels series');
const ITEM_KEYS = /* @__PURE__ */ words('name values');
const OFFSETS = /* @__PURE__ */ words('wiggle silhouette expand');
const CURVES = /* @__PURE__ */ words('smooth linear');
const STREAM_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  curve: (v, p) => checkEnum(v, CURVES, 'streamgraph curve', p),
};

type StreamRow = {
  readonly name: string;
  readonly values: readonly number[];
  readonly value: number;
  readonly labels: readonly string[];
};

function smoothCurve(pts: readonly (readonly [number, number])[], startCmd: 'M' | 'L'): string {
  if (!pts.length) return '';
  let d = `${startCmd} ${round(pts[0]![0])} ${round(pts[0]![1])}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i]!;
    const cx = round((x0 + x1) / 2);
    d += ` C ${cx} ${round(y0)} ${cx} ${round(y1)} ${round(x1)} ${round(y1)}`;
  }
  return d;
}

function linearCurve(pts: readonly (readonly [number, number])[], startCmd: 'M' | 'L'): string {
  if (!pts.length) return '';
  let d = `${startCmd} ${round(pts[0]![0])} ${round(pts[0]![1])}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${round(pts[i]![0])} ${round(pts[i]![1])}`;
  }
  return d;
}

/** Registered Scene IR compiler for stacked smooth-ribbon `streamgraph` charts. */
export const streamgraphSeriesCompiler: SeriesCompiler = {
  type: 'streamgraph',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style offset'),
    exclusiveMessage: 'Cannot mix streamgraph with other series',
    checkStyle: /* @__PURE__ */ styleValidator(STREAM_STYLE_SCHEMA),
    checkStateStyle: checkGraphicStyle,
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'streamgraph')) {
        if (input['axes'] !== undefined) invalidOption('streamgraph does not support axes', 'axes');
        if (tooltip.trigger === 'axis') {
          invalidOption('streamgraph uses item tooltips', 'tooltip.trigger');
        }
      }
      return undefined;
    },
    parseSource({ raw, path }) {
      const dp = joinPath(path, 'data');
      const obj = checkObj(raw['data'], DATA_KEYS, 'streamgraph data field', dp);
      const rawLabels = checkArray(obj['labels'], joinPath(dp, 'labels'));
      if (rawLabels.length < 2) {
        invalidOption('Streamgraph requires at least 2 labels', joinPath(dp, 'labels'));
      }
      const labels = rawLabels.map((l, i) => String(checkCategory(l, `${dp}.labels[${i}]`)));
      const rawSeries = checkArray(obj['series'], joinPath(dp, 'series'));
      if (!rawSeries.length) {
        invalidOption('Streamgraph requires at least 1 series', joinPath(dp, 'series'));
      }
      const rows: StreamRow[] = [];
      const rawData: Record<string, unknown>[] = [];
      for (let i = 0; i < rawSeries.length; i++) {
        const sp = `${dp}.series[${i}]`;
        const item = checkObj(rawSeries[i], ITEM_KEYS, 'streamgraph series field', sp);
        const name = checkString(item['name'], joinPath(sp, 'name'));
        const arr = checkArray(item['values'], joinPath(sp, 'values'));
        if (arr.length !== labels.length) {
          invalidOption(
            `Expected ${labels.length} values matching labels length`,
            joinPath(sp, 'values'),
          );
        }
        const values = arr.map((v, j) => checkNumber(v, `${sp}.values[${j}]`, 0));
        const value = values.reduce((a, b) => a + b, 0);
        rows.push({ name, values, value, labels });
        rawData.push(isPlainObject(item) ? item : { name, values });
      }
      return {
        source: { kind: 'records', rows, rawData },
        encode: { x: 'name', y: 'value' },
      };
    },
    parseSeries({ raw, path }) {
      const offset =
        raw['offset'] === undefined
          ? 'wiggle'
          : checkEnum(raw['offset'], OFFSETS, 'streamgraph offset', joinPath(path, 'offset'));
      return { specFields: { offset } };
    },
    compose() {
      return {
        coordinate: { type: 'cartesian' },
        marks: [{ type: 'area', encode: { x: 'name', y: 'values' } }],
      };
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex: idx,
      table,
      states,
      theme,
      plot,
      measurer,
      paletteColor,
      nodeRef,
      hidden,
    } = ctx;
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'streamgraph' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes: [], anchors: [] };
    }
    const rows = table.rows as readonly StreamRow[];
    const labels = rows[0]!.labels;
    const n = labels.length;
    const m = rows.length;
    const offset = s.spec.offset ?? 'wiggle';
    const userStyle = (s.style ?? {}) as StreamgraphStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${idx}].style`);
    const smooth = (userStyle.curve ?? 'smooth') === 'smooth';

    // Compute baseline g0[t] and stacked y0[i][t], y1[i][t]
    const y0 = Array.from({ length: m }, () => new Float64Array(n));
    const y1 = Array.from({ length: m }, () => new Float64Array(n));
    const totals = new Float64Array(n);
    for (let t = 0; t < n; t++) {
      let sum = 0;
      for (let i = 0; i < m; i++) sum += rows[i]!.values[t]!;
      totals[t] = sum;
    }

    const base = new Float64Array(n);
    if (offset === 'silhouette') {
      for (let t = 0; t < n; t++) base[t] = -totals[t]! / 2;
    } else if (offset === 'wiggle') {
      // Byron-Wattenberg weighted wiggle baseline minimizing total slope energy.
      base[0] = -totals[0]! / 2;
      for (let t = 1; t < n; t++) {
        const tot = totals[t]!;
        let weighted = 0;
        if (tot > 0) {
          for (let i = 0; i < m; i++) {
            const dfi = rows[i]!.values[t]! - rows[i]!.values[t - 1]!;
            let inner = 0;
            for (let k = 0; k < i; k++) inner += rows[k]!.values[t]! - rows[k]!.values[t - 1]!;
            weighted += (0.5 * dfi + inner) * rows[i]!.values[t]!;
          }
          base[t] = base[t - 1]! - weighted / tot;
        } else {
          base[t] = base[t - 1]!;
        }
      }
    }

    let minY = Infinity;
    let maxY = -Infinity;
    for (let t = 0; t < n; t++) {
      let acc = offset === 'expand' ? 0 : base[t]!;
      const scale = offset === 'expand' ? (totals[t]! > 0 ? 1 / totals[t]! : 0) : 1;
      for (let i = 0; i < m; i++) {
        const v = rows[i]!.values[t]! * scale;
        y0[i]![t] = acc;
        acc += v;
        y1[i]![t] = acc;
        if (y0[i]![t]! < minY) minY = y0[i]![t]!;
        if (y1[i]![t]! > maxY) maxY = y1[i]![t]!;
      }
    }
    const spanY = Math.max(1e-6, maxY - minY);
    const padY = spanY * 0.04;
    const showLegend = m > 1 && ctx.showLegend !== false;
    const axisH = 22;
    const legendH = showLegend ? 24 : 0;
    const innerX = plot.x + 12;
    const innerW = Math.max(1, plot.width - 24);
    const innerY = plot.y + 8;
    const innerH = Math.max(1, plot.height - axisH - legendH - 12);
    const xAt = (t: number) => innerX + (t / (n - 1)) * innerW;
    const yAt = (v: number) =>
      innerY + innerH - ((v - (minY - padY)) / (spanY + padY * 2)) * innerH;

    const borderColor = theme.tokens['border'] ?? '#cbd5e1';
    const textColor = theme.tokens['text'] ?? '#0f172a';
    const nodes: SceneNode[] = [];

    // Subtle vertical gridlines and collision-free bottom X ticks
    let lastTickX = -Infinity;
    for (let t = 0; t < n; t++) {
      const tx = round(xAt(t));
      nodes.push({
        kind: 'path',
        d: `M ${tx} ${round(innerY)} L ${tx} ${round(innerY + innerH)}`,
        style: { stroke: borderColor, strokeWidth: 1, opacity: 0.4 },
      });
      const tw = measurer.measure(labels[t]!, LABEL_FONT).width;
      const anchor = t === 0 ? 'start' : t === n - 1 ? 'end' : 'middle';
      const lx = anchor === 'start' ? tx : anchor === 'end' ? tx - tw : tx - tw / 2;
      if (lx >= lastTickX) {
        nodes.push(
          middleTextNode(labels[t]!, tx, round(innerY + innerH + 12), theme.mutedText, anchor),
        );
        lastTickX = lx + tw + 10;
      }
    }

    const anchors: DatumAnchor[] = [];
    const legendMap = new Map<string, string>();
    const streamLabels: SceneNode[] = [];
    const curve = smooth ? smoothCurve : linearCurve;

    for (let i = 0; i < m; i++) {
      const row = rows[i]!;
      const fill = resolved.fill ?? paletteColor(i);
      if (!legendMap.has(row.name)) legendMap.set(row.name, fill);
      const topPts: (readonly [number, number])[] = [];
      const botPts: (readonly [number, number])[] = [];
      let bestT = 0;
      let bestThick = -1;
      let sumVal = 0;
      for (let t = 0; t < n; t++) {
        const px = xAt(t);
        const pyTop = yAt(y1[i]![t]!);
        const pyBot = yAt(y0[i]![t]!);
        topPts.push([px, pyTop]);
        botPts.push([px, pyBot]);
        const thick = pyBot - pyTop;
        if (thick > bestThick) {
          bestThick = thick;
          bestT = t;
        }
        sumVal += row.values[t]!;
      }
      const d = `${curve(topPts, 'M')} ${curve([...botPts].reverse(), 'L')} Z`;
      const hitRing: number[] = [];
      for (const [px, py] of topPts) hitRing.push(round(px), round(py));
      for (let k = botPts.length - 1; k >= 0; k--)
        hitRing.push(round(botPts[k]![0]), round(botPts[k]![1]));
      nodes.push({
        kind: 'path',
        id: `stream-${i}`,
        d,
        hitPolygons: [hitRing],
        style: {
          stroke: theme.background,
          strokeWidth: 0.75,
          ...resolved,
          fill,
          opacity: resolved.opacity ?? 0.92,
        },
        ref: nodeRef(i),
      });
      const anchorX = round(
        bestT === 0 ? xAt(0) + 1 : bestT === n - 1 ? xAt(n - 1) - 1 : xAt(bestT),
      );
      const anchorY = round((yAt(y1[i]![bestT]!) + yAt(y0[i]![bestT]!)) / 2);
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: row.name,
        x: anchorX,
        y: anchorY,
        color: fill,
        kind: 'rect',
        value: sumVal,
      });

      const tw = measurer.measure(row.name, LABEL_FONT).width;
      if (
        bestThick >= 22 &&
        anchorX - tw / 2 >= innerX + 4 &&
        anchorX + tw / 2 <= innerX + innerW - 4
      ) {
        streamLabels.push(middleTextNode(row.name, anchorX, anchorY, contrastText(fill), 'middle'));
      }
    }
    for (const lbl of streamLabels) nodes.push(lbl);
    if (legendMap.size > 1)
      pushGroupLegend(nodes, legendMap, plot, textColor, measurer, showLegend);
    return { nodes, anchors, meta: { seriesId: s.id, type: 'streamgraph', states } };
  },
};
