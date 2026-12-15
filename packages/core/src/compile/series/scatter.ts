import type { ScatterStyle } from '../../api/ordinate-api.js';
import type { SeriesSpec } from '../../model/from-series.js';
import {
  checkGraphicStyle,
  checkNumber,
  checkPositive,
  checkSchema,
  GRAPHIC_STYLE_SCHEMA,
  vEnum,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import { cartesianCompose, CART_ENCODE_KEYS } from './helpers.js';
import type { CircleNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
} from '../series-compiler.js';

const SCATTER_ENCODE_KEYS = [...CART_ENCODE_KEYS, 'size'];
const SCATTER_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  radius: checkPositive,
  shape: /* @__PURE__ */ vEnum(/* @__PURE__ */ words('circle square diamond'), 'shape'),
};

/** Keep input order for overlapping points, stable keys and datum events. */
export const scatterSeriesCompiler: SeriesCompiler = {
  type: 'scatter',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis'),
    cartesian: true,
    encodeKeys: SCATTER_ENCODE_KEYS,
    allowPoints: true,
    scatterPoints: true,
    checkStyle: (v, p) => checkSchema(v, SCATTER_STYLE_SCHEMA, 'style property', p),
    checkStateStyle: checkGraphicStyle,
    initChart: () => ({ sizeMax: 0 }),
    validateRow(row, enc, prefix, chartState) {
      const state = chartState as { sizeMax: number };
      for (const ch of ['x', 'y'] as const) checkNumber(row[enc[ch]!], prefix + enc[ch]!);
      if (enc['size']) {
        state.sizeMax = Math.max(
          state.sizeMax,
          checkNumber(row[enc['size']], prefix + enc['size'], 0),
        );
      }
    },
    finalizeSeries(pending, chartState) {
      const field = pending.spec.type === 'scatter' ? pending.spec.encode.size : undefined;
      return field
        ? { size: { field, max: (chartState as { sizeMax: number }).sizeMax } }
        : undefined;
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'scatter' }>;
      return cartesianCompose([{ type: 'point', encode: { ...spec.encode } }]);
    },
  },
  compile({
    series: s,
    seriesIndex,
    table,
    baseColor,
    states,
    theme,
    scales,
    hidden,
    nodeRef,
    encodeColor,
  }) {
    const nodes: CircleNode[] = [];
    const anchors: DatumAnchor[] = [];
    if (!s.axis || s.spec.type !== 'scatter' || hidden?.has(s.id)) return { nodes, anchors };
    const xAxis = scales.get(s.axis.x);
    const yAxis = scales.get(s.axis.y);
    if (
      (xAxis?.kind !== 'linear' && xAxis?.kind !== 'log') ||
      (yAxis?.kind !== 'linear' && yAxis?.kind !== 'log')
    ) {
      return { nodes, anchors };
    }
    const { encode } = s.spec;
    const { size } = s;
    const { radius = size ? 20 : 4, shape = 'circle' } = (s.style ?? {}) as ScatterStyle;
    const style = {
      fill: baseColor,
      ...resolveStyleColors(s.style, theme, `series[${seriesIndex}].style`),
    };
    table.rows.forEach((row, dataIndex) => {
      const amount = size ? (row[size.field] as number) : 1;
      if (!amount) return;
      const r = size ? radius * Math.sqrt(amount / size.max) : radius;
      const value = row[encode.y] as number;
      const px = xAxis.scale(row[encode.x] as number);
      const py = yAxis.scale(value);
      if (!Number.isFinite(px) || !Number.isFinite(py)) return;
      const x = round(px);
      const y = round(py);
      const color = encodeColor(row, encode.color, style.fill);
      nodes.push({
        kind: 'circle',
        cx: x,
        cy: y,
        r,
        shape,
        ref: nodeRef(dataIndex),
        style: color === style.fill ? style : { ...style, fill: color },
      });
      anchors.push({
        seriesId: s.id,
        dataIndex,
        key: table.keys[dataIndex]!,
        x,
        y,
        color,
        kind: 'circle',
        value,
      });
    });
    return { nodes, anchors, meta: { seriesId: s.id, type: s.type, states } };
  },
};
