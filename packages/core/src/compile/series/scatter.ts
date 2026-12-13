import type { ScatterStyle } from '../../api/ordinate-api.js';
import type { CircleNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
} from '../series-compiler.js';

/** Keep input order for overlapping points, stable keys and datum events. */
export const scatterSeriesCompiler: SeriesCompiler = {
  type: 'scatter',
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
    if (xAxis?.kind !== 'linear' || yAxis?.kind !== 'linear') return { nodes, anchors };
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
      const x = round(xAxis.scale(row[encode.x] as number));
      const y = round(yAxis.scale(value));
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
