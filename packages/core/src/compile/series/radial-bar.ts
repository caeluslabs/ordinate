import type { RadialBarStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import {
  checkColor,
  checkNumber,
  checkPositive,
  GRAPHIC_STYLE_SCHEMA,
  isFiniteNum,
  joinPath,
  styleValidator,
  vNum0,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import {
  checkBarPieStyle,
  isDarkBg,
  LABEL_FONT,
  middleTextNode,
  polarRadii,
  pushGroupLegend,
  resolveRadiusPx,
} from './helpers.js';

const DEG = Math.PI / 180;
const ENCODE_KEYS = ['name', 'value', 'color'] as const;
const RADIAL_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  trackColor: checkColor,
  borderRadius: vNum0,
  gap: (v, p) => checkNumber(v, p, 0),
};

/** Registered Scene IR compiler for concentric `radialBar` progress ring charts. */
export const radialBarSeriesCompiler: SeriesCompiler = {
  type: 'radialBar',
  normalizer: {
    extraKeys: /* @__PURE__ */ words(
      'color style encode max startAngle endAngle innerRadius outerRadius',
    ),
    exclusiveMessage: 'Cannot mix radialBar with other series',
    encodeKeys: ENCODE_KEYS,
    reqChannels: ['name', 'value'],
    numericMin: 0,
    numericEncode: { name: '__name', value: '__value' },
    traits: { acceptsLabels: true },
    checkStyle: /* @__PURE__ */ styleValidator(RADIAL_STYLE_SCHEMA),
    checkStateStyle: checkBarPieStyle,
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'radialBar')) {
        if (input['axes'] !== undefined) invalidOption('radialBar does not support axes', 'axes');
        if (tooltip.trigger === 'axis') {
          invalidOption('radialBar uses item tooltips', 'tooltip.trigger');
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
    parseSeries({ raw, path }) {
      const max =
        raw['max'] === undefined ? undefined : checkPositive(raw['max'], joinPath(path, 'max'));
      const startAngle =
        raw['startAngle'] === undefined
          ? 0
          : checkNumber(raw['startAngle'], joinPath(path, 'startAngle'));
      const endAngle =
        raw['endAngle'] === undefined
          ? 270
          : checkNumber(raw['endAngle'], joinPath(path, 'endAngle'));
      if (endAngle <= startAngle || endAngle - startAngle > 360) {
        invalidOption(
          'radialBar sweep (endAngle - startAngle) must be in (0, 360]',
          joinPath(path, 'endAngle'),
        );
      }
      return {
        specFields: {
          ...polarRadii(raw, path),
          ...(max !== undefined && { max }),
          startAngle,
          endAngle,
        },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'radialBar' }>;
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
              angle: spec.encode.value,
              group: spec.encode.name,
              color: spec.encode.color ?? spec.encode.name,
            },
          },
        ],
      };
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex: idx,
      table,
      baseColor,
      states,
      theme,
      plot,
      measurer,
      hidden,
      nodeRef,
      encodeColor,
      paletteColor,
    } = ctx;
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'radialBar' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes: [], anchors: [] };
    }
    const { name: nameField, value: valField, color: colorField } = s.spec.encode;
    const values = table.rows.map((r) => {
      const v = r[valField];
      return isFiniteNum(v) && v > 0 ? v : 0;
    });
    const maxVal = s.spec.max ?? Math.max(1, ...values);
    const startDeg = s.spec.startAngle ?? 0;
    const endDeg = s.spec.endAngle ?? 270;
    const sweepDeg = Math.max(1, Math.min(360, endDeg - startDeg));
    const showLegend = sweepDeg > 300 && ctx.showLegend !== false;
    const legendH = showLegend ? 24 : 0;
    const minDim = Math.min(plot.width, plot.height - legendH);
    const maxR = Math.max(0, minDim / 2 - 8);
    if (maxR <= 0) return { nodes: [], anchors: [] };
    const outerR = resolveRadiusPx(s.spec.outerRadius, maxR, maxR * 0.92);
    const innerR = resolveRadiusPx(s.spec.innerRadius, maxR, Math.min(maxR * 0.28, outerR * 0.5));
    if (innerR >= outerR) {
      invalidOption(
        'Resolved radialBar innerRadius must be less than outerRadius',
        `series[${idx}].innerRadius`,
      );
    }

    const userStyle = (s.style ?? {}) as RadialBarStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${idx}].style`);
    const fallbackTrack = isDarkBg(theme.background) ? '#334155' : '#cbd5e1';
    const trackColor =
      userStyle.trackColor !== undefined
        ? (resolveStyleColors(
            { fill: userStyle.trackColor },
            theme,
            `series[${idx}].style.trackColor`,
          ).fill ?? fallbackTrack)
        : fallbackTrack;
    const textColor = theme.tokens['text'] ?? '#0f172a';
    const count = table.rows.length;
    const avail = outerR - innerR;
    const gap = count > 1 ? Math.min(userStyle.gap ?? 5, avail / (count * 2.5)) : 0;
    const ringW = Math.max(1, (avail - gap * (count - 1)) / count);
    const cornerR = userStyle.borderRadius ?? round(ringW / 2);
    const cx = round(plot.x + plot.width / 2);
    const cy = round(plot.y + (plot.height - legendH) / 2);
    const startRad = startDeg * DEG;
    const sweepRad = sweepDeg * DEG;

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    const legendMap = new Map<string, string>();

    for (let i = 0; i < count; i++) {
      const row = table.rows[i]!;
      const label = String(row[nameField] ?? '');
      const v = values[i]!;
      const rOut = round(outerR - i * (ringW + gap));
      const rIn = round(Math.max(1, rOut - ringW));
      const midR = (rIn + rOut) / 2;
      const color = colorField
        ? encodeColor(row, colorField, paletteColor(i))
        : s.color
          ? baseColor
          : paletteColor(i);
      const fill = colorField ? color : (resolved.fill ?? color);
      if (!legendMap.has(label)) legendMap.set(label, fill);

      // Background track arc
      nodes.push({
        kind: 'arc',
        cx,
        cy,
        innerRadius: rIn,
        outerRadius: rOut,
        startAngle: startRad,
        endAngle: startRad + sweepRad,
        cornerRadius: cornerR,
        style: { fill: trackColor, opacity: 0.24 },
      });

      const ratio = Math.max(0, Math.min(1, v / maxVal));
      const valEnd = startRad + sweepRad * ratio;
      if (ratio > 0) {
        nodes.push({
          kind: 'arc',
          id: `ring-${i}`,
          cx,
          cy,
          innerRadius: rIn,
          outerRadius: rOut,
          startAngle: startRad,
          endAngle: valEnd,
          cornerRadius: cornerR,
          style: { ...resolved, fill },
          ref: nodeRef(i),
        });
      }
      const midAngle = startRad + sweepRad * ratio * 0.5;
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keyed ? table.keys[i]! : i,
        x: round(cx + midR * Math.sin(midAngle)),
        y: round(cy - midR * Math.cos(midAngle)),
        color: fill,
        kind: 'arc',
        value: v,
      });

      if (!showLegend && startDeg === 0 && endDeg <= 300 && ringW + gap >= 10) {
        const valStr = Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(3)));
        const txt = `${label} ${valStr}`;
        const lx = round(cx - 8);
        const ly = round(cy - midR);
        if (lx - measurer.measure(txt, LABEL_FONT).width >= plot.x - 4) {
          nodes.push(middleTextNode(txt, lx, ly, textColor, 'end'));
        }
      }
    }

    if (showLegend && legendMap.size > 1) {
      pushGroupLegend(nodes, legendMap, plot, textColor, measurer, showLegend);
    }
    return { nodes, anchors, meta: { seriesId: s.id, type: 'radialBar', states } };
  },
};
