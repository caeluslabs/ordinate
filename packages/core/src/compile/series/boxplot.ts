import { rectMarks } from './rect-marks.js';
import { summaryRecords, summaryCell, summaryValue } from './summary-fields.js';
import type { BoxplotStyle, BoxplotSummary } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import type { AnyRow } from '../../normalize/types.js';
import {
  isFiniteNum,
  checkArray,
  checkColor,
  checkGraphicStyle,
  checkLabelCount,
  checkNumber,
  checkPositive,
  checkSchema,
  checkUnknownKeys,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { PathNode, SceneStyle } from '../../scene/types.js';
import { styleColor } from './style-color.js';
import { mapCoord, round, type SeriesCompiler } from '../series-compiler.js';
import { cartesianCompiler, cartesianCompose } from './helpers.js';
import { initGroups, parseBand, finalizeGroup, bandSlot, spacedBand } from './bands.js';

// Keep the path serializable and expose the same SVG data to animation and
// export, without allocating strings or closures per box on a Canvas draw.
const segmentData = {
  enumerable: true,
  get(this: { segments: readonly number[] }) {
    const parts = this.segments;
    let d = '';
    for (let i = 0; i < parts.length; i += 4)
      d += `${i ? ' ' : ''}M ${parts[i]} ${parts[i + 1]} L ${parts[i + 2]} ${parts[i + 3]}`;
    return d;
  },
};
function segmentPath(id: string, segments: number[], style: SceneStyle, dense: boolean): PathNode {
  // Preserve normal stroke antialiasing when each box has its own pixel band.
  if (!dense) return { kind: 'path', id, style, d: segmentData.get.call({ segments }) };
  const node: Omit<PathNode, 'd'> = { kind: 'path', id, segments, style };
  return Object.defineProperty(node, 'd', segmentData) as PathNode;
}

const BOXPLOT_ENCODE_KEYS = /* @__PURE__ */ words('x min q1 median q3 max');
const SUMMARY_FIELDS = { min: 'min', q1: 'q1', median: 'median', q3: 'q3', max: 'max' };
const BOXPLOT_SUMMARY_KEYS = /* @__PURE__ */ words('min q1 median q3 max outliers');

const BOXPLOT_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  boxWidth: checkPositive,
  medianColor: checkColor,
  whiskerWidth: checkPositive,
  outlierRadius: checkPositive,
};

function validateBox(
  raw: AnyRow,
  fields: Record<Exclude<(typeof BOXPLOT_ENCODE_KEYS)[number], 'x'>, string>,
  path: string,
) {
  const min = summaryValue(raw, fields.min, path);
  const q1 = summaryValue(raw, fields.q1, path);
  const median = summaryValue(raw, fields.median, path);
  const q3 = summaryValue(raw, fields.q3, path);
  const max = summaryValue(raw, fields.max, path);
  if (!(min <= q1 && q1 <= median && median <= q3 && q3 <= max)) {
    invalidOption('Boxplot requires min <= q1 <= median <= q3 <= max', path);
  }
  return { min, q1, median, q3, max };
}

/**
 * Computes R-7 quartiles and Tukey 1.5×IQR whisker bounds and outliers from raw observations.
 */
export function computeBoxplotSummary(
  rawSamples: readonly unknown[],
  path = 'data',
): BoxplotSummary {
  if (!Array.isArray(rawSamples) || rawSamples.length === 0) {
    invalidOption('Boxplot sample array must be non-empty', path);
  }
  const sorted = new Array<number>(rawSamples.length);
  for (let i = 0; i < sorted.length; i++) {
    const v: unknown = rawSamples[i];
    sorted[i] = isFiniteNum(v) ? v : checkNumber(v, `${path}[${i}]`);
  }
  // Small samples avoid a comparator and sort scratch space per category.
  if (sorted.length <= 16) {
    for (let i = 1; i < sorted.length; i++) {
      const v = sorted[i]!;
      let j = i;
      while (j > 0 && sorted[j - 1]! > v) {
        sorted[j] = sorted[j - 1]!;
        j--;
      }
      sorted[j] = v;
    }
  } else sorted.sort((a, b) => a - b);
  const quantile = (p: number): number => {
    const h = (sorted.length - 1) * p;
    const lo = Math.floor(h);
    const hi = Math.ceil(h);
    const a = sorted[lo]!;
    const b = sorted[hi]!;
    const t = h - lo;
    return a < 0 && b > 0 ? a * (1 - t) + b * t : a + t * (b - a);
  };

  const q1 = quantile(0.25);
  const median = quantile(0.5);
  const q3 = quantile(0.75);
  const iqr = q3 - q1;
  const loFence = q1 - 1.5 * iqr;
  const hiFence = q3 + 1.5 * iqr;

  let min = Infinity;
  let max = -Infinity;
  const outliers: number[] = [];
  for (const v of sorted) {
    if (v < loFence || v > hiFence) {
      outliers.push(v);
    } else {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  // Guard extreme skewed distributions where all in-fence observations lie on one side of a quartile.
  if (!Number.isFinite(min) || min > q1) min = q1;
  if (!Number.isFinite(max) || max < q3) max = q3;
  return outliers.length > 0
    ? { min, q1, median, q3, max, outliers }
    : { min, q1, median, q3, max };
}

function parseSummaryObject(raw: AnyRow, path: string): BoxplotSummary {
  checkUnknownKeys(raw, BOXPLOT_SUMMARY_KEYS, 'boxplot summary', path);
  const summary = validateBox(raw, SUMMARY_FIELDS, path);
  if (raw['outliers'] !== undefined) {
    const arr = checkArray(raw['outliers'], `${path}.outliers`);
    if (arr.length)
      return { ...summary, outliers: arr.map((v, i) => checkNumber(v, `${path}.outliers[${i}]`)) };
  }
  return summary;
}

/** Registered Scene IR compiler for cartesian `boxplot` series. */
export const boxplotSeriesCompiler: SeriesCompiler = {
  type: 'boxplot',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis orientation'),
    traits: {
      dodge: true,
      clipBounded: true,
      acceptsLabels: true,
      valueHeader: 'Summary',
      formatCell: /* @__PURE__ */ summaryCell('boxplot', BOXPLOT_ENCODE_KEYS, 'Min Q1 Med Q3 Max'),
    },
    cartesian: true,
    checkStyle: (value, path) =>
      checkSchema(value, BOXPLOT_STYLE_SCHEMA, 'style property', path) as BoxplotStyle,
    checkStateStyle: checkGraphicStyle,
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'boxplot' ? [spec.encode.low, spec.encode.high] : [],
    initChart: initGroups,
    parseSeries: (ctx) => parseBand(ctx, 'boxplot'),
    finalizeSeries: finalizeGroup,
    parseSource(ctx) {
      const { raw, path, parsed, labels } = ctx;
      const p = (k: string) => joinPath(path, k);
      const dataPath = p('data');
      const encodePath = p('encode');

      const horiz = parsed.specFields?.['orientation'] === 'horizontal';

      if (raw['encode'] !== undefined) {
        if (labels !== undefined && path === '')
          invalidOption("'labels' requires numeric data", 'labels');
        const { source, fields } = summaryRecords(ctx, BOXPLOT_ENCODE_KEYS, validateBox);
        const { x, min, q1, median, q3, max } = fields;
        return {
          source,
          encode: {
            x: horiz ? median : x,
            y: horiz ? x : median,
            min,
            q1,
            median,
            q3,
            max,
            low: min,
            high: max,
          },
        };
      }

      const dataArr = ctx.readArray();
      checkLabelCount(labels, dataArr.length);

      const summaries: BoxplotSummary[] = [];
      if (dataArr.length > 0) {
        const first = dataArr[0];
        if (Array.isArray(first)) {
          for (let i = 0; i < dataArr.length; i++) {
            const el = dataArr[i];
            if (!Array.isArray(el)) {
              invalidOption('Expected an array of sample numbers', `${dataPath}[${i}]`);
            }
            summaries.push(computeBoxplotSummary(el, `${dataPath}[${i}]`));
          }
        } else if (isPlainObject(first)) {
          const hasSummaryKey = BOXPLOT_ENCODE_KEYS.slice(1).some((key) => key in first);
          if (!hasSummaryKey) {
            invalidOption("Record data requires 'encode'", encodePath);
          }
          for (let i = 0; i < dataArr.length; i++) {
            const el = dataArr[i];
            if (!isPlainObject(el)) {
              invalidOption('Expected a BoxplotSummary object', `${dataPath}[${i}]`);
            }
            summaries.push(parseSummaryObject(el, `${dataPath}[${i}]`));
          }
        } else {
          invalidOption('Expected sample arrays or BoxplotSummary objects', dataPath);
        }
      }

      const rows: AnyRow[] = summaries.map((s, i) => {
        const cat = labels ? labels[i]! : String(i);
        const outliers = s.outliers;
        let low = s.min,
          high = s.max;
        if (outliers)
          for (const value of outliers) {
            if (value < low) low = value;
            if (value > high) high = value;
          }
        return {
          __cat: cat,
          __min: s.min,
          __q1: s.q1,
          __median: s.median,
          __q3: s.q3,
          __max: s.max,
          ...(outliers !== undefined && { __outliers: outliers }),
          __low: low,
          __high: high,
        };
      });

      return {
        source: { kind: 'records', rows, rawData: summaries },
        encode: {
          x: horiz ? '__median' : '__cat',
          y: horiz ? '__cat' : '__median',
          min: '__min',
          q1: '__q1',
          median: '__median',
          q3: '__q3',
          max: '__max',
          low: '__low',
          high: '__high',
          outliers: '__outliers',
        },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'boxplot' }>;
      const horiz = spec.orientation === 'horizontal';
      const e = spec.encode;
      return cartesianCompose(
        [
          { type: 'line', encode: { x: horiz ? e.max : e.x, y: horiz ? e.y : e.max } },
          {
            type: 'rect',
            encode: horiz ? { x: e.q1, x2: e.q3, y: e.y } : { x: e.x, y: e.q1, y2: e.q3 },
          },
          { type: 'point', encode: { x: horiz ? e.median : e.x, y: horiz ? e.y : e.median } },
        ],
        spec.grouped ? [{ type: 'dodge' }] : [],
        horiz,
      );
    },
  },
  compile: /* @__PURE__ */ cartesianCompiler(
    'boxplot',
    (ctx, bpSpec, catBuilt, valBuilt, horiz) => {
      const { table, series: s, theme, plot, baseColor } = ctx;
      if (valBuilt.kind !== 'linear' && valBuilt.kind !== 'log') return;
      const catField = horiz ? bpSpec.encode.y : bpSpec.encode.x;
      const getMin = table.col(bpSpec.encode.min);
      const getQ1 = table.col(bpSpec.encode.q1);
      const getMed = table.col(bpSpec.encode.median);
      const getQ3 = table.col(bpSpec.encode.q3);
      const getMax = table.col(bpSpec.encode.max);
      const getOutliers = bpSpec.encode.outliers ? table.col(bpSpec.encode.outliers) : undefined;

      const {
        len,
        thickness: slotWidth,
        position,
      } = bandSlot(ctx, catBuilt, horiz, catField, spacedBand);

      const rawStyle = s.style as BoxplotStyle | undefined;
      const marks = rectMarks(ctx, horiz, horiz ? plot.x : plot.y + plot.height, {
        corners: 'none',
        minSpan: 1,
      });
      const { explicitStyle, nodes } = marks;
      const boxThickness = Math.max(
        1,
        rawStyle?.boxWidth !== undefined
          ? Math.min(rawStyle.boxWidth, slotWidth)
          : slotWidth * 0.65,
      );

      const whiskerStroke = explicitStyle.stroke ?? baseColor;
      const whiskerWidth = rawStyle?.whiskerWidth ?? 1.5;
      const medianColor = styleColor(ctx, 'medianColor', theme.background);
      const outlierRadius = rawStyle?.outlierRadius ?? 3;
      const dense = len > (horiz ? plot.height : plot.width);
      const capHalf = round(Math.max(2, boxThickness * 0.35));

      const whiskerStyle = {
        stroke: whiskerStroke,
        strokeWidth: whiskerWidth,
        ...(explicitStyle.opacity !== undefined && { opacity: explicitStyle.opacity }),
      };
      const medianStyle = {
        stroke: medianColor,
        strokeWidth: Math.max(2, whiskerWidth),
        ...(explicitStyle.opacity !== undefined && { opacity: explicitStyle.opacity }),
      };
      const outlierStyle = {
        fill: theme.background,
        stroke: whiskerStroke,
        strokeWidth: 1.5,
        ...(explicitStyle.opacity !== undefined && { opacity: explicitStyle.opacity }),
      };
      for (let i = 0; i < len; i++) {
        const medV = getMed(i);
        if (!isFiniteNum(medV)) continue;
        const pMin = mapCoord(valBuilt, getMin(i));
        const pQ1 = mapCoord(valBuilt, getQ1(i));
        const pMed = mapCoord(valBuilt, medV);
        const pQ3 = mapCoord(valBuilt, getQ3(i));
        const pMax = mapCoord(valBuilt, getMax(i));
        if (
          pMin === undefined ||
          pQ1 === undefined ||
          pMed === undefined ||
          pQ3 === undefined ||
          pMax === undefined
        ) {
          continue;
        }

        const slotStart = position(i);
        if (slotStart === undefined) continue;

        const boxStart = slotStart + (slotWidth - boxThickness) / 2;
        const center = round(boxStart + boxThickness / 2);

        const rMin = round(pMin);
        const rQ1 = round(pQ1);
        const rMed = round(pMed);
        const rQ3 = round(pQ3);
        const rMax = round(pMax);
        const rBoxStart = round(boxStart);
        const rBoxEnd = round(boxStart + boxThickness);

        const a = round(center - capHalf),
          b = round(center + capHalf);
        const segments = horiz
          ? [
              rMin,
              a,
              rMin,
              b,
              rMin,
              center,
              rQ1,
              center,
              rQ3,
              center,
              rMax,
              center,
              rMax,
              a,
              rMax,
              b,
            ]
          : [
              a,
              rMax,
              b,
              rMax,
              center,
              rMax,
              center,
              rQ3,
              center,
              rQ1,
              center,
              rMin,
              a,
              rMin,
              b,
              rMin,
            ];
        const median = horiz ? [rMed, rBoxStart, rMed, rBoxEnd] : [rBoxStart, rMed, rBoxEnd, rMed];

        nodes.push(segmentPath(`whisker-${i}`, segments, whiskerStyle, dense));
        const anchor = marks.add(i, boxStart, boxThickness, pQ1, pQ3, medV);
        anchor.x = horiz ? rMed : center;
        anchor.y = horiz ? center : rMed;
        nodes.push(segmentPath(`median-${i}`, median, medianStyle, dense));
        const outliers = getOutliers?.(i);
        if (Array.isArray(outliers)) {
          for (let j = 0; j < outliers.length; j++) {
            const ov = outliers[j];
            const pOut = mapCoord(valBuilt, ov);
            if (pOut === undefined) continue;
            nodes.push({
              kind: 'circle',
              id: `outlier-${i}-${j}`,
              cx: horiz ? round(pOut) : center,
              cy: horiz ? center : round(pOut),
              r: outlierRadius,
              style: outlierStyle,
            });
          }
        }
      }
      return marks.finish();
    },
  ),
};
