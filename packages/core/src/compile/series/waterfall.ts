import { linearBaseline, cartesianCompiler } from './helpers.js';
import { rectMarks } from './rect-marks.js';
import type { Category, WaterfallStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import type { AnyRow, NormalizedDataSource } from '../../normalize/types.js';
import {
  isFiniteNum,
  checkCategory,
  checkBool,
  checkColor,
  checkGraphicStyle,
  checkNumber,
  checkObj,
  checkSchema,
  defined,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  vNum0,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import { styleColor } from './style-color.js';
import { resolveStyleColors, round, type SeriesCompiler } from '../series-compiler.js';
import { initGroups, parseBand, finalizeGroup, bandSlot } from './bands.js';

const WATERFALL_ENCODE_KEYS = /* @__PURE__ */ words('x y total');
const WATERFALL_ITEM_KEYS = /* @__PURE__ */ words('name value total');

const WATERFALL_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  borderRadius: vNum0,
  positiveColor: checkColor,
  negativeColor: checkColor,
  totalColor: checkColor,
  connector: (v, p) => (typeof v === 'boolean' ? v : checkGraphicStyle(v, p)),
};

/** Registered Scene IR compiler for cartesian `waterfall` series. */
export const waterfallSeriesCompiler: SeriesCompiler = {
  type: 'waterfall',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis orientation'),
    traits: {
      dodge: true,
      includeZero: true,
      linearValue: true,
      clipBounded: true,
      acceptsLabels: true,
      readValue: (spec, table) => {
        if (spec.type !== 'waterfall') return () => null;
        const val = 'orientation' in spec && spec.orientation === 'horizontal' ? 'x' : 'y';
        const getDelta = table.col(spec.encode.delta);
        const getEnd = table.col(spec.encode[val === 'x' ? 'x2' : 'y2']!);
        const getTotal = table.col(spec.encode.total);
        return (i) => {
          const v = getTotal(i) ? getEnd(i) : getDelta(i);
          return isFiniteNum(v) ? v : null;
        };
      },
      formatCell: (spec, table, index, fmt, format) => {
        if (spec.type !== 'waterfall') return '—';
        const val = 'orientation' in spec && spec.orientation === 'horizontal' ? 'x' : 'y';
        const delta = table.col(spec.encode.delta)(index);
        const end = table.col(spec.encode[val === 'x' ? 'x2' : 'y2']!)(index);
        const isTotal = Boolean(table.col(spec.encode.total)(index));
        if (end === null || (!isTotal && delta === null)) return '—';
        if (isTotal) return `Total ${format(end, fmt)}`;
        const sign = typeof delta === 'number' && delta > 0 ? '+' : '';
        return `${sign}${format(delta, fmt)} (Total ${format(end, fmt)})`;
      },
    },
    cartesian: true,
    checkStyle: (value, path) =>
      checkSchema(value, WATERFALL_STYLE_SCHEMA, 'style property', path) as WaterfallStyle,
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'waterfall'
        ? [(spec.orientation === 'horizontal' ? spec.encode.x2 : spec.encode.y2)!]
        : [],
    initChart: initGroups,
    parseSeries: (ctx) => parseBand(ctx, 'waterfall'),
    finalizeSeries: finalizeGroup,
    parseSource(ctx) {
      const { raw, path, parsed, labels } = ctx;
      const horiz = parsed.specFields?.['orientation'] === 'horizontal';
      const p = (k: string) => joinPath(path, k);
      const dataPath = p('data');

      const makeEncode = () =>
        horiz
          ? { x: '__start', x2: '__end', y: '__cat', delta: '__delta', total: '__total' }
          : { x: '__cat', y: '__start', y2: '__end', delta: '__delta', total: '__total' };

      let running = 0;
      const pushStep = (
        rows: AnyRow[],
        cat: Category,
        rawVal: unknown,
        isTotal: boolean,
        valPath: string,
        extra?: AnyRow,
      ) => {
        if (isTotal) {
          if (rawVal !== undefined && rawVal !== null) checkNumber(rawVal, valPath);
          rows.push({
            __cat: cat,
            __start: 0,
            __end: running,
            __delta: null,
            __total: true,
            ...extra,
          });
          return;
        }
        if (rawVal === null) {
          rows.push({
            __cat: cat,
            __start: null,
            __end: null,
            __delta: null,
            __total: false,
            ...extra,
          });
          return;
        }
        const delta = checkNumber(rawVal, valPath);
        const start = running;
        running = checkNumber(running + delta, valPath);
        rows.push({
          __cat: cat,
          __start: start,
          __end: running,
          __delta: delta,
          __total: false,
          ...extra,
        });
      };

      if (raw['encode'] !== undefined) {
        if (labels !== undefined) invalidOption("'labels' requires numeric data", 'labels');
        const { rows, dataKey, field, sourcePath, encoding } =
          ctx.readRecords(WATERFALL_ENCODE_KEYS);
        const xField = field('x');
        const yField = field('y');
        const totalField = encoding['total'] !== undefined ? field('total') : undefined;

        const stepRows: AnyRow[] = [];
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i]!;
          const cat = checkCategory(row[xField], `${sourcePath}[${i}].${xField}`);
          const isTotal =
            totalField !== undefined
              ? checkBool(row[totalField], false, `${sourcePath}[${i}].${totalField}`)
              : false;
          pushStep(
            stepRows,
            cat,
            row[yField],
            isTotal,
            `${sourcePath}[${i}].${yField}`,
            dataKey !== undefined ? { [dataKey]: row[dataKey] } : undefined,
          );
        }
        return {
          source: defined({
            kind: 'records',
            rows: stepRows,
            rawData: rows,
            dataKey,
          }) as NormalizedDataSource,
          encode: makeEncode(),
        };
      }

      const dataArr = ctx.readArray();
      if (labels !== undefined && labels.length !== dataArr.length) {
        invalidOption(
          `labels length (${labels.length}) must match data length (${dataArr.length})`,
          'labels',
        );
      }

      const stepRows: AnyRow[] = [];
      if (dataArr.length > 0 && isPlainObject(dataArr[0])) {
        for (let i = 0; i < dataArr.length; i++) {
          const el = checkObj(
            dataArr[i],
            WATERFALL_ITEM_KEYS,
            'waterfall item',
            `${dataPath}[${i}]`,
          );
          const name = el['name'];
          if (name !== undefined && (typeof name !== 'string' || !name)) {
            invalidOption('Expected a non-empty string', `${dataPath}[${i}].name`);
          }
          const isTotal = checkBool(el['total'], false, `${dataPath}[${i}].total`);
          const cat = name ?? (labels ? labels[i]! : String(i));
          pushStep(stepRows, cat, el['value'], isTotal, `${dataPath}[${i}].value`);
        }
      } else {
        for (let i = 0; i < dataArr.length; i++) {
          const el = dataArr[i];
          if (isPlainObject(el)) {
            invalidOption('Expected a finite number or null', `${dataPath}[${i}]`);
          }
          const cat = labels ? labels[i]! : String(i);
          pushStep(stepRows, cat, el, false, `${dataPath}[${i}]`);
        }
      }

      return {
        source: { kind: 'records', rows: stepRows, rawData: dataArr },
        encode: makeEncode(),
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'waterfall' }>;
      const horiz = spec.orientation === 'horizontal';
      return {
        coordinate: horiz ? { type: 'cartesian', transpose: true } : { type: 'cartesian' },
        transforms: [{ type: 'cumulative', field: spec.encode.delta }],
        ...(spec.grouped && { adjustments: [{ type: 'dodge' }] }),
        marks: [
          {
            type: 'rect',
            encode: horiz
              ? { x: spec.encode.x, x2: spec.encode.x2!, y: spec.encode.y }
              : { x: spec.encode.x, y: spec.encode.y, y2: spec.encode.y2! },
          },
        ],
      };
    },
  },
  compile: /* @__PURE__ */ cartesianCompiler(
    'waterfall',
    (ctx, wfSpec, catBuilt, valBuilt, horiz) => {
      const { table, series: s, theme, seriesIndex: idx, baseColor } = ctx;
      if (valBuilt.kind !== 'linear') return;
      const catField = horiz ? wfSpec.encode.y : wfSpec.encode.x;
      const startField = horiz ? wfSpec.encode.x : wfSpec.encode.y;
      const endField = (horiz ? wfSpec.encode.x2 : wfSpec.encode.y2)!;
      const len = table.rawData.length;
      const getCat = table.col(catField);
      const getStart = table.col(startField);
      const getEnd = table.col(endField);
      const getDelta = table.col(wfSpec.encode.delta);
      const getTotal = table.col(wfSpec.encode.total);

      const { thickness: barThickness, position } = bandSlot(ctx, catBuilt, horiz);

      const wfStyle = s.style as WaterfallStyle | undefined;
      const positiveColor = styleColor(ctx, 'positiveColor', '#16a34a');
      const negativeColor = styleColor(ctx, 'negativeColor', '#dc2626');
      const totalColor = styleColor(ctx, 'totalColor', baseColor);
      const connectorCfg = wfStyle?.connector;
      const connectorStyle =
        connectorCfg === false
          ? undefined
          : {
              ...(theme.tokens.border !== undefined && { stroke: theme.tokens.border }),
              strokeWidth: 1,
              lineDash: [3, 3] as readonly number[],
              ...(typeof connectorCfg === 'object' && connectorCfg !== null
                ? resolveStyleColors(connectorCfg, theme, `series[${idx}].style.connector`)
                : {}),
            };

      const basePx = linearBaseline(valBuilt.scale);
      const marks = rectMarks(ctx, horiz, basePx, { roundCenter: true });
      const connectorNodes: SceneNode[] = [];
      let prev: { readonly pEnd: number; readonly pos: number } | undefined;

      for (let i = 0; i < len; i++) {
        const start = getStart(i);
        const end = getEnd(i);
        if (!isFiniteNum(start) || !isFiniteNum(end)) {
          prev = undefined;
          continue;
        }

        const rawCat = getCat(i);
        const pos = position(rawCat);
        if (pos === undefined) {
          prev = undefined;
          continue;
        }

        const p0 = valBuilt.scale(start);
        const p1 = valBuilt.scale(end);
        const isTotal = Boolean(getTotal(i));
        const delta = getDelta(i);
        const semanticFill = isTotal
          ? totalColor
          : typeof delta === 'number' && delta < 0
            ? negativeColor
            : positiveColor;

        if (connectorStyle && prev) {
          const fromEdge = round(pos >= prev.pos ? prev.pos + barThickness : prev.pos);
          const toEdge = round(pos >= prev.pos ? pos : pos + barThickness);
          const connPos = round(prev.pEnd);
          connectorNodes.push({
            kind: 'path',
            id: `connector-${i}`,
            d: horiz
              ? `M ${connPos} ${fromEdge} L ${connPos} ${toEdge}`
              : `M ${fromEdge} ${connPos} L ${toEdge} ${connPos}`,
            style: connectorStyle,
          });
        }
        prev = { pEnd: p1, pos };

        marks.add(
          i,
          pos,
          barThickness,
          p0,
          p1,
          isTotal ? end : typeof delta === 'number' ? delta : end,
          semanticFill,
        );
      }
      return marks.finish(connectorNodes);
    },
  ),
};
