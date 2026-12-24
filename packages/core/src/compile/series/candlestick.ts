import { summaryRecords, summaryCell, summaryValue } from './summary-fields.js';
import { rectMarks } from './rect-marks.js';
import type { CandlestickStyle, OhlcStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import type { AnyRow } from '../../normalize/types.js';
import {
  checkCategory,
  checkColor,
  checkNumber,
  checkPositive,
  styleValidator,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  vNum0,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import { styleColor } from './style-color.js';
import { mapCoord, round, type DatumAnchor, type SeriesCompiler } from '../series-compiler.js';
import { cartesianCompiler, cartesianCompose, checkBarPieStyle } from './helpers.js';
import { bandNormalizer, bandSlot, spacedBand } from './bands.js';

const CANDLESTICK_ENCODE_KEYS = /* @__PURE__ */ words('x open high low close');

const CANDLESTICK_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  risingColor: checkColor,
  fallingColor: checkColor,
  wickWidth: checkPositive,
  borderRadius: vNum0,
};

function validateCandle(
  row: AnyRow,
  fields: Record<Exclude<(typeof CANDLESTICK_ENCODE_KEYS)[number], 'x'>, string>,
  path: string,
) {
  validateOhlc(
    summaryValue(row, fields.open, path),
    summaryValue(row, fields.high, path),
    summaryValue(row, fields.low, path),
    summaryValue(row, fields.close, path),
    `${path}.${fields.high}`,
    `${path}.${fields.low}`,
  );
}

function validateOhlc(
  open: number,
  high: number,
  low: number,
  close: number,
  highPath: string,
  lowPath: string,
) {
  if (low > Math.min(open, close)) {
    invalidOption('Candlestick low must be <= min(open, close)', lowPath);
  }
  if (high < Math.max(open, close)) {
    invalidOption('Candlestick high must be >= max(open, close)', highPath);
  }
}

/** Registered Scene IR compiler for cartesian `candlestick` series. */
export const candlestickSeriesCompiler: SeriesCompiler = {
  type: 'candlestick',
  normalizer: /* @__PURE__ */ bandNormalizer('candlestick', {
    traits: {
      dodge: true,
      clipBounded: true,
      valueHeader: 'OHLC',
      formatCell: /* @__PURE__ */ summaryCell('candlestick', CANDLESTICK_ENCODE_KEYS, 'O H L C'),
    },
    checkStyle: /* @__PURE__ */ styleValidator(CANDLESTICK_STYLE_SCHEMA),
    checkStateStyle: checkBarPieStyle,
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'candlestick' ? [spec.encode.low, spec.encode.high] : [],
    parseSource(ctx) {
      const { raw, path } = ctx;
      const p = (k: string) => joinPath(path, k);
      const dataPath = p('data');
      const encodePath = p('encode');

      if (raw['encode'] !== undefined) {
        const { source, fields } = summaryRecords(ctx, CANDLESTICK_ENCODE_KEYS, validateCandle);

        return { source, encode: { ...fields, y: fields.close } };
      }

      const dataArr = ctx.readArray();
      if (dataArr.length > 0 && isPlainObject(dataArr[0])) {
        invalidOption("Record data requires 'encode'", encodePath);
      }
      const rows: AnyRow[] = [];
      for (let i = 0; i < dataArr.length; i++) {
        const el = dataArr[i];
        if (!Array.isArray(el) || el.length !== 5) {
          invalidOption('Expected [x, open, high, low, close] tuple', `${dataPath}[${i}]`);
        }
        const at = `${dataPath}[${i}]`;
        const __x = checkCategory(el[0], `${at}[0]`);
        const __open = checkNumber(el[1], `${at}[1]`);
        const __high = checkNumber(el[2], `${at}[2]`);
        const __low = checkNumber(el[3], `${at}[3]`);
        const __close = checkNumber(el[4], `${at}[4]`);
        validateOhlc(__open, __high, __low, __close, `${at}[2]`, `${at}[3]`);
        rows.push({ __x, __open, __high, __low, __close });
      }
      return {
        source: { kind: 'records', rows, rawData: dataArr },
        encode: {
          x: '__x',
          y: '__close',
          open: '__open',
          high: '__high',
          low: '__low',
          close: '__close',
        },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'candlestick' }>;
      return cartesianCompose(
        [
          { type: 'line', encode: { x: spec.encode.x, y: spec.encode.high } },
          {
            type: 'rect',
            encode: { x: spec.encode.x, y: spec.encode.open, y2: spec.encode.close },
          },
        ],
        spec.grouped ? [{ type: 'dodge' }] : [],
      );
    },
  }),
  compile: /* @__PURE__ */ cartesianCompiler('candlestick', (ctx, csSpec, xBuilt, yBuilt) => {
    const { table, series: s, plot } = ctx;
    if (yBuilt.kind !== 'linear' && yBuilt.kind !== 'log') return;
    const getOpen = table.col(csSpec.encode.open);
    const getHigh = table.col(csSpec.encode.high);
    const getLow = table.col(csSpec.encode.low);
    const getClose = table.col(csSpec.encode.close);

    const {
      len,
      thickness: bodyWidth,
      position,
    } = bandSlot(ctx, xBuilt, false, csSpec.encode.x, spacedBand);

    const rawStyle = s.style as CandlestickStyle | undefined;
    const marks = rectMarks(ctx, false, plot.y + plot.height, {
      corners: 'both',
      minSpan: 1,
      roundCenter: true,
    });
    const { explicitStyle, nodes } = marks;
    const risingColor = styleColor(ctx, 'risingColor', '#16a34a');
    const fallingColor = styleColor(ctx, 'fallingColor', '#dc2626');
    const wickWidth = rawStyle?.wickWidth ?? 1.5;
    for (let i = 0; i < len; i++) {
      const open = getOpen(i) as number;
      const high = getHigh(i) as number;
      const low = getLow(i) as number;
      const close = getClose(i) as number;
      const yOpen = mapCoord(yBuilt, open);
      const yHigh = mapCoord(yBuilt, high);
      const yLow = mapCoord(yBuilt, low);
      const yClose = mapCoord(yBuilt, close);
      if (
        yOpen === undefined ||
        yHigh === undefined ||
        yLow === undefined ||
        yClose === undefined
      ) {
        continue;
      }

      const rx = position(i);
      if (rx === undefined) continue;

      const cx = round(rx + bodyWidth / 2);
      const candleColor = close >= open ? risingColor : fallingColor;

      nodes.push({
        kind: 'path',
        id: `wick-${i}`,
        d: `M ${cx} ${round(yHigh)} L ${cx} ${round(yLow)}`,
        style: {
          stroke: explicitStyle.stroke ?? candleColor,
          strokeWidth: wickWidth,
          ...(explicitStyle.opacity !== undefined && { opacity: explicitStyle.opacity }),
        },
      });

      marks.add(i, rx, bodyWidth, yOpen, yClose, close, candleColor).x = cx;
    }
    return marks.finish();
  }),
};

const OHLC_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  risingColor: checkColor,
  fallingColor: checkColor,
  lineWidth: checkPositive,
  tickWidth: checkPositive,
};

/** Registered Scene IR compiler for cartesian `ohlc` bar series. */
export const ohlcSeriesCompiler: SeriesCompiler = {
  type: 'ohlc',
  normalizer: /* @__PURE__ */ bandNormalizer('ohlc', {
    traits: {
      dodge: true,
      clipBounded: true,
      valueHeader: 'OHLC',
      formatCell: /* @__PURE__ */ summaryCell('ohlc', CANDLESTICK_ENCODE_KEYS, 'O H L C'),
    },
    checkStyle: /* @__PURE__ */ styleValidator(OHLC_STYLE_SCHEMA),
    checkStateStyle: /* @__PURE__ */ styleValidator(OHLC_STYLE_SCHEMA),
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'ohlc' ? [spec.encode.low, spec.encode.high] : [],
    parseSource(ctx) {
      const { raw, path } = ctx;
      const p = (k: string) => joinPath(path, k);
      const dataPath = p('data');
      if (raw['encode'] !== undefined) {
        const { source, fields } = summaryRecords(ctx, CANDLESTICK_ENCODE_KEYS, validateCandle);
        return { source, encode: { ...fields, y: fields.close } };
      }
      const dataArr = ctx.readArray();
      if (dataArr.length > 0 && isPlainObject(dataArr[0])) {
        invalidOption("Record data requires 'encode'", p('encode'));
      }
      const rows: AnyRow[] = [];
      for (let i = 0; i < dataArr.length; i++) {
        const el = dataArr[i];
        if (!Array.isArray(el) || el.length !== 5) {
          invalidOption('Expected [x, open, high, low, close] tuple', `${dataPath}[${i}]`);
        }
        const at = `${dataPath}[${i}]`;
        const __x = checkCategory(el[0], `${at}[0]`);
        const __open = checkNumber(el[1], `${at}[1]`);
        const __high = checkNumber(el[2], `${at}[2]`);
        const __low = checkNumber(el[3], `${at}[3]`);
        const __close = checkNumber(el[4], `${at}[4]`);
        validateOhlc(__open, __high, __low, __close, `${at}[2]`, `${at}[3]`);
        rows.push({ __x, __open, __high, __low, __close });
      }
      return {
        source: { kind: 'records', rows, rawData: dataArr },
        encode: {
          x: '__x',
          y: '__close',
          open: '__open',
          high: '__high',
          low: '__low',
          close: '__close',
        },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'ohlc' }>;
      return cartesianCompose(
        [{ type: 'line', encode: { x: spec.encode.x, y: spec.encode.high } }],
        spec.grouped ? [{ type: 'dodge' }] : [],
      );
    },
  }),
  compile: /* @__PURE__ */ cartesianCompiler('ohlc', (ctx, spec, xBuilt, yBuilt) => {
    const { table, series: s, states, nodeRef } = ctx;
    if (yBuilt.kind !== 'linear' && yBuilt.kind !== 'log') return;
    const getOpen = table.col(spec.encode.open);
    const getHigh = table.col(spec.encode.high);
    const getLow = table.col(spec.encode.low);
    const getClose = table.col(spec.encode.close);
    const {
      len,
      thickness: bodyWidth,
      position,
    } = bandSlot(ctx, xBuilt, false, spec.encode.x, spacedBand);
    const rawStyle = s.style as OhlcStyle | undefined;
    const risingColor = styleColor(ctx, 'risingColor', '#16a34a');
    const fallingColor = styleColor(ctx, 'fallingColor', '#dc2626');
    const lineWidth = rawStyle?.lineWidth ?? 2;
    const tick = Math.max(3, rawStyle?.tickWidth ?? Math.min(8, bodyWidth * 0.45));
    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    for (let i = 0; i < len; i++) {
      const open = getOpen(i) as number;
      const high = getHigh(i) as number;
      const low = getLow(i) as number;
      const close = getClose(i) as number;
      const yOpen = mapCoord(yBuilt, open);
      const yHigh = mapCoord(yBuilt, high);
      const yLow = mapCoord(yBuilt, low);
      const yClose = mapCoord(yBuilt, close);
      if (
        yOpen === undefined ||
        yHigh === undefined ||
        yLow === undefined ||
        yClose === undefined
      ) {
        continue;
      }
      const rx = position(i);
      if (rx === undefined) continue;
      const cx = round(rx + bodyWidth / 2);
      const color = close >= open ? risingColor : fallingColor;
      const d = `M ${cx} ${round(yHigh)} L ${cx} ${round(yLow)} M ${round(cx - tick)} ${round(yOpen)} L ${cx} ${round(yOpen)} M ${cx} ${round(yClose)} L ${round(cx + tick)} ${round(yClose)}`;
      nodes.push(
        {
          kind: 'path',
          id: `ohlc-${i}`,
          d,
          style: {
            stroke: color,
            strokeWidth: lineWidth,
            ...(rawStyle?.opacity !== undefined && { opacity: rawStyle.opacity }),
          },
        },
        {
          kind: 'rect',
          x: round(cx - tick - 1),
          y: round(Math.min(yHigh, yLow)),
          width: round(tick * 2 + 2),
          height: round(Math.max(4, Math.abs(yLow - yHigh))),
          style: { fill: color, opacity: 0 },
          ref: nodeRef(i),
        },
      );
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keyed ? table.keys[i]! : i,
        x: cx,
        y: round(yClose),
        color,
        kind: 'rect',
        value: close,
      });
    }
    return { nodes, anchors, meta: { seriesId: s.id, type: 'ohlc', states } };
  }),
};
