import { invalidOption } from '../../diagnostics/errors.js';
import type { Mark } from '../../model/composition.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { checkPositive, checkSchema, defined, vBool, words } from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import { round, type DatumAnchor, type SeriesCompiler } from '../series-compiler.js';
import {
  checkLineStyle,
  LABEL_FONT,
  middleTextNode,
  normalizeArea,
  profileStyles,
  TAU,
  truncateLabel,
} from './helpers.js';

interface RadarChartState {
  readonly limit: number | undefined;
  readonly grid: boolean;
  max: number;
}

export const radarSeriesCompiler: SeriesCompiler = {
  type: 'radar',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style area'),
    exclusiveMessage: 'Cannot mix radar with other series',
    numericMin: 0,
    allowNullNumeric: false,
    checkStyle: checkLineStyle,
    initChart({ input, labels, sharedData, tooltip }): RadarChartState {
      if (!labels || labels.length < 3)
        invalidOption('Radar needs at least three labels', 'labels');
      if (input['axes'] !== undefined) invalidOption('Use radar.max and radar.grid', 'axes');
      if (tooltip.trigger === 'axis') invalidOption('Radar uses item tooltips', 'tooltip.trigger');
      if (sharedData) invalidOption('Put radar scores on each series', 'data');
      const opts =
        input['radar'] !== undefined
          ? checkSchema(
              input['radar'],
              { max: checkPositive, grid: vBool },
              'radar option',
              'radar',
            )
          : {};
      return {
        limit: opts['max'] as number | undefined,
        grid: (opts['grid'] as boolean | undefined) ?? true,
        max: 0,
      };
    },
    parseSeries({ raw, path, chartState }) {
      const state = chartState as RadarChartState;
      const area = normalizeArea(raw, path);
      return {
        area,
        specFields: defined({ area: area?.enabled ? true : undefined }),
        numericMax: state.limit,
        onNumeric: (v) => {
          state.max = Math.max(v, state.max);
        },
      };
    },
    finalizeSeries(_pending, chartState) {
      const state = chartState as RadarChartState;
      return { radar: { max: state.limit ?? (state.max || 1), grid: state.grid } };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'radar' }>;
      const encode = { ...spec.encode };
      const marks: [Mark<Record<string, unknown>>, ...Mark<Record<string, unknown>>[]] = [
        { type: 'line', encode, curve: 'linear' },
        { type: 'point', encode },
      ];
      if (spec.area) marks.unshift({ type: 'area', encode, curve: 'linear' });
      return { coordinate: { type: 'radar' }, marks };
    },
  },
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

    if (seriesIndex === 0) {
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
        if (radius / rings >= 12) {
          for (let i = 1; i <= rings; i++)
            nodes.push(
              middleTextNode(
                String(Number((max * (i / rings)).toPrecision(3))),
                cx - 5,
                cy - (radius * i) / rings + 6,
                theme.mutedText,
                'end',
                10,
              ),
            );
        }
      }
      for (const [i, { row, dx }] of spokes.entries()) {
        const { x, y } = point(i, radius + 14);
        const center = Math.abs(dx) < 0.1;
        const space = Math.max(16, center ? plot.width * 0.5 : plot.width / 2 - Math.abs(x - cx));
        nodes.push(
          middleTextNode(
            truncateLabel(String(row[encode.x]), space, LABEL_FONT, measurer),
            x,
            y,
            theme.mutedText,
            center ? 'middle' : dx < 0 ? 'end' : 'start',
          ),
        );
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
