import type { BoxplotStyle, BoxplotSummary, Category } from '../../api/ordinate-api.js';
import { categoryKey } from '../../data/category.js';
import { invalidOption } from '../../diagnostics/errors.js';
import { unknownMessage } from '../../diagnostics/suggest.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import type { AnyRow, NormalizedDataSource } from '../../normalize/types.js';
import {
  checkArray,
  checkColor,
  checkEnum,
  checkNumber,
  checkObj,
  checkPositive,
  checkSchema,
  checkUnknownKeys,
  defined,
  fail,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import { resolveColor } from '../../theme/theme.js';
import {
  mapCoord,
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { cartesianCompose } from './helpers.js';

const ORIENTATIONS = ['vertical', 'horizontal'] as const;
const BOXPLOT_ENCODE_KEYS = /* @__PURE__ */ words('x min q1 median q3 max');
const BOXPLOT_SUMMARY_KEYS = /* @__PURE__ */ words('min q1 median q3 max outliers');

const BOXPLOT_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  boxWidth: checkPositive,
  medianColor: checkColor,
  whiskerWidth: checkPositive,
  outlierRadius: checkPositive,
};

function validateSummaryOrder(
  min: number,
  q1: number,
  median: number,
  q3: number,
  max: number,
  path: string,
): void {
  if (!(min <= q1 && q1 <= median && median <= q3 && q3 <= max)) {
    invalidOption('Boxplot requires min <= q1 <= median <= q3 <= max', path);
  }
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
  const sorted = Array.from(rawSamples, (v, i) => checkNumber(v, `${path}[${i}]`)).sort(
    (a, b) => a - b,
  );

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
  const min = checkNumber(raw['min'], `${path}.min`);
  const q1 = checkNumber(raw['q1'], `${path}.q1`);
  const median = checkNumber(raw['median'], `${path}.median`);
  const q3 = checkNumber(raw['q3'], `${path}.q3`);
  const max = checkNumber(raw['max'], `${path}.max`);
  validateSummaryOrder(min, q1, median, q3, max, path);
  if (raw['outliers'] !== undefined) {
    const arr = checkArray(raw['outliers'], `${path}.outliers`);
    const outliers = arr.map((v, i) => checkNumber(v, `${path}.outliers[${i}]`));
    return outliers.length > 0
      ? { min, q1, median, q3, max, outliers }
      : { min, q1, median, q3, max };
  }
  return { min, q1, median, q3, max };
}

function checkCategoryValue(value: unknown, path: string): Category {
  if (
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    (value instanceof Date && Number.isFinite(value.getTime()))
  ) {
    return value;
  }
  invalidOption('Expected a string, finite number, or valid Date', path);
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
      formatCell: (spec, table, index, fmt, format) => {
        if (spec.type !== 'boxplot') return '—';
        const e = spec.encode;
        return `Min ${format(table.col(e.min)(index), fmt)} / Q1 ${format(table.col(e.q1)(index), fmt)} / Med ${format(table.col(e.median)(index), fmt)} / Q3 ${format(table.col(e.q3)(index), fmt)} / Max ${format(table.col(e.max)(index), fmt)}`;
      },
    },
    cartesian: true,
    checkStyle: (value, path) =>
      checkSchema(value, BOXPLOT_STYLE_SCHEMA, 'style property', path) as BoxplotStyle,
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'boxplot' ? [spec.encode.low, spec.encode.high] : [],
    initChart: () => new Map<string, number>(),
    parseSeries({ raw, path, axes, axis, chartState }) {
      const orientation =
        raw['orientation'] === undefined
          ? 'vertical'
          : checkEnum(
              raw['orientation'],
              ORIENTATIONS,
              'orientation',
              joinPath(path, 'orientation'),
            );
      const valAxis = orientation === 'horizontal' ? axis!.x : axis!.y;
      const valType = axes[valAxis]?.type;
      if (valType === 'category' || valType === 'time') {
        invalidOption('Boxplot values require linear or log axes', `axes.${valAxis}.type`);
      }
      const groups = chartState as Map<string, number>;
      const key = `${orientation}:${axis!.x}:${axis!.y}`;
      groups.set(key, (groups.get(key) ?? 0) + 1);
      return { specFields: { orientation } };
    },
    parseSource(ctx) {
      const { raw, path, sharedData, sharedKey, recordKey, keysFor, parsed, labels } = ctx;
      const p = (k: string) => joinPath(path, k);
      const dataPath = p('data');
      const encodePath = p('encode');
      const localData = raw['data'];
      const horiz = parsed.specFields?.['orientation'] === 'horizontal';

      if (raw['encode'] !== undefined) {
        if (labels !== undefined) invalidOption("'labels' requires numeric data", 'labels');
        const encoding = checkObj(
          raw['encode'],
          BOXPLOT_ENCODE_KEYS,
          'encoding channel',
          encodePath,
        );
        const rows =
          localData === undefined
            ? sharedData
            : Array.isArray(localData) && localData.every(isPlainObject)
              ? localData
              : invalidOption('Expected an array of records', dataPath);
        if (!rows) invalidOption('Series requires a data source', dataPath);
        const keys = keysFor(rows);
        let dataKey = sharedKey;
        if (raw['dataKey'] !== undefined) {
          dataKey = recordKey(raw['dataKey'], p('dataKey'), rows);
        } else if (localData !== undefined && sharedKey !== undefined) {
          if (keys.includes(sharedKey)) recordKey(sharedKey, 'dataKey', rows);
          else dataKey = undefined;
        }

        const field = (ch: string) => {
          const fp = `${encodePath}.${ch}`;
          const name = encoding[ch];
          if (typeof name !== 'string' || !name) {
            invalidOption('Expected a non-empty string', fp);
          }
          if (keys.length > 0 && !keys.includes(name)) {
            fail('unknown-field', unknownMessage('field', name, keys), fp);
          }
          return name;
        };

        const x = field('x');
        const min = field('min');
        const q1 = field('q1');
        const median = field('median');
        const q3 = field('q3');
        const max = field('max');
        const sourcePath = localData === undefined ? 'data' : dataPath;
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i]!;
          const rowPath = `${sourcePath}[${i}]`;
          const nMin = checkNumber(row[min], `${rowPath}.${min}`);
          const nQ1 = checkNumber(row[q1], `${rowPath}.${q1}`);
          const nMed = checkNumber(row[median], `${rowPath}.${median}`);
          const nQ3 = checkNumber(row[q3], `${rowPath}.${q3}`);
          const nMax = checkNumber(row[max], `${rowPath}.${max}`);
          validateSummaryOrder(nMin, nQ1, nMed, nQ3, nMax, rowPath);
        }
        return {
          source: defined({ kind: 'records', rows, dataKey }) as NormalizedDataSource,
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

      if (raw['dataKey'] !== undefined) {
        invalidOption("'dataKey' requires 'encode'", p('dataKey'));
      }
      if (localData === undefined) {
        invalidOption(
          sharedData !== undefined
            ? "Record data requires 'encode'"
            : 'Series requires a data source',
          sharedData !== undefined ? encodePath : dataPath,
        );
      }
      const dataArr = checkArray(localData, dataPath);
      if (labels !== undefined && labels.length !== dataArr.length) {
        invalidOption(
          `labels length (${labels.length}) must match data length (${dataArr.length})`,
          'labels',
        );
      }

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
          const hasSummaryKey =
            'min' in first || 'q1' in first || 'median' in first || 'q3' in first || 'max' in first;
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
        const cat = labels ? checkCategoryValue(labels[i], `labels[${i}]`) : String(i);
        const outliers = s.outliers;
        const low = outliers?.length ? Math.min(s.min, ...outliers) : s.min;
        const high = outliers?.length ? Math.max(s.max, ...outliers) : s.max;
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
    finalizeSeries(pending, chartState) {
      const spec = pending.spec as Extract<SeriesSpec, { type: 'boxplot' }>;
      const orient = spec.orientation ?? 'vertical';
      if (
        ((chartState as Map<string, number>).get(
          `${orient}:${pending.base.axis!.x}:${pending.base.axis!.y}`,
        ) ?? 0) > 1
      ) {
        return { spec: { ...spec, grouped: true } as SeriesSpec };
      }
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
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex: idx,
      table,
      baseColor,
      states,
      theme,
      plot,
      scales,
      hidden,
      nodeRef,
      adjustments,
    } = ctx;
    if (hidden?.has(s.id) || s.spec.type !== 'boxplot' || !s.axis) {
      return { nodes: [], anchors: [] };
    }

    const bpSpec = s.spec;
    const horiz =
      s.composition.coordinate.type === 'cartesian' && s.composition.coordinate.transpose === true;
    const xBuilt = scales.get(s.axis.x);
    const yBuilt = scales.get(s.axis.y);
    const catBuilt = horiz ? yBuilt : xBuilt;
    const valBuilt = horiz ? xBuilt : yBuilt;
    if (!catBuilt || !valBuilt || (valBuilt.kind !== 'linear' && valBuilt.kind !== 'log')) {
      return { nodes: [], anchors: [] };
    }

    const len = table.rawData.length;
    const catField = horiz ? bpSpec.encode.y : bpSpec.encode.x;
    const getCat = table.col(catField);
    const getMin = table.col(bpSpec.encode.min);
    const getQ1 = table.col(bpSpec.encode.q1);
    const getMed = table.col(bpSpec.encode.median);
    const getQ3 = table.col(bpSpec.encode.q3);
    const getMax = table.col(bpSpec.encode.max);
    const getOutliers = bpSpec.encode.outliers ? table.col(bpSpec.encode.outliers) : undefined;
    const keyAt = table.keyed ? (i: number) => table.keys[i]! : (i: number) => i;

    let rawBand: number;
    if (catBuilt.kind === 'band') {
      rawBand = catBuilt.scale.bandwidth;
    } else {
      const coords: number[] = [];
      for (let i = 0; i < len; i++) {
        const c = mapCoord(catBuilt, getCat(i));
        if (c !== undefined) coords.push(c);
      }
      coords.sort((a, b) => a - b);
      let minGap = Infinity;
      for (let i = 1; i < coords.length; i++) {
        const gap = coords[i]! - coords[i - 1]!;
        if (gap > 0 && gap < minGap) minGap = gap;
      }
      const plotSpan = horiz ? plot.height : plot.width;
      rawBand = Number.isFinite(minGap)
        ? Math.max(4, Math.min(minGap * 0.7, 48))
        : Math.max(8, Math.min(36, plotSpan * 0.25));
    }

    const dodge = adjustments.dodgeBySeries.get(s.id) ?? { peers: [s.id], index: 0, count: 1 };
    const slotGap = dodge.count > 1 ? 2 : 0;
    const slotWidth = Math.max(1, (rawBand - slotGap * (dodge.count - 1)) / dodge.count);

    const rawStyle = s.style as BoxplotStyle | undefined;
    const explicitStyle = resolveStyleColors(rawStyle, theme, `series[${idx}].style`);
    const boxThickness = Math.max(
      1,
      rawStyle?.boxWidth !== undefined ? Math.min(rawStyle.boxWidth, slotWidth) : slotWidth * 0.65,
    );
    const boxFill = explicitStyle.fill ?? baseColor;
    const whiskerStroke = explicitStyle.stroke ?? baseColor;
    const whiskerWidth = rawStyle?.whiskerWidth ?? 1.5;
    const medianColor =
      rawStyle?.medianColor !== undefined
        ? resolveColor(rawStyle.medianColor, theme.tokens, `series[${idx}].style.medianColor`)
        : theme.background;
    const outlierRadius = rawStyle?.outlierRadius ?? 3;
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
    const boxStyle = { fill: boxFill, ...explicitStyle };

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];

    for (let i = 0; i < len; i++) {
      const rawCat = getCat(i);
      const minV = getMin(i);
      const q1V = getQ1(i);
      const medV = getMed(i);
      const q3V = getQ3(i);
      const maxV = getMax(i);
      if (
        typeof minV !== 'number' ||
        typeof q1V !== 'number' ||
        typeof medV !== 'number' ||
        typeof q3V !== 'number' ||
        typeof maxV !== 'number'
      ) {
        continue;
      }

      const pMin = mapCoord(valBuilt, minV);
      const pQ1 = mapCoord(valBuilt, q1V);
      const pMed = mapCoord(valBuilt, medV);
      const pQ3 = mapCoord(valBuilt, q3V);
      const pMax = mapCoord(valBuilt, maxV);
      if (
        pMin === undefined ||
        pQ1 === undefined ||
        pMed === undefined ||
        pQ3 === undefined ||
        pMax === undefined
      ) {
        continue;
      }

      const cStart =
        catBuilt.kind === 'band'
          ? catBuilt.scale(categoryKey(rawCat))
          : (() => {
              const center = mapCoord(catBuilt, rawCat);
              return center === undefined ? undefined : center - rawBand / 2;
            })();
      if (cStart === undefined) continue;

      const slotStart = cStart + dodge.index * (slotWidth + slotGap);
      const boxStart = slotStart + (slotWidth - boxThickness) / 2;
      const center = round(boxStart + boxThickness / 2);

      const rMin = round(pMin);
      const rQ1 = round(pQ1);
      const rMed = round(pMed);
      const rQ3 = round(pQ3);
      const rMax = round(pMax);
      const rBoxStart = round(boxStart);
      const rBoxEnd = round(boxStart + boxThickness);
      const rBoxThick = round(boxThickness);

      const whiskerD = horiz
        ? `M ${rMin} ${round(center - capHalf)} L ${rMin} ${round(center + capHalf)} M ${rMin} ${center} L ${rQ1} ${center} M ${rQ3} ${center} L ${rMax} ${center} M ${rMax} ${round(center - capHalf)} L ${rMax} ${round(center + capHalf)}`
        : `M ${round(center - capHalf)} ${rMax} L ${round(center + capHalf)} ${rMax} M ${center} ${rMax} L ${center} ${rQ3} M ${center} ${rQ1} L ${center} ${rMin} M ${round(center - capHalf)} ${rMin} L ${round(center + capHalf)} ${rMin}`;

      nodes.push({
        kind: 'path',
        id: `whisker-${i}`,
        d: whiskerD,
        style: whiskerStyle,
      });

      const span = Math.abs(pQ3 - pQ1);
      const boxSpan = round(Math.max(1, span));
      const boxLo =
        span < 1 ? round(Math.min(pQ1, pQ3) - (1 - span) / 2) : round(Math.min(pQ1, pQ3));

      nodes.push({
        kind: 'rect',
        x: horiz ? boxLo : rBoxStart,
        y: horiz ? rBoxStart : boxLo,
        width: horiz ? boxSpan : rBoxThick,
        height: horiz ? rBoxThick : boxSpan,
        style: boxStyle,
        ref: nodeRef(i),
      });

      nodes.push({
        kind: 'path',
        id: `median-${i}`,
        d: horiz
          ? `M ${rMed} ${rBoxStart} L ${rMed} ${rBoxEnd}`
          : `M ${rBoxStart} ${rMed} L ${rBoxEnd} ${rMed}`,
        style: medianStyle,
      });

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

      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: keyAt(i),
        x: horiz ? rMed : center,
        y: horiz ? center : rMed,
        color: boxFill,
        kind: 'rect',
        value: medV,
      });
    }

    return {
      nodes,
      anchors,
      origin: { horiz, basePx: round(horiz ? plot.x : plot.y + plot.height) },
      meta: {
        seriesId: s.id,
        type: 'boxplot',
        states,
      },
    };
  },
};
