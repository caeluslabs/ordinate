import { invalidOption } from '../../diagnostics/errors.js';
import { pieLegendId } from '../../layout/legend.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import { isFiniteNum, checkNumber, words } from '../../normalize/validate.js';
import { checkBarPieStyle, polarRadii, polarGeometry, TAU } from './helpers.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';

const PIE_ENCODE_KEYS = ['name', 'value', 'color'] as const;

/** Registered Scene IR compiler for `pie` / donut series. */
export const pieSeriesCompiler: SeriesCompiler = {
  type: 'pie',
  normalizer: {
    traits: { namedNumeric: true },
    extraKeys: /* @__PURE__ */ words('color style encode innerRadius outerRadius'),
    encodeKeys: PIE_ENCODE_KEYS,
    reqChannels: ['name', 'value'],
    numericMin: 0,
    numericEncode: { name: '__name', value: '__value' },
    checkStyle: checkBarPieStyle,
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'pie')) {
        if (input['axes'] !== undefined) invalidOption('Pie does not support axes', 'axes');
        if (tooltip.trigger === 'axis') {
          invalidOption('Pie uses item tooltips', 'tooltip.trigger');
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
      return { specFields: polarRadii(raw, path) };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'pie' }>;
      return {
        coordinate: {
          type: 'polar',
          ...(spec.innerRadius !== undefined && { innerRadius: spec.innerRadius }),
          ...(spec.outerRadius !== undefined && { outerRadius: spec.outerRadius }),
        },
        adjustments: [{ type: 'stack', mode: 'percent' }],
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

      hidden,
      nodeRef,
      encodeColor,
      paletteColor,
    } = ctx;
    if (s.composition.coordinate.type !== 'polar' || s.spec.type !== 'pie') {
      return { nodes: [], anchors: [] };
    }

    const valField = s.spec.encode.value;
    const colorField = s.spec.encode.color;
    let total = 0;
    let visibleSlices = 0;
    const legendColors: Array<readonly [string, string]> = [];

    const explicitStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);
    table.rows.forEach((r, i) => {
      const sliceId = pieLegendId(s.id, table.keys[i] ?? i);
      const base = colorField
        ? encodeColor(r, colorField, paletteColor(i))
        : s.color
          ? baseColor
          : paletteColor(i);
      const sc = colorField ? base : (explicitStyle.fill ?? base);
      legendColors.push([sliceId, sc]);
      if (hidden?.has(sliceId)) return;
      const v = r[valField];
      if (isFiniteNum(v) && v > 0) {
        total += v;
        visibleSlices++;
      }
    });
    if (total <= 0) return { nodes: [], anchors: [], legendColors };

    const { geometry, midR, maxR } = polarGeometry(ctx, s.composition.coordinate);
    if (maxR <= 0) return { nodes: [], anchors: [], legendColors };
    const { cx: rCx, cy: rCy } = geometry;
    const cornerRadius = s.style && 'borderRadius' in s.style ? s.style.borderRadius : undefined;

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    let angle = 0;
    table.rows.forEach((row, i) => {
      const [sliceId, color] = legendColors[i]!;
      if (hidden?.has(sliceId)) return;
      const v = row[valField];
      if (!isFiniteNum(v) || v <= 0) return;
      const sweep = (v / total) * TAU;
      const mid = angle + sweep / 2;
      const fill = color;
      nodes.push({
        kind: 'arc',
        ...geometry,
        ...(cornerRadius && { cornerRadius }),
        startAngle: angle,
        endAngle: angle + sweep,
        style: {
          stroke: theme.background,
          strokeWidth: visibleSlices > 1 ? 2 : 0,
          ...explicitStyle,
          fill,
        },
        ref: nodeRef(i),
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keys[i]!,
        x: rCx + midR * Math.sin(mid),
        y: rCy - midR * Math.cos(mid),
        color: fill,
        kind: 'arc',
        value: v,
        pieTotal: total,
      });
      angle += sweep;
    });

    return {
      nodes,
      anchors,
      meta: { seriesId: s.id, type: 'pie', states },
      legendColors,
    };
  },
};
