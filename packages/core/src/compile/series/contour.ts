import type { ContourStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import {
  checkColor,
  checkNumber,
  checkPositive,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  styleValidator,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
} from '../series-compiler.js';
import { cartesianCompiler, cartesianCompose } from './helpers.js';
import { quantiles, silvermanBandwidth } from './kde.js';

const CONTOUR_ENCODE_KEYS = /* @__PURE__ */ words('x y');
const LIGHT_RAMP = [
  '#eff6ff',
  '#dbeafe',
  '#bfdbfe',
  '#93c5fd',
  '#60a5fa',
  '#3b82f6',
  '#2563eb',
  '#1d4ed8',
];
const DARK_RAMP = [
  '#172554',
  '#1e3a8a',
  '#1e40af',
  '#1d4ed8',
  '#2563eb',
  '#3b82f6',
  '#60a5fa',
  '#93c5fd',
];
const CONTOUR_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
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
};

function isDarkBg(bg: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(bg.trim());
  if (!m) return false;
  const n = parseInt(m[1]!, 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 < 0.5;
}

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
    cartesian: true,
    encodeKeys: CONTOUR_ENCODE_KEYS,
    allowPoints: true,
    scatterPoints: true,
    checkStyle: /* @__PURE__ */ styleValidator(CONTOUR_STYLE_SCHEMA),
    checkStateStyle: /* @__PURE__ */ styleValidator(CONTOUR_STYLE_SCHEMA),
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

    const gridN = 32;
    const cellW = plot.width / gridN;
    const cellH = plot.height / gridN;
    const vals = new Float64Array((gridN + 1) * (gridN + 1));
    const inv2Bx2 = 1 / (2 * bwX * bwX);
    const inv2By2 = 1 / (2 * bwY * bwY);
    let maxD = 0;
    let peakX = plot.x + plot.width / 2;
    let peakY = plot.y + plot.height / 2;

    for (let gy = 0; gy <= gridN; gy++) {
      const py = plot.y + gy * cellH;
      for (let gx = 0; gx <= gridN; gx++) {
        const px = plot.x + gx * cellW;
        let sum = 0;
        for (let k = 0; k < ptsX.length; k++) {
          const dx = px - ptsX[k]!;
          const dy = py - ptsY[k]!;
          sum += Math.exp(-(dx * dx * inv2Bx2 + dy * dy * inv2By2));
        }
        const idxG = gy * (gridN + 1) + gx;
        vals[idxG] = sum;
        if (sum > maxD) {
          maxD = sum;
          peakX = px;
          peakY = py;
        }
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
          if (poly.length >= 3) fillD += appendPoly(poly);
          lineD += isoSegments(x0, y0, x1, y1, v00, v10, v11, v01, threshold);
        }
      }
      const color = pickColor(l);
      if (fillD) {
        children.push({
          kind: 'path',
          id: `contour-fill-${l}`,
          d: fillD.trim(),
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
            stroke: ramp[Math.min(ramp.length - 1, l + 1)] ?? color,
            strokeWidth: strokeW,
            opacity: 0.72,
          },
        });
      }
      anchors.push({
        seriesId: s.id,
        dataIndex: l,
        key: `level-${l + 1}`,
        x: round(peakX),
        y: round(peakY),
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

    const nodes: SceneNode[] = [
      {
        kind: 'group',
        id: `contour-${s.id}`,
        clip: { x: plot.x, y: plot.y, width: plot.width, height: plot.height },
        children,
      },
    ];
    return { nodes, anchors, meta: { seriesId: s.id, type: 'contour', states } };
  }),
};
