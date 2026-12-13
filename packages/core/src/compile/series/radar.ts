import type { SceneNode } from '../../scene/types.js';
import {
  profileStyles,
  round,
  TAU,
  type DatumAnchor,
  type SeriesCompiler,
} from '../series-compiler.js';

const font = { family: 'Inter, system-ui, sans-serif', size: 11 };

export const radarSeriesCompiler: SeriesCompiler = {
  type: 'radar',
  compile(ctx) {
    const { series: s, seriesIndex, plot, theme, table, measurer, hidden, nodeRef, states } = ctx;
    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    if (s.spec.type !== 'radar' || !s.radar) return { nodes, anchors };
    const { encode } = s.spec;
    const { max, grid } = s.radar;
    const cx = plot.x + plot.width / 2,
      cy = plot.y + plot.height / 2;
    const radius = Math.min(plot.height / 2 - 23, plot.width * 0.34);
    if (radius <= 0) return { nodes, anchors };
    const spokes = table.rows.map((row, i) => {
      const angle = (i * TAU) / table.rows.length;
      return { dx: Math.sin(angle), dy: -Math.cos(angle), row };
    });
    const point = (i: number, r: number) => {
      const { dx, dy } = spokes[i]!;
      return { x: round(cx + r * dx), y: round(cy + r * dy) };
    };
    const polygon = (points: readonly { x: number; y: number }[]) =>
      'M' + points.map((p) => p.x + ' ' + p.y).join('L') + 'Z';

    // The first series owns the shared grid, even when its profile is hidden.
    if (seriesIndex === 0) {
      const label = (
        text: string,
        x: number,
        y: number,
        anchor: 'start' | 'middle' | 'end',
        size = font.size,
      ) => {
        nodes.push({
          kind: 'text',
          text,
          x,
          y,
          anchor,
          baseline: 'middle',
          fontFamily: font.family,
          fontSize: size,
          style: { fill: theme.mutedText },
        });
      };
      if (grid) {
        const rings = radius < 85 ? 3 : 5;
        const style = { stroke: theme.tokens['border'] ?? '#e2e8f0', strokeWidth: 1 };
        for (let i = 1; i <= rings; i++) {
          const r = (radius * i) / rings;
          nodes.push({ kind: 'path', d: polygon(spokes.map((_, j) => point(j, r))), style });
        }
        for (const [i] of spokes.entries()) {
          const p = point(i, radius);
          nodes.push({ kind: 'path', d: `M${cx} ${cy}L${p.x} ${p.y}`, style });
        }
        for (let i = 1; i <= rings; i++)
          label(
            String(Number((max * (i / rings)).toPrecision(3))),
            cx - 5,
            cy - (radius * i) / rings + 6,
            'end',
            10,
          );
      }
      for (const [i, { row, dx }] of spokes.entries()) {
        const { x, y } = point(i, radius + 14);
        const center = Math.abs(dx) < 0.1;
        const space = center ? plot.width * 0.5 : plot.width / 2 - Math.abs(x - cx);
        let text = String(row[encode.x]);
        const width = measurer.measure(text, font).width;
        if (width > space) {
          const chars = Array.from(text);
          text =
            chars.slice(0, Math.max(0, Math.floor((chars.length * space) / width) - 1)).join('') +
            '…';
        }
        label(text, x, y, center ? 'middle' : dx < 0 ? 'end' : 'start');
      }
    }
    if (hidden?.has(s.id)) return { nodes, anchors };
    const { strokeColor, baseLineStyle, baseAreaStyle } = profileStyles(ctx);
    for (const [dataIndex, { row }] of spokes.entries()) {
      const value = row[encode.y] as number;
      anchors.push({
        seriesId: s.id,
        dataIndex,
        key: table.keys[dataIndex]!,
        ...point(dataIndex, radius * (value / max)),
        color: strokeColor,
        kind: 'circle',
        value,
      });
    }
    const d = polygon(anchors);
    if (s.area?.enabled) nodes.push({ kind: 'path', id: 'area-0', d, style: baseAreaStyle });
    nodes.push({ kind: 'path', id: 'line-0', d, style: baseLineStyle });
    const style = { fill: strokeColor, stroke: theme.background, strokeWidth: 1.5 };
    for (const { x, y, dataIndex } of anchors)
      nodes.push({ kind: 'circle', cx: x, cy: y, r: 4, style, ref: nodeRef(dataIndex) });
    return { nodes, anchors, meta: { seriesId: s.id, type: s.type, states } };
  },
};
