import { invalidOption, OrdinateError } from '../../diagnostics/errors.js';
import { pieLegendId } from '../../layout/legend.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import { checkNumber, defined, joinPath, words } from '../../normalize/validate.js';
import { checkBarPieStyle, TAU } from './helpers.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';

const PIE_ENCODE_KEYS = ['name', 'value', 'color'] as const;
const PERCENT_RE = /^(\d+(?:\.\d+)?)%$/;

function parseRadius(
  value: unknown,
  path: string,
): readonly [number | `${number}%`, boolean, number] {
  if (typeof value === 'number') return [checkNumber(value, path, 0), false, value];
  const match = typeof value === 'string' ? PERCENT_RE.exec(value) : null;
  if (match?.[1] !== undefined) {
    const pct = Number(match[1]);
    if (pct >= 0 && pct <= 100) return [value as `${number}%`, true, pct];
  }
  invalidOption('Expected a non-negative number or percentage (0%-100%)', path);
}

function resolveRadiusPx(
  spec: number | `${number}%` | undefined,
  maxR: number,
  fallback: number,
): number {
  if (spec === undefined) return fallback;
  if (typeof spec === 'number') return Math.min(maxR, Math.max(0, spec));
  return (parseFloat(spec) / 100) * maxR;
}

/** Registered Scene IR compiler for `pie` / donut series. */
export const pieSeriesCompiler: SeriesCompiler = {
  type: 'pie',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode innerRadius outerRadius'),
    encodeKeys: PIE_ENCODE_KEYS,
    reqChannels: ['name', 'value'],
    numericMin: 0,
    numericEncode: { name: '__name', value: '__value' },
    checkStyle: checkBarPieStyle,
    validateRow(row, enc, prefix) {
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
      const r = (k: string) =>
        raw[k] === undefined ? undefined : parseRadius(raw[k], joinPath(path, k));
      const inner = r('innerRadius');
      const outer = r('outerRadius');
      if (inner && outer && inner[1] === outer[1] && inner[2] >= outer[2]) {
        invalidOption('innerRadius must be less than outerRadius', joinPath(path, 'innerRadius'));
      }
      return {
        specFields: defined({ innerRadius: inner?.[0], outerRadius: outer?.[0] }),
      };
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
      plot,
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

    table.rows.forEach((r, i) => {
      const sliceId = pieLegendId(s.id, table.keys[i] ?? i);
      const sc = colorField
        ? encodeColor(r, colorField, paletteColor(i))
        : s.color
          ? baseColor
          : paletteColor(i);
      legendColors.push([sliceId, sc]);
      if (hidden?.has(sliceId)) return;
      const v = r[valField];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        total += v;
        visibleSlices++;
      }
    });
    if (total <= 0) return { nodes: [], anchors: [], legendColors };

    const cx = plot.x + plot.width / 2;
    const cy = plot.y + plot.height / 2;
    const maxR = Math.max(0, Math.min(plot.width, plot.height) / 2 - 4);
    const outerR = resolveRadiusPx(s.composition.coordinate.outerRadius, maxR, maxR);
    const innerR = resolveRadiusPx(s.composition.coordinate.innerRadius, maxR, 0);
    if (maxR > 0 && innerR >= outerR) {
      throw new OrdinateError(
        'invalid-option',
        'Resolved pie innerRadius must be less than outerRadius',
        { path: `series[${idx}].innerRadius` },
      );
    }
    const cornerRadius = s.style && 'borderRadius' in s.style ? s.style.borderRadius : undefined;
    const explicitStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    const rCx = round(cx);
    const rCy = round(cy);
    const rInner = round(innerR);
    const rOuter = round(outerR);
    const midR = (rInner + rOuter) / 2;
    let angle = 0;
    table.rows.forEach((row, i) => {
      const [sliceId, color] = legendColors[i]!;
      if (hidden?.has(sliceId)) return;
      const v = row[valField];
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return;
      const sweep = (v / total) * TAU;
      const mid = angle + sweep / 2;
      const fill = explicitStyle.fill ?? color;
      nodes.push({
        kind: 'arc',
        cx: rCx,
        cy: rCy,
        innerRadius: rInner,
        outerRadius: rOuter,
        ...(cornerRadius && { cornerRadius }),
        startAngle: angle,
        endAngle: angle + sweep,
        style: {
          fill: color,
          stroke: theme.background,
          strokeWidth: visibleSlices > 1 ? 2 : 0,
          ...explicitStyle,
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
