import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import { checkNumber, isFiniteNum, words } from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
  type SeriesNormalizer,
} from '../series-compiler.js';
import {
  checkBarPieStyle,
  LABEL_FONT,
  middleTextNode,
  polarRadii,
  resolveRadiusPx,
  TAU,
  truncateLabel,
} from './helpers.js';

const NAMED_VALUE_ENCODE_KEYS = ['name', 'value', 'color'] as const;

function sharedNamedValueNormalizer(
  type: 'funnel' | 'polarBar',
  withRadii: boolean,
  compose: SeriesNormalizer['compose'],
): SeriesNormalizer {
  return {
    compose,
    extraKeys: /* @__PURE__ */ words(
      withRadii ? 'color style encode innerRadius outerRadius' : 'color style encode',
    ),
    exclusiveMessage: `Cannot mix ${type} with other series`,
    encodeKeys: NAMED_VALUE_ENCODE_KEYS,
    reqChannels: ['name', 'value'],
    numericMin: 0,
    numericEncode: { name: '__name', value: '__value' },
    traits: { namedNumeric: true, acceptsLabels: true },
    ...(withRadii && { checkStyle: checkBarPieStyle }),
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === type)) {
        if (input['axes'] !== undefined) invalidOption(`${type} does not support axes`, 'axes');
        if (tooltip.trigger === 'axis') {
          invalidOption(`${type} uses item tooltips`, 'tooltip.trigger');
        }
      }
      return undefined;
    },
    validateRow(row, enc, prefix) {
      const name = row[enc['name']!];
      if (typeof name !== 'string' && !isFiniteNum(name)) {
        invalidOption('Expected a string or finite number', prefix + enc['name']!);
      }
      checkNumber(row[enc['value']!], prefix + enc['value']!, 0);
    },
    parseItems(localData, dataPath) {
      return {
        kind: 'pie',
        items: localData.map((el, i) => {
          if (!isPlainObject(el) || typeof el['name'] !== 'string') {
            invalidOption('Expected { name: string, value: number }', `${dataPath}[${i}]`);
          }
          return {
            name: el['name'],
            value: checkNumber(el['value'], `${dataPath}[${i}].value`, 0),
          };
        }),
      };
    },
    ...(withRadii && {
      parseSeries({ raw, path }) {
        return { specFields: polarRadii(raw, path) };
      },
    }),
  };
}

function readValue(raw: unknown): number {
  return isFiniteNum(raw) && raw > 0 ? raw : 0;
}

/** Registered Scene IR compiler for proportional vertical `funnel` stage series. */
export const funnelSeriesCompiler: SeriesCompiler = {
  type: 'funnel',
  normalizer: /* @__PURE__ */ sharedNamedValueNormalizer('funnel', false, (rawSpec) => {
    const spec = rawSpec as Extract<SeriesSpec, { type: 'funnel' }>;
    return {
      coordinate: { type: 'cartesian' },
      marks: [
        {
          type: 'area',
          encode: {
            x: spec.encode.name,
            y: spec.encode.value,
            color: spec.encode.color ?? spec.encode.name,
          },
        },
      ],
    };
  }),
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex: idx,
      table,
      baseColor,
      states,
      theme,
      plot,
      hidden,
      nodeRef,
      encodeColor,
      paletteColor,
    } = ctx;
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'funnel' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes: [], anchors: [] };
    }

    const { name: nameField, value: valField, color: colorField } = s.spec.encode;
    const values = table.rows.map((r) => readValue(r[valField]));
    const maxVal = values.reduce((m, v) => Math.max(m, v), 0);
    if (maxVal <= 0) return { nodes: [], anchors: [] };

    const count = table.rows.length;
    const gap = count > 1 ? 2 : 0;
    const stageH = (plot.height - gap * (count - 1)) / count;
    if (stageH <= 0) return { nodes: [], anchors: [] };

    const cx = plot.x + plot.width / 2;
    const maxW = plot.width * 0.88;
    const explicitStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);
    const textColor = theme.tokens['text'] ?? '#334155';

    const nodes: SceneNode[] = [];
    const labels: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];

    for (let i = 0; i < count; i++) {
      const row = table.rows[i]!;
      const v = values[i]!;
      const nextV = i < count - 1 ? values[i + 1]! : v * 0.65;
      const topW = maxW * (v / maxVal);
      const botW = maxW * (nextV / maxVal);
      const y0 = plot.y + i * (stageH + gap);
      const y1 = y0 + stageH;
      const cy = y0 + stageH / 2;
      const color = colorField
        ? encodeColor(row, colorField, paletteColor(i))
        : s.color
          ? baseColor
          : paletteColor(i);
      const fill = colorField ? color : (explicitStyle.fill ?? color);

      nodes.push({
        kind: 'path',
        d: `M ${round(cx - topW / 2)} ${round(y0)} L ${round(cx + topW / 2)} ${round(y0)} L ${round(cx + botW / 2)} ${round(y1)} L ${round(cx - botW / 2)} ${round(y1)} Z`,
        hitPolygons: [
          [
            round(cx - topW / 2),
            round(y0),
            round(cx + topW / 2),
            round(y0),
            round(cx + botW / 2),
            round(y1),
            round(cx - botW / 2),
            round(y1),
          ],
        ],
        ref: nodeRef(i),
        style: {
          stroke: theme.background,
          strokeWidth: 1.5,
          ...explicitStyle,
          fill,
        },
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keyed ? table.keys[i]! : i,
        x: round(cx),
        y: round(cy),
        color: fill,
        kind: 'rect',
        value: v,
      });

      if (stageH >= 18) {
        const rawLabel = String(row[nameField] ?? '');
        const label =
          ctx.measurer.measure(rawLabel, LABEL_FONT).width + 8 <= plot.width
            ? rawLabel
            : truncateLabel(rawLabel, Math.max(12, plot.width - 10), LABEL_FONT, ctx.measurer);
        const labelW = ctx.measurer.measure(label, LABEL_FONT).width + 8;
        if (label && labelW <= plot.width) {
          labels.push(
            {
              kind: 'rect',
              x: round(cx - labelW / 2),
              y: round(cy - 8),
              width: round(labelW),
              height: 16,
              radius: 3,
              style: { fill: theme.background, opacity: 0.88 },
            },
            middleTextNode(label, round(cx), round(cy), textColor),
          );
        }
      }
    }

    for (const node of labels) nodes.push(node);
    return { nodes, anchors, meta: { seriesId: s.id, type: 'funnel', states } };
  },
};

/** Registered Scene IR compiler for radial `polarBar` series. */
export const polarBarSeriesCompiler: SeriesCompiler = {
  type: 'polarBar',
  normalizer: /* @__PURE__ */ sharedNamedValueNormalizer('polarBar', true, (rawSpec) => {
    const spec = rawSpec as Extract<SeriesSpec, { type: 'polarBar' }>;
    return {
      coordinate: {
        type: 'polar',
        ...(spec.innerRadius !== undefined && { innerRadius: spec.innerRadius }),
        ...(spec.outerRadius !== undefined && { outerRadius: spec.outerRadius }),
      },
      marks: [
        {
          type: 'arc',
          encode: {
            angle: spec.encode.name,
            radius: spec.encode.value,
            color: spec.encode.color ?? spec.encode.name,
          },
        },
      ],
    };
  }),
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex: idx,
      table,
      baseColor,
      states,
      theme,
      plot,
      hidden,
      nodeRef,
      encodeColor,
      paletteColor,
    } = ctx;
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'polarBar' ||
      s.composition.coordinate.type !== 'polar' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes: [], anchors: [] };
    }

    const { name: nameField, value: valField, color: colorField } = s.spec.encode;
    const values = table.rows.map((r) => readValue(r[valField]));
    const maxVal = values.reduce((m, v) => Math.max(m, v), 0);
    if (maxVal <= 0) return { nodes: [], anchors: [] };

    const coord = s.composition.coordinate;
    const minDim = Math.min(plot.width, plot.height);
    const labelPad = minDim > 80 ? 18 : 4;
    const maxR = Math.max(0, minDim / 2 - labelPad);
    if (maxR <= 0) return { nodes: [], anchors: [] };
    const outerR = resolveRadiusPx(coord.outerRadius, maxR, maxR);
    const innerR =
      coord.innerRadius !== undefined
        ? resolveRadiusPx(coord.innerRadius, maxR, maxR * 0.15)
        : Math.min(maxR * 0.15, outerR * 0.5);
    if (innerR >= outerR) {
      invalidOption(
        'Resolved polarBar innerRadius must be less than outerRadius',
        `series[${idx}].innerRadius`,
      );
    }

    const cx = round(plot.x + plot.width / 2);
    const cy = round(plot.y + plot.height / 2);
    const spanR = outerR - innerR;
    const border = theme.tokens['border'] ?? '#e2e8f0';
    const muted = theme.mutedText;
    const explicitStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);
    const cornerRadius = s.style && 'borderRadius' in s.style ? s.style.borderRadius : undefined;

    const nodes: SceneNode[] = [
      {
        kind: 'circle',
        cx,
        cy,
        r: round(innerR + spanR * 0.5),
        style: { stroke: border, strokeWidth: 1, opacity: 0.65 },
      },
      {
        kind: 'circle',
        cx,
        cy,
        r: round(outerR),
        style: { stroke: border, strokeWidth: 1, opacity: 0.65 },
      },
    ];

    const count = table.rows.length;
    const step = TAU / count;
    const pad = count > 1 ? Math.min(0.04, step * 0.12) : 0;
    const anchors: DatumAnchor[] = [];
    const labels: SceneNode[] = [];

    for (let i = 0; i < count; i++) {
      const v = values[i]!;
      const row = table.rows[i]!;
      const start = i * step + pad / 2;
      const end = (i + 1) * step - pad / 2;
      const mid = (start + end) / 2;
      if (labelPad >= 18) {
        const dx = Math.sin(mid);
        const dy = -Math.cos(mid);
        const anchor = dx < -0.25 ? 'end' : dx > 0.25 ? 'start' : 'middle';
        const lx = cx + (outerR + 8) * dx;
        const ly = cy + (outerR + 10) * dy;
        const maxW =
          anchor === 'end'
            ? Math.max(0, lx - plot.x - 2)
            : anchor === 'start'
              ? Math.max(0, plot.x + plot.width - lx - 2)
              : Math.min(lx - plot.x, plot.x + plot.width - lx) * 2 - 4;
        const raw = String(row[nameField] ?? '');
        const label =
          ctx.measurer.measure(raw, LABEL_FONT).width <= maxW
            ? raw
            : maxW >= 18
              ? truncateLabel(raw, maxW, LABEL_FONT, ctx.measurer)
              : '';
        if (label && ly - 6 >= plot.y && ly + 6 <= plot.y + plot.height) {
          labels.push(middleTextNode(label, round(lx), round(ly), muted, anchor));
        }
      }
      if (v <= 0) continue;
      const barOuter = innerR + (v / maxVal) * spanR;
      const midR = (innerR + barOuter) / 2;
      const color = colorField
        ? encodeColor(row, colorField, paletteColor(i))
        : s.color
          ? baseColor
          : paletteColor(i);
      const fill = colorField ? color : (explicitStyle.fill ?? color);

      nodes.push({
        kind: 'arc',
        cx,
        cy,
        innerRadius: round(innerR),
        outerRadius: round(barOuter),
        ...(cornerRadius && { cornerRadius }),
        startAngle: start,
        endAngle: end,
        style: {
          stroke: theme.background,
          strokeWidth: 1,
          ...explicitStyle,
          fill,
        },
        ref: nodeRef(i),
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keyed ? table.keys[i]! : i,
        x: round(cx + midR * Math.sin(mid)),
        y: round(cy - midR * Math.cos(mid)),
        color: fill,
        kind: 'arc',
        value: v,
      });
    }

    for (const node of labels) nodes.push(node);
    return { nodes, anchors, meta: { seriesId: s.id, type: 'polarBar', states } };
  },
};
