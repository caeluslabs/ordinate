import type { DumbbellStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import {
  checkColor,
  checkGraphicStyle,
  checkLabelCount,
  checkNumber,
  checkObj,
  checkPositive,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  styleValidator,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  mapCoord,
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
} from '../series-compiler.js';
import { bandNormalizer, bandSlot } from './bands.js';
import { cartesianCompiler, cartesianCompose } from './helpers.js';

const DUMBBELL_ENCODE_KEYS = /* @__PURE__ */ words('x start end');
const DUMBBELL_OBJ_KEYS = /* @__PURE__ */ words('name start end');
const DUMBBELL_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  startColor: checkColor,
  endColor: checkColor,
  lineColor: checkColor,
  lineWidth: checkPositive,
  dotRadius: checkPositive,
};

/** Registered Scene IR compiler for Cartesian `dumbbell` (connected dot plot) charts. */
export const dumbbellSeriesCompiler: SeriesCompiler = {
  type: 'dumbbell',
  normalizer: /* @__PURE__ */ bandNormalizer('dumbbell', {
    encodeKeys: DUMBBELL_ENCODE_KEYS,
    checkStyle: /* @__PURE__ */ styleValidator(DUMBBELL_STYLE_SCHEMA),
    checkStateStyle: checkGraphicStyle,
    traits: {
      dodge: true,
      clipBounded: true,
      acceptsLabels: true,
      valueHeader: 'Change',
      formatCell: (spec, table, index, fmt, format) => {
        if (spec.type !== 'dumbbell') return '—';
        const s = table.col(spec.encode.start)(index);
        const e = table.col(spec.encode.end)(index);
        return `${format(s, fmt)} → ${format(e, fmt)}`;
      },
    },
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'dumbbell' ? [spec.encode.start, spec.encode.end] : [],
    parseSource(ctx) {
      const { raw, path, labels, readArray, readRecords, parsed } = ctx;
      const horiz = parsed.specFields?.['orientation'] !== 'vertical';
      if (raw['encode'] !== undefined) {
        const rec = readRecords(DUMBBELL_ENCODE_KEYS, true);
        const x = rec.field('x');
        const start = rec.field('start');
        const end = rec.field('end');
        rec.rows.forEach((row, i) => {
          const p = `${rec.sourcePath}[${i}]`;
          checkNumber(row[start], joinPath(p, start));
          checkNumber(row[end], joinPath(p, end));
        });
        return {
          source: {
            kind: 'records',
            rows: rec.rows,
            rawData: rec.rows,
            ...(rec.dataKey !== undefined && { dataKey: rec.dataKey }),
          },
          encode: horiz ? { x: start, y: x, start, end } : { x, y: start, start, end },
        };
      }
      const arr = readArray();
      if (!arr.length) invalidOption('Dumbbell data must be non-empty', joinPath(path, 'data'));
      if (labels) checkLabelCount(labels, arr.length);
      const rows = arr.map((el, i) => {
        const p = `${path}.data[${i}]`;
        let cat: unknown, start: number, end: number;
        if (Array.isArray(el)) {
          if (el.length !== 3) invalidOption('Expected [name, start, end]', p);
          cat = el[0];
          start = checkNumber(el[1], `${p}[1]`);
          end = checkNumber(el[2], `${p}[2]`);
        } else if (isPlainObject(el)) {
          const obj = checkObj(el, DUMBBELL_OBJ_KEYS, 'dumbbell datum field', p);
          cat = obj['name'] ?? labels?.[i] ?? String(i + 1);
          start = checkNumber(obj['start'], joinPath(p, 'start'));
          end = checkNumber(obj['end'], joinPath(p, 'end'));
        } else {
          invalidOption('Expected [name, start, end] or { name, start, end }', p);
        }
        return { __cat: cat, __start: start, __end: end };
      });
      return {
        source: { kind: 'records', rows, rawData: arr },
        encode: horiz
          ? { x: '__start', y: '__cat', start: '__start', end: '__end' }
          : { x: '__cat', y: '__start', start: '__start', end: '__end' },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'dumbbell' }>;
      const horiz = spec.orientation !== 'vertical';
      return cartesianCompose(
        [
          {
            type: 'line',
            encode: horiz
              ? { x: spec.encode.start, y: spec.encode.y }
              : { x: spec.encode.x, y: spec.encode.start },
          },
          {
            type: 'point',
            encode: horiz
              ? { x: spec.encode.end, y: spec.encode.y }
              : { x: spec.encode.x, y: spec.encode.end },
          },
        ],
        spec.grouped ? [{ type: 'dodge' }] : [],
        horiz,
      );
    },
  }),
  compile: /* @__PURE__ */ cartesianCompiler('dumbbell', (ctx, spec, catBuilt, valBuilt, horiz) => {
    const { series: s, seriesIndex, table, baseColor, paletteColor, states, theme, nodeRef } = ctx;
    if (valBuilt.kind !== 'linear' && valBuilt.kind !== 'log') return;
    const catField = horiz ? spec.encode.y : spec.encode.x;
    const getStart = table.col(spec.encode.start);
    const getEnd = table.col(spec.encode.end);
    const { len, thickness, position } = bandSlot(ctx, catBuilt, horiz, catField);
    const userStyle = (s.style ?? {}) as DumbbellStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
    const endFill =
      userStyle.endColor !== undefined
        ? (resolveStyleColors(
            { fill: userStyle.endColor },
            theme,
            `series[${seriesIndex}].style.endColor`,
          ).fill ?? baseColor)
        : (resolved.fill ?? baseColor);
    const startFill =
      userStyle.startColor !== undefined
        ? (resolveStyleColors(
            { fill: userStyle.startColor },
            theme,
            `series[${seriesIndex}].style.startColor`,
          ).fill ?? paletteColor(1))
        : paletteColor(1);
    const lineStroke =
      userStyle.lineColor !== undefined
        ? (resolveStyleColors(
            { stroke: userStyle.lineColor },
            theme,
            `series[${seriesIndex}].style.lineColor`,
          ).stroke ??
          theme.tokens['border'] ??
          '#94a3b8')
        : theme.mutedText;
    const lineWidth = userStyle.lineWidth ?? 2.5;
    const dotR = userStyle.dotRadius ?? 5.5;

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    for (let i = 0; i < len; i++) {
      const pos = position(i);
      const rawStart = getStart(i);
      const rawEnd = getEnd(i);
      const pStart = mapCoord(valBuilt, rawStart);
      const pEnd = mapCoord(valBuilt, rawEnd);
      if (pos === undefined || pStart === undefined || pEnd === undefined) continue;
      const c = round(pos + thickness / 2);
      const sPx = round(pStart);
      const ePx = round(pEnd);
      const d = horiz ? `M ${sPx} ${c} L ${ePx} ${c}` : `M ${c} ${sPx} L ${c} ${ePx}`;
      nodes.push(
        {
          kind: 'path',
          id: `stem-${i}`,
          d,
          style: { stroke: lineStroke, strokeWidth: lineWidth },
        },
        {
          kind: 'circle',
          id: `start-${i}`,
          cx: horiz ? sPx : c,
          cy: horiz ? c : sPx,
          r: dotR,
          style: { fill: startFill, stroke: theme.background, strokeWidth: 1.5 },
          ref: nodeRef(i),
        },
        {
          kind: 'circle',
          id: `end-${i}`,
          cx: horiz ? ePx : c,
          cy: horiz ? c : ePx,
          r: dotR,
          style: { fill: endFill, stroke: theme.background, strokeWidth: 1.5 },
          ref: nodeRef(i),
        },
      );
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keys[i]!,
        x: horiz ? ePx : c,
        y: horiz ? c : ePx,
        color: endFill,
        kind: 'circle',
        value: typeof rawEnd === 'number' ? rawEnd : null,
      });
    }
    return { nodes, anchors, meta: { seriesId: s.id, type: 'dumbbell', states } };
  }),
};
