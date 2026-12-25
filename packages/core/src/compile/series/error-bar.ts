import type { ErrorBarStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import {
  checkNumber,
  checkGraphicStyle,
  checkObj,
  checkPositive,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  styleValidator,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  mapCoord,
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
} from '../series-compiler.js';
import { bandNormalizer, bandSlot } from './bands.js';
import { cartesianCompiler, cartesianCompose } from './helpers.js';

const ERROR_BAR_ENCODE_KEYS = /* @__PURE__ */ words('x y low high');
const ERROR_BAR_OBJ_KEYS = /* @__PURE__ */ words('x value low high');
const ERROR_BAR_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  capWidth: checkPositive,
  whiskerWidth: checkPositive,
};

/** Registered Scene IR compiler for composable Cartesian `errorBar` whiskers. */
export const errorBarSeriesCompiler: SeriesCompiler = {
  type: 'errorBar',
  normalizer: /* @__PURE__ */ bandNormalizer('errorBar', {
    encodeKeys: ERROR_BAR_ENCODE_KEYS,
    checkStyle: /* @__PURE__ */ styleValidator(ERROR_BAR_STYLE_SCHEMA),
    checkStateStyle: checkGraphicStyle,
    traits: {
      dodge: true,
      clipBounded: true,
      acceptsLabels: true,
      valueHeader: 'Interval',
      formatCell: (spec, table, index, fmt, format) => {
        if (spec.type !== 'errorBar') return '—';
        const valF = spec.orientation === 'horizontal' ? spec.encode.x : spec.encode.y;
        const v = table.col(valF)(index);
        const lo = table.col(spec.encode.low)(index);
        const hi = table.col(spec.encode.high)(index);
        return `${format(v, fmt)} (${format(lo, fmt)}–${format(hi, fmt)})`;
      },
    },
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'errorBar' ? [spec.encode.low, spec.encode.high] : [],
    parseSource(ctx) {
      const { raw, path, labels, readArray, readRecords, parsed } = ctx;
      const horiz = parsed.specFields?.['orientation'] === 'horizontal';
      if (raw['encode'] !== undefined) {
        const rec = readRecords(ERROR_BAR_ENCODE_KEYS, true);
        const x = rec.field('x');
        const y = rec.field('y');
        const low = rec.field('low');
        const high = rec.field('high');
        rec.rows.forEach((row, i) => {
          const p = `${rec.sourcePath}[${i}]`;
          const lo = checkNumber(row[low], joinPath(p, low));
          const hi = checkNumber(row[high], joinPath(p, high));
          checkNumber(row[horiz ? x : y], joinPath(p, horiz ? x : y));
          if (lo > hi) invalidOption('Error bar requires low <= high', p);
        });
        return {
          source: {
            kind: 'records',
            rows: rec.rows,
            rawData: rec.rows,
            ...(rec.dataKey !== undefined && { dataKey: rec.dataKey }),
          },
          encode: { x, y, low, high },
        };
      }
      const arr = readArray();
      const rows = arr.map((el, i) => {
        const p = `${path}.data[${i}]`;
        let cat: unknown, val: number, lo: number, hi: number;
        if (Array.isArray(el)) {
          if (el.length !== 4) invalidOption('Expected [category, value, low, high]', p);
          cat = el[0];
          val = checkNumber(el[1], `${p}[1]`);
          lo = checkNumber(el[2], `${p}[2]`);
          hi = checkNumber(el[3], `${p}[3]`);
        } else if (isPlainObject(el)) {
          const obj = checkObj(el, ERROR_BAR_OBJ_KEYS, 'errorBar datum field', p);
          cat = obj['x'] ?? labels?.[i] ?? String(i);
          val = checkNumber(obj['value'], joinPath(p, 'value'));
          lo = checkNumber(obj['low'], joinPath(p, 'low'));
          hi = checkNumber(obj['high'], joinPath(p, 'high'));
        } else {
          invalidOption('Expected [x, value, low, high] or { x?, value, low, high }', p);
        }
        if (lo > hi) invalidOption('Error bar requires low <= high', p);
        return { __cat: cat, __val: val, __low: lo, __high: hi };
      });
      return {
        source: { kind: 'records', rows, rawData: arr },
        encode: horiz
          ? { x: '__val', y: '__cat', low: '__low', high: '__high' }
          : { x: '__cat', y: '__val', low: '__low', high: '__high' },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'errorBar' }>;
      const horiz = spec.orientation === 'horizontal';
      return cartesianCompose(
        [
          {
            type: 'line',
            encode: horiz
              ? { x: spec.encode.high, y: spec.encode.y }
              : { x: spec.encode.x, y: spec.encode.high },
          },
          { type: 'point', encode: { x: spec.encode.x, y: spec.encode.y } },
        ],
        spec.grouped ? [{ type: 'dodge' }] : [],
        horiz,
      );
    },
  }),
  compile: /* @__PURE__ */ cartesianCompiler(
    'errorBar',
    (ctx, ebSpec, catBuilt, valBuilt, horiz) => {
      const { series: s, seriesIndex, table, baseColor, states, theme, nodeRef } = ctx;
      if (valBuilt.kind !== 'linear' && valBuilt.kind !== 'log') return;
      const catField = horiz ? ebSpec.encode.y : ebSpec.encode.x;
      const valField = horiz ? ebSpec.encode.x : ebSpec.encode.y;
      const getVal = table.col(valField);
      const getLo = table.col(ebSpec.encode.low);
      const getHi = table.col(ebSpec.encode.high);
      const { len, thickness, position } = bandSlot(ctx, catBuilt, horiz, catField);
      const userStyle = (s.style ?? {}) as ErrorBarStyle;
      const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
      const stroke = resolved.stroke ?? resolved.fill ?? baseColor;
      const whiskerW = userStyle.whiskerWidth ?? resolved.strokeWidth ?? 1.75;
      const capHalf = (userStyle.capWidth ?? 10) / 2;

      const nodes: SceneNode[] = [];
      const anchors: DatumAnchor[] = [];
      let d = '';
      for (let i = 0; i < len; i++) {
        const rawVal = getVal(i);
        const pVal = mapCoord(valBuilt, rawVal);
        const pLo = mapCoord(valBuilt, getLo(i));
        const pHi = mapCoord(valBuilt, getHi(i));
        const pos = position(i);
        if (pVal === undefined || pLo === undefined || pHi === undefined || pos === undefined) {
          continue;
        }
        const c = round(pos + thickness / 2);
        const v = round(pVal);
        const lo = round(pLo);
        const hi = round(pHi);
        if (horiz) {
          d += `M ${lo} ${c} L ${hi} ${c} M ${lo} ${round(c - capHalf)} L ${lo} ${round(c + capHalf)} M ${hi} ${round(c - capHalf)} L ${hi} ${round(c + capHalf)} `;
        } else {
          d += `M ${c} ${lo} L ${c} ${hi} M ${round(c - capHalf)} ${lo} L ${round(c + capHalf)} ${lo} M ${round(c - capHalf)} ${hi} L ${round(c + capHalf)} ${hi} `;
        }
        nodes.push({
          kind: 'circle',
          id: `eb-${i}`,
          cx: horiz ? v : c,
          cy: horiz ? c : v,
          r: 3.5,
          style: { fill: stroke, stroke: theme.background, strokeWidth: 1 },
          ref: nodeRef(i),
        });
        anchors.push({
          seriesId: s.id,
          dataIndex: i,
          key: table.keys[i]!,
          x: horiz ? v : c,
          y: horiz ? c : v,
          color: stroke,
          kind: 'circle',
          value: typeof rawVal === 'number' ? rawVal : null,
        });
      }
      if (d) {
        nodes.unshift({
          kind: 'path',
          id: 'whiskers',
          d: d.trim(),
          style: { stroke, strokeWidth: whiskerW },
        });
      }
      return { nodes, anchors, meta: { seriesId: s.id, type: 'errorBar', states } };
    },
  ),
};
