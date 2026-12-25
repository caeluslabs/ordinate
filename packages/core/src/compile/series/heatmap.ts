import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import type { SceneNode } from '../../scene/types.js';
import { type DatumAnchor, type SeriesCompiler } from '../series-compiler.js';
import {
  cartesianCompose,
  isDarkBg,
  LABEL_FONT,
  middleTextNode,
  truncateLabel,
} from './helpers.js';

const HEATMAP_PALETTE = ['#dbeafe', '#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#1e40af'];
const DARK_HEATMAP_PALETTE = ['#1e3a5f', '#1d4ed8', '#2563eb', '#3b82f6', '#60a5fa', '#93c5fd'];

interface HeatmapChartState {
  low: number;
  high: number;
  readonly legend: false | 'top' | 'bottom';
}

export const heatmapSeriesCompiler: SeriesCompiler = {
  type: 'heatmap',
  normalizer: {
    traits: { hideChartLegend: true },
    extraKeys: [],
    exclusiveMessage: 'Cannot mix heatmap with other series',
    numericEncode: { x: '__category', y: '__row', color: '__value' },
    normalizeAppearance(theme, palette) {
      if (palette && palette.length < 2) {
        invalidOption('Heatmap needs at least two colors', 'palette');
      }
      if (isPlainObject(theme) && Array.isArray(theme['palette']) && theme['palette'].length < 2) {
        invalidOption('Heatmap needs at least two colors', 'theme.palette');
      }
      return { theme, palette };
    },
    initChart({ input, labels, sharedData, legend, tooltip }): HeatmapChartState {
      if (!labels?.length) invalidOption('Heatmap needs column labels', 'labels');
      if (sharedData) invalidOption('Put values on each row', 'data');
      if (input['axes'] !== undefined) invalidOption('Use labels and row names', 'axes');
      if (tooltip.trigger === 'axis')
        invalidOption('Heatmap uses item tooltips', 'tooltip.trigger');
      if (legend.position === 'left' || legend.position === 'right') {
        invalidOption('Use top or bottom', 'legend.position');
      }
      const rawLeg = isPlainObject(input['legend']) ? input['legend'] : {};
      if (rawLeg['interactive'] === true) {
        invalidOption('Color scale is static', 'legend.interactive');
      }
      return {
        low: Infinity,
        high: -Infinity,
        legend:
          legend.enabled !== false &&
          ((rawLeg['position'] as 'top' | 'bottom' | undefined) ?? 'bottom'),
      };
    },
    parseSeries({ explicitId, id, index, chartState }) {
      const state = chartState as HeatmapChartState;
      return {
        name: explicitId ? id : String(index + 1),
        onNumeric: (value) => {
          state.low = Math.min(state.low, value);
          state.high = Math.max(state.high, value);
        },
      };
    },
    finalizeSeries(_pending, chartState) {
      const state = chartState as HeatmapChartState;
      return { heatmap: { min: state.low, max: state.high, legend: state.legend } };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'heatmap' }>;
      return cartesianCompose([{ type: 'rect', encode: { ...spec.encode } }]);
    },
  },
  compile(ctx) {
    const { series: s, seriesIndex, table, theme, plot, measurer, nodeRef, states } = ctx;
    const nodes: SceneNode[] = [],
      anchors: DatumAnchor[] = [];
    if (s.spec.type !== 'heatmap' || !s.heatmap) return { nodes, anchors };
    const { encode } = s.spec;
    const { min, max, legend } = s.heatmap;
    const colors = theme.hasPalette
      ? theme.palette
      : isDarkBg(theme.background)
        ? DARK_HEATMAP_PALETTE
        : HEATMAP_PALETTE;
    if (colors.length < 2) {
      invalidOption('Heatmap needs at least two colors', 'theme.palette');
    }
    const missing = theme.tokens['border'] ?? '#e2e8f0';
    const width = (text: string) => measurer.measure(text, LABEL_FONT).width;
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
    ) => nodes.push(middleTextNode(text, x, y, theme.mutedText, anchor));
    const centerY = y0 + (seriesIndex + 0.5) * h;
    const name = s.name!;
    if (seriesIndex % Math.ceil(14 / h) === 0 && left > 14) {
      label(truncateLabel(name, left - 8, LABEL_FONT, measurer), x0 - 7, centerY, 'end');
    }

    if (seriesIndex === 0) {
      const bottom = y0 + plot.height - keyHeight;
      let next = x0;
      table.rows.forEach((row, i) => {
        const v = row[encode.x];
        const raw = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
        const x = x0 + (i + 0.5) * w;
        const maxW = Math.min(w - 2, (plot.x + plot.width - x) * 2, (x - next) * 2);
        const text =
          width(raw) <= maxW
            ? raw
            : maxW >= 18
              ? truncateLabel(raw, maxW, LABEL_FONT, measurer)
              : '';
        if (text) {
          const half = width(text) / 2;
          label(text, x, bottom - 10);
          next = x + half + 6;
        }
      });
      if (keyHeight) {
        const y = legend === 'top' ? plot.y + 9 : bottom + 16;
        const center = plot.x + plot.width / 2;
        if (min > max) label('No data', center, y);
        else {
          const ramp = min === max ? [colors[colors.length - 1]!] : colors;
          const fmt = (n: number) =>
            Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(4)));
          const lo = fmt(min),
            hi = min === max ? '' : fmt(max);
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
