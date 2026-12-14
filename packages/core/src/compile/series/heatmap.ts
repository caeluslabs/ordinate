import type { SceneNode } from '../../scene/types.js';
import type { DatumAnchor, SeriesCompiler } from '../series-compiler.js';

const font = { family: 'Inter, system-ui, sans-serif', size: 11 };

export const heatmapSeriesCompiler: SeriesCompiler = {
  type: 'heatmap',
  compile(ctx) {
    const { series: s, seriesIndex, table, theme, plot, measurer, nodeRef, states } = ctx;
    const nodes: SceneNode[] = [],
      anchors: DatumAnchor[] = [];
    if (s.spec.type !== 'heatmap' || !s.heatmap) return { nodes, anchors };
    const { encode } = s.spec;
    const { min, max, legend } = s.heatmap;
    const colors = theme.palette;
    const missing = theme.tokens['border'] ?? '#e2e8f0';
    const width = (text: string) => measurer.measure(text, font).width;
    const left = Math.min(64, plot.width * 0.21);
    const keyHeight = legend && plot.height > 75 ? 26 : 0;
    const x0 = plot.x + left,
      y0 = plot.y + (legend === 'top' ? keyHeight : 0);
    const w = (plot.width - left) / table.rows.length;
    const h = (plot.height - keyHeight - 21) / ctx.stackContext.series.length;
    if (w <= 0 || h <= 0) return { nodes, anchors };
    const gap = Math.min(2, w / 5, h / 5);
    const label = (
      text: string,
      x: number,
      y: number,
      anchor: 'middle' | 'end' | 'start' = 'middle',
    ) => {
      nodes.push({
        kind: 'text',
        text,
        x,
        y,
        anchor,
        baseline: 'middle',
        fontFamily: font.family,
        fontSize: font.size,
        style: { fill: theme.mutedText },
      });
    };
    const centerY = y0 + (seriesIndex + 0.5) * h;
    const name = s.name!;
    if (seriesIndex % Math.ceil(14 / h) === 0 && left > 14) {
      const chars = Array.from(name);
      const fit = Math.floor(((left - 8) * chars.length) / width(name));
      label(
        fit < chars.length ? chars.slice(0, Math.max(0, fit - 1)).join('') + '…' : name,
        x0 - 7,
        centerY,
        'end',
      );
    }

    if (seriesIndex === 0) {
      const bottom = y0 + plot.height - keyHeight;
      let next = plot.x;
      table.rows.forEach((row, i) => {
        const v = row[encode.x];
        const text = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
        const half = width(text) / 2;
        const x = x0 + (i + 0.5) * w;
        if (x - half >= next && x + half <= plot.x + plot.width) {
          label(text, x, bottom - 10);
          next = x + half + 8;
        }
      });
      if (keyHeight) {
        const y = legend === 'top' ? plot.y + 9 : bottom + 16;
        const center = plot.x + plot.width / 2;
        if (min > max) label('No data', center, y);
        else {
          const ramp = min === max ? [colors[0]!] : colors;
          const lo = String(min),
            hi = min === max ? '' : String(max);
          const space = plot.width - width(lo) - width(hi) - 16;
          const step = Math.min(22, space / ramp.length);
          if (step > 0) {
            const start = center - (step * ramp.length + width(hi) - width(lo)) / 2;
            label(lo, start - 6, y, 'end');
            ramp.forEach((fill, i) =>
              nodes.push({
                kind: 'rect',
                x: start + i * step,
                y: y - 5,
                width: step,
                height: 10,
                style: { fill },
              }),
            );
            if (hi) label(hi, start + step * ramp.length + 6, y, 'start');
          }
        }
      }
    }
    if (ctx.hidden?.has(s.id)) return { nodes, anchors };
    // Halve extreme endpoints before subtracting to avoid overflowing the span.
    const factor = Number.isFinite(max - min) ? 1 : 0.5;
    table.rows.forEach((row, i) => {
      const value = row[encode.color] as number | null;
      const t =
        value === null || max === min
          ? 0
          : (value * factor - min * factor) / (max * factor - min * factor);
      const color =
        value === null
          ? missing
          : colors[Math.min(colors.length - 1, Math.floor(t * colors.length))]!;
      const x = x0 + (i + 0.5) * w;
      nodes.push({
        kind: 'rect',
        x: x0 + i * w + gap / 2,
        y: y0 + seriesIndex * h + gap / 2,
        width: w - gap,
        height: h - gap,
        style: { fill: color },
        ref: nodeRef(i),
      });
      if (value === null && w >= 16 && h >= 14) label('—', x, centerY);
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keys[i]!,
        x,
        y: centerY,
        color,
        kind: 'rect',
        value,
      });
    });
    return { nodes, anchors, meta: { seriesId: s.id, type: s.type, states } };
  },
};
