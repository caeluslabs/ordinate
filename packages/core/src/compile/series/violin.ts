import type { ViolinStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import {
  checkArray,
  checkBool,
  checkColor,
  checkGraphicStyle,
  checkLabelCount,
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
import { gaussianKde, quantiles, sortedFinite } from './kde.js';

const VIOLIN_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  boxWidth: checkPositive,
  medianColor: checkColor,
  showBox: (v, p) => checkBool(v, true, p),
};

interface ViolinRow extends Record<string, unknown> {
  readonly __cat: string | number | Date;
  readonly __min: number;
  readonly __q1: number;
  readonly __median: number;
  readonly __q3: number;
  readonly __max: number;
  readonly __lo: number;
  readonly __hi: number;
  readonly __xs: readonly number[];
  readonly __ys: readonly number[];
  readonly __maxY: number;
}

/** Registered Scene IR compiler for Cartesian KDE `violin` distributions. */
export const violinSeriesCompiler: SeriesCompiler = {
  type: 'violin',
  normalizer: /* @__PURE__ */ bandNormalizer('violin', {
    checkStyle: /* @__PURE__ */ styleValidator(VIOLIN_STYLE_SCHEMA),
    checkStateStyle: checkGraphicStyle,
    traits: {
      dodge: true,
      clipBounded: true,
      acceptsLabels: true,
      valueHeader: 'Median',
      formatCell: (_spec, table, index, fmt, format) => {
        const row = table.rows[index] as ViolinRow | undefined;
        return row ? format(row.__median, fmt) : '—';
      },
    },
    extraDomainFields: (_spec, isValue) => (isValue ? ['__lo', '__hi'] : []),
    parseSource(ctx) {
      const { raw, path, labels, readArray, parsed, axes, axis } = ctx;
      if (raw['encode'] !== undefined) {
        invalidOption("'encode' is not supported on 'violin' series", joinPath(path, 'encode'));
      }
      const horiz = parsed.specFields?.['orientation'] === 'horizontal';
      const valAxis = horiz ? axis?.x : axis?.y;
      const positiveOnly = valAxis !== undefined && axes[valAxis]?.type === 'log';
      const bandwidth =
        raw['bandwidth'] === undefined
          ? undefined
          : checkPositive(raw['bandwidth'], joinPath(path, 'bandwidth'));
      const arr = readArray();
      if (!arr.length) invalidOption('Violin data must be non-empty', joinPath(path, 'data'));
      if (labels) checkLabelCount(labels, arr.length);
      const rows: ViolinRow[] = arr.map((el, i) => {
        const itemPath = `${path}.data[${i}]`;
        const samples = checkArray(el, itemPath);
        const sorted = sortedFinite(samples, itemPath);
        const q = quantiles(sorted);
        const kde = gaussianKde(sorted, bandwidth, 40, 1.5, positiveOnly);
        return {
          __cat: labels?.[i] ?? String(i + 1),
          __min: q.min,
          __q1: q.q1,
          __median: q.median,
          __q3: q.q3,
          __max: q.max,
          __lo: kde.lo,
          __hi: kde.hi,
          __xs: kde.xs,
          __ys: kde.ys,
          __maxY: kde.maxY,
        };
      });
      return {
        source: { kind: 'records', rows, rawData: arr },
        encode: horiz ? { x: '__median', y: '__cat' } : { x: '__cat', y: '__median' },
        ...(bandwidth !== undefined && { specFields: { bandwidth } }),
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'violin' }>;
      const horiz = spec.orientation === 'horizontal';
      return cartesianCompose(
        [
          { type: 'area', encode: { ...spec.encode } },
          { type: 'line', encode: { ...spec.encode } },
          { type: 'point', encode: { ...spec.encode } },
        ],
        spec.grouped ? [{ type: 'dodge' }] : [],
        horiz,
      );
    },
  }),
  compile: /* @__PURE__ */ cartesianCompiler('violin', (ctx, spec, catBuilt, valBuilt, horiz) => {
    const { series: s, seriesIndex, table, baseColor, paletteColor, states, theme, nodeRef } = ctx;
    if (valBuilt.kind !== 'linear' && valBuilt.kind !== 'log') return;
    const catField = horiz ? spec.encode.y : spec.encode.x;
    const { len, thickness, position } = bandSlot(ctx, catBuilt, horiz, catField);
    const userStyle = (s.style ?? {}) as ViolinStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
    const opacity = userStyle.opacity ?? 0.42;
    const showBox = userStyle.showBox !== false;
    const medianFill =
      userStyle.medianColor !== undefined
        ? (resolveStyleColors(
            { fill: userStyle.medianColor },
            theme,
            `series[${seriesIndex}].style.medianColor`,
          ).fill ?? theme.background)
        : theme.background;
    const ink = theme.tokens['text'] ?? '#0f172a';
    const halfW = Math.max(4, thickness * 0.44);
    const boxHalf = Math.min(halfW * 0.45, (userStyle.boxWidth ?? 7) / 2);

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    for (let i = 0; i < len; i++) {
      const row = table.rows[i] as ViolinRow | undefined;
      const pos = position(i);
      if (!row || pos === undefined) continue;
      const c = round(pos + thickness / 2);
      const xs = row.__xs;
      const ys = row.__ys;
      const maxY = row.__maxY || 1;

      let forward = '';
      let backward = '';
      const fwdPts: number[] = [];
      const bwdPts: number[] = [];
      for (let k = 0; k < xs.length; k++) {
        const vp = mapCoord(valBuilt, xs[k]!);
        if (vp === undefined) continue;
        const w = round((ys[k]! / maxY) * halfW);
        const v = round(vp);
        const xp = horiz ? v : round(c + w);
        const yp = horiz ? round(c + w) : v;
        const xn = horiz ? v : round(c - w);
        const yn = horiz ? round(c - w) : v;
        fwdPts.push(xp, yp);
        bwdPts.push(xn, yn);
        const ptPos = `${xp} ${yp}`;
        const ptNeg = `${xn} ${yn}`;
        forward += forward ? ` L ${ptPos}` : `M ${ptPos}`;
        backward = ` L ${ptNeg}` + backward;
      }
      if (!forward) continue;
      const ring = [...fwdPts];
      for (let k = bwdPts.length - 2; k >= 0; k -= 2) ring.push(bwdPts[k]!, bwdPts[k + 1]!);
      const rowFill =
        resolved.fill ??
        (s.color !== undefined || ctx.stackContext.series.length > 1 ? baseColor : paletteColor(i));
      const rowStroke = resolved.stroke ?? rowFill;
      nodes.push({
        kind: 'path',
        id: `violin-${i}`,
        d: `${forward}${backward} Z`,
        hitPolygons: [ring],
        style: {
          fill: rowFill,
          stroke: rowStroke,
          strokeWidth: resolved.strokeWidth ?? 1.5,
          opacity,
        },
        ref: nodeRef(i),
      });

      const pMin = mapCoord(valBuilt, row.__min);
      const pQ1 = mapCoord(valBuilt, row.__q1);
      const pMed = mapCoord(valBuilt, row.__median);
      const pQ3 = mapCoord(valBuilt, row.__q3);
      const pMax = mapCoord(valBuilt, row.__max);
      if (pMin !== undefined && pMax !== undefined) {
        const dW = horiz
          ? `M ${round(pMin)} ${c} L ${round(pMax)} ${c}`
          : `M ${c} ${round(pMin)} L ${c} ${round(pMax)}`;
        nodes.push({ kind: 'path', d: dW, style: { stroke: ink, strokeWidth: 1.5 } });
      }
      if (showBox && pQ1 !== undefined && pQ3 !== undefined) {
        const x0 = horiz ? Math.min(pQ1, pQ3) : c - boxHalf;
        const y0 = horiz ? c - boxHalf : Math.min(pQ1, pQ3);
        const rw = horiz ? Math.max(2, Math.abs(pQ3 - pQ1)) : boxHalf * 2;
        const rh = horiz ? boxHalf * 2 : Math.max(2, Math.abs(pQ3 - pQ1));
        nodes.push({
          kind: 'rect',
          x: round(x0),
          y: round(y0),
          width: round(rw),
          height: round(rh),
          radius: 1.5,
          style: { fill: ink, opacity: 0.78 },
        });
      }
      if (pMed !== undefined) {
        const mx = horiz ? round(pMed) : c;
        const my = horiz ? c : round(pMed);
        nodes.push({
          kind: 'circle',
          cx: mx,
          cy: my,
          r: 2.5,
          style: { fill: medianFill, stroke: ink, strokeWidth: 1 },
        });
        anchors.push({
          seriesId: s.id,
          dataIndex: i,
          key: table.keys[i]!,
          x: mx,
          y: my,
          color: rowFill,
          kind: 'circle',
          value: row.__median,
        });
      }
    }
    return { nodes, anchors, meta: { seriesId: s.id, type: 'violin', states } };
  }),
};

// Keep `words` tree-shake friendly and avoid unused import lint if refactored.
void words;
