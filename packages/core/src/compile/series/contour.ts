import type { ContourStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import {
  checkColor,
  checkGraphicStyle,
  checkNumber,
  checkPositive,
  joinPath,
  words,
  graphicStyleValidator,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
} from '../series-compiler.js';
import { cartesianCompiler, cartesianCompose, isDarkBg } from './helpers.js';
import { quantiles, silvermanBandwidth } from './kde.js';

const CONTOUR_ENCODE_KEYS = /* @__PURE__ */ words('x y');
const LIGHT_RAMP = [
  '#fef3c7',
  '#fde68a',
  '#fdba74',
  '#fb923c',
  '#f43f5e',
  '#c026d3',
  '#6d28d9',
  '#3b0764',
];
const DARK_RAMP = [
  '#4c1d95',
  '#6d28d9',
  '#a21caf',
  '#e11d48',
  '#f97316',
  '#facc15',
  '#fef08a',
  '#ffffff',
];

type Pt = readonly [number, number];

function lerpPt(
  x0: number,
  y0: number,
  v0: number,
  x1: number,
  y1: number,
  v1: number,
  t: number,
): Pt {
  const dv = v1 - v0;
  const f = Math.abs(dv) < 1e-12 ? 0.5 : Math.max(0, Math.min(1, (t - v0) / dv));
  return [x0 + f * (x1 - x0), y0 + f * (y1 - y0)];
}

/** Clip polygon to half-plane `f(p) >= level` (Sutherland-Hodgman edge clipper). */
function clipCell(corners: readonly (readonly [number, number, number])[], level: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    const aIn = a[2] >= level;
    const bIn = b[2] >= level;
    if (aIn) out.push([a[0], a[1]]);
    if (aIn !== bIn) out.push(lerpPt(a[0], a[1], a[2], b[0], b[1], b[2], level));
  }
  return out;
}

function appendPoly(pts: readonly Pt[]): string {
  if (pts.length < 3) return '';
  let d = `M ${round(pts[0]![0])} ${round(pts[0]![1])}`;
  for (let i = 1; i < pts.length; i++) d += ` L ${round(pts[i]![0])} ${round(pts[i]![1])}`;
  return d + ' Z ';
}

/** Saddle-disambiguated Marching Squares isoline segments for one grid cell. */
function isoSegments(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  v00: number,
  v10: number,
  v11: number,
  v01: number,
  level: number,
): string {
  const b0 = v00 >= level ? 8 : 0;
  const b1 = v10 >= level ? 4 : 0;
  const b2 = v11 >= level ? 2 : 0;
  const b3 = v01 >= level ? 1 : 0;
  const code = b0 | b1 | b2 | b3;
  if (code === 0 || code === 15) return '';
  const top = () => lerpPt(x0, y0, v00, x1, y0, v10, level);
  const right = () => lerpPt(x1, y0, v10, x1, y1, v11, level);
  const bot = () => lerpPt(x0, y1, v01, x1, y1, v11, level);
  const left = () => lerpPt(x0, y0, v00, x0, y1, v01, level);
  const seg = (a: Pt, b: Pt) => `M ${round(a[0])} ${round(a[1])} L ${round(b[0])} ${round(b[1])} `;
  const centerHigh = (v00 + v10 + v11 + v01) / 4 >= level;
  switch (code) {
    case 1:
    case 14:
      return seg(left(), bot());
    case 2:
    case 13:
      return seg(bot(), right());
    case 3:
    case 12:
      return seg(left(), right());
    case 4:
    case 11:
      return seg(top(), right());
    case 6:
    case 9:
      return seg(top(), bot());
    case 7:
    case 8:
      return seg(left(), top());
    case 5:
      return centerHigh
        ? seg(left(), top()) + seg(bot(), right())
        : seg(left(), bot()) + seg(top(), right());
    case 10:
      return centerHigh
        ? seg(left(), bot()) + seg(top(), right())
        : seg(left(), top()) + seg(bot(), right());
    default:
      return '';
  }
}

/** Registered Scene IR compiler for 2D Gaussian KDE Marching Squares `contour` plots. */
export const contourSeriesCompiler: SeriesCompiler = {
  type: 'contour',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis levels bandwidth'),
    traits: { hideChartLegend: true, clipBounded: true },
    cartesian: true,
    encodeKeys: CONTOUR_ENCODE_KEYS,
    allowPoints: true,
    scatterPoints: true,
    checkStyle: /* @__PURE__ */ graphicStyleValidator({
      colorRange: (v, p) => {
        if (!Array.isArray(v) || v.length < 2) {
          invalidOption('colorRange requires at least 2 colors', p);
        }
        return v.map((c, i) => checkColor(c, `${p}[${i}]`));
      },
      strokeWidth: checkPositive,
      showPoints: (v, p) => {
        if (typeof v !== 'boolean') invalidOption('Expected boolean', p);
        return v;
      },
    }),
    checkStateStyle: checkGraphicStyle,
    validateRow(row, enc, prefix) {
      checkNumber(row[enc['x']!], prefix + enc['x']!);
      checkNumber(row[enc['y']!], prefix + enc['y']!);
    },
    parseSeries({ raw, path }) {
      const levels =
        raw['levels'] === undefined
          ? undefined
          : checkNumber(raw['levels'], joinPath(path, 'levels'), 2, 16);
      if (levels !== undefined && !Number.isInteger(levels)) {
        invalidOption('levels must be an integer between 2 and 16', joinPath(path, 'levels'));
      }
      const bandwidth =
        raw['bandwidth'] === undefined
          ? undefined
          : checkPositive(raw['bandwidth'], joinPath(path, 'bandwidth'));
      return {
        specFields: {
          ...(levels !== undefined && { levels }),
          ...(bandwidth !== undefined && { bandwidth }),
        },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'contour' }>;
      return cartesianCompose([
        { type: 'area', encode: { ...spec.encode } },
        { type: 'line', encode: { ...spec.encode } },
      ]);
    },
  },
  compile: /* @__PURE__ */ cartesianCompiler('contour', (ctx, spec, xBuilt, yBuilt) => {
    const { series: s, seriesIndex: idx, table, states, theme, plot, nodeRef } = ctx;
    if (
      (xBuilt.kind !== 'linear' && xBuilt.kind !== 'log') ||
      (yBuilt.kind !== 'linear' && yBuilt.kind !== 'log') ||
      !table.rows.length
    ) {
      return;
    }
    const ptsX: number[] = [];
    const ptsY: number[] = [];
    for (let i = 0; i < table.rows.length; i++) {
      const row = table.rows[i]!;
      const px = xBuilt.scale(row[spec.encode.x] as number);
      const py = yBuilt.scale(row[spec.encode.y] as number);
      if (Number.isFinite(px) && Number.isFinite(py)) {
        ptsX.push(px);
        ptsY.push(py);
      }
    }
    if (!ptsX.length) return;

    const sx = [...ptsX].sort((a, b) => a - b);
    const sy = [...ptsY].sort((a, b) => a - b);
    const qx = quantiles(sx);
    const qy = quantiles(sy);
    const bwX =
      spec.bandwidth !== undefined
        ? Math.max(
            4,
            spec.bandwidth *
              (plot.width /
                Math.max(1e-6, Math.abs(xBuilt.scale.domain[1] - xBuilt.scale.domain[0]))),
          )
        : silvermanBandwidth(sx, qx.q1, qx.q3);
    const bwY =
      spec.bandwidth !== undefined
        ? Math.max(
            4,
            spec.bandwidth *
              (plot.height /
                Math.max(1e-6, Math.abs(yBuilt.scale.domain[1] - yBuilt.scale.domain[0]))),
          )
        : silvermanBandwidth(sy, qy.q1, qy.q3);

    const gridN = 32,
      g1 = gridN + 1,
      cellW = plot.width / gridN,
      cellH = plot.height / gridN,
      vals = new Float64Array(g1 * g1),
      inv2Bx2 = 1 / (2 * bwX * bwX),
      inv2By2 = 1 / (2 * bwY * bwY),
      ex = new Float64Array(g1),
      ey = new Float64Array(g1),
      cutX = bwX * 5.66,
      cutY = bwY * 5.66;
    for (let k = 0; k < ptsX.length; k++) {
      const xk = ptsX[k]!,
        yk = ptsY[k]!,
        gx0 = Math.max(0, Math.floor((xk - cutX - plot.x) / cellW)),
        gx1 = Math.min(gridN, Math.ceil((xk + cutX - plot.x) / cellW)),
        gy0 = Math.max(0, Math.floor((yk - cutY - plot.y) / cellH)),
        gy1 = Math.min(gridN, Math.ceil((yk + cutY - plot.y) / cellH));
      for (let gx = gx0; gx <= gx1; gx++)
        ex[gx] = Math.exp(-((plot.x + gx * cellW - xk) ** 2) * inv2Bx2);
      for (let gy = gy0; gy <= gy1; gy++)
        ey[gy] = Math.exp(-((plot.y + gy * cellH - yk) ** 2) * inv2By2);
      for (let gy = gy0; gy <= gy1; gy++) {
        const eyv = ey[gy]!,
          off = gy * g1;
        for (let gx = gx0; gx <= gx1; gx++) vals[off + gx]! += eyv * ex[gx]!;
      }
    }
    let maxD = 0,
      peakX = plot.x + plot.width / 2,
      peakY = plot.y + plot.height / 2;
    for (let i = 0; i < vals.length; i++) {
      if (vals[i]! > maxD) {
        maxD = vals[i]!;
        peakX = plot.x + (i % g1) * cellW;
        peakY = plot.y + ((i / g1) | 0) * cellH;
      }
    }
    if (maxD <= 0) return;

    const levels = spec.levels ?? 7;
    const userStyle = (s.style ?? {}) as ContourStyle;
    const ramp = userStyle.colorRange?.length
      ? userStyle.colorRange.map(
          (c, i) =>
            resolveStyleColors({ fill: c }, theme, `series[${idx}].style.colorRange[${i}]`).fill ??
            c,
        )
      : isDarkBg(theme.background)
        ? DARK_RAMP
        : LIGHT_RAMP;
    const pickColor = (l: number) =>
      ramp[
        Math.min(ramp.length - 1, Math.round((l / Math.max(1, levels - 1)) * (ramp.length - 1)))
      ]!;
    const strokeW = userStyle.strokeWidth ?? 0.9;

    const children: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    for (let l = 0; l < levels; l++) {
      const threshold = maxD * ((l + 0.65) / (levels + 0.35));
      let fillD = '';
      let lineD = '';
      const hitPolygons: number[][] = [];
      let anchorX = peakX;
      let anchorY = peakY;
      let hasAnchor = false;
      for (let gy = 0; gy < gridN; gy++) {
        const y0 = plot.y + gy * cellH;
        const y1 = y0 + cellH;
        for (let gx = 0; gx < gridN; gx++) {
          const x0 = plot.x + gx * cellW;
          const x1 = x0 + cellW;
          const v00 = vals[gy * (gridN + 1) + gx]!;
          const v10 = vals[gy * (gridN + 1) + gx + 1]!;
          const v11 = vals[(gy + 1) * (gridN + 1) + gx + 1]!;
          const v01 = vals[(gy + 1) * (gridN + 1) + gx]!;
          if (Math.max(v00, v10, v11, v01) < threshold) continue;
          const poly = clipCell(
            [
              [x0, y0, v00],
              [x1, y0, v10],
              [x1, y1, v11],
              [x0, y1, v01],
            ],
            threshold,
          );
          if (poly.length >= 3) {
            fillD += appendPoly(poly);
            const flat: number[] = [];
            for (const p of poly) flat.push(round(p[0]), round(p[1]));
            hitPolygons.push(flat);
            if (!hasAnchor) {
              let sx0 = 0;
              let sy0 = 0;
              for (const p of poly) {
                sx0 += p[0];
                sy0 += p[1];
              }
              anchorX = sx0 / poly.length;
              anchorY = sy0 / poly.length;
              hasAnchor = true;
            }
          }
          lineD += isoSegments(x0, y0, x1, y1, v00, v10, v11, v01, threshold);
        }
      }
      const color = pickColor(l);
      if (fillD) {
        children.push({
          kind: 'path',
          id: `contour-fill-${l}`,
          d: fillD.trim(),
          hitPolygons,
          style: { fill: color, stroke: color, strokeWidth: 0.4, opacity: 0.88 },
          ref: nodeRef(l),
        });
      }
      if (lineD) {
        children.push({
          kind: 'path',
          id: `contour-iso-${l}`,
          d: lineD.trim(),
          style: {
            stroke: pickColor(Math.min(levels - 1, l + 1)),
            strokeWidth: strokeW,
            opacity: 0.72,
          },
        });
      }
      anchors.push({
        seriesId: s.id,
        dataIndex: l,
        key: `level-${l + 1}`,
        x: round(anchorX),
        y: round(anchorY),
        color,
        kind: 'rect',
        value: round(threshold / ptsX.length),
      });
    }

    if (userStyle.showPoints) {
      const dotColor = theme.tokens['text'] ?? '#0f172a';
      for (let k = 0; k < ptsX.length; k++) {
        children.push({
          kind: 'circle',
          cx: round(ptsX[k]!),
          cy: round(ptsY[k]!),
          r: 2,
          style: { fill: dotColor, opacity: 0.45 },
        });
      }
    }

    return { nodes: children, anchors, meta: { seriesId: s.id, type: 'contour', states } };
  }),
};
