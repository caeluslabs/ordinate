import type { HexbinStyle } from '../../api/ordinate-api.js';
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

const HEXBIN_ENCODE_KEYS = /* @__PURE__ */ words('x y');
const LIGHT_RAMP = ['#fef3c7', '#86efac', '#2dd4bf', '#38bdf8', '#3b82f6', '#4338ca'];
const DARK_RAMP = ['#1e1b4b', '#3730a3', '#0284c7', '#14b8a6', '#4ade80', '#fde047'];
const SQRT3 = Math.sqrt(3);
const HEXBIN_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  colorRange: (v, p) => {
    if (!Array.isArray(v) || v.length < 2) {
      invalidOption('colorRange requires at least 2 colors', p);
    }
    return v.map((c, i) => checkColor(c, `${p}[${i}]`));
  },
};

function isDarkBg(bg: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(bg.trim());
  if (!m) return false;
  const n = parseInt(m[1]!, 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 < 0.5;
}

function cubeRound(qf: number, rf: number): readonly [number, number] {
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const qd = Math.abs(q - qf);
  const rd = Math.abs(r - rf);
  const sd = Math.abs(s - sf);
  if (qd > rd && qd > sd) q = -r - s;
  else if (rd > sd) r = -q - s;
  return [q, r];
}

/** Registered Scene IR compiler for 2D pointy-top hexagonal density `hexbin` charts. */
export const hexbinSeriesCompiler: SeriesCompiler = {
  type: 'hexbin',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis radius'),
    cartesian: true,
    encodeKeys: HEXBIN_ENCODE_KEYS,
    allowPoints: true,
    scatterPoints: true,
    checkStyle: /* @__PURE__ */ styleValidator(HEXBIN_STYLE_SCHEMA),
    checkStateStyle: /* @__PURE__ */ styleValidator(HEXBIN_STYLE_SCHEMA),
    validateRow(row, enc, prefix) {
      checkNumber(row[enc['x']!], prefix + enc['x']!);
      checkNumber(row[enc['y']!], prefix + enc['y']!);
    },
    parseSeries({ raw, path }) {
      const radius =
        raw['radius'] === undefined
          ? undefined
          : checkPositive(raw['radius'], joinPath(path, 'radius'));
      return radius !== undefined ? { specFields: { radius } } : {};
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'hexbin' }>;
      return cartesianCompose([{ type: 'area', encode: { ...spec.encode } }]);
    },
  },
  compile: /* @__PURE__ */ cartesianCompiler('hexbin', (ctx, spec, xBuilt, yBuilt) => {
    const { series: s, seriesIndex, table, states, theme, nodeRef } = ctx;
    if (
      (xBuilt.kind !== 'linear' && xBuilt.kind !== 'log') ||
      (yBuilt.kind !== 'linear' && yBuilt.kind !== 'log') ||
      !table.rows.length
    ) {
      return;
    }
    const radius = Math.max(4, spec.radius ?? 14);
    const userStyle = (s.style ?? {}) as HexbinStyle;
    const ramp = userStyle.colorRange?.length
      ? userStyle.colorRange.map(
          (c, i) =>
            resolveStyleColors({ fill: c }, theme, `series[${seriesIndex}].style.colorRange[${i}]`)
              .fill ?? c,
        )
      : isDarkBg(theme.background)
        ? DARK_RAMP
        : LIGHT_RAMP;

    const bins = new Map<string, { q: number; r: number; count: number }>();
    const { plot } = ctx;
    const ox = plot.x;
    const oy = plot.y;
    let maxCount = 0;
    for (let i = 0; i < table.rows.length; i++) {
      const row = table.rows[i]!;
      const px = xBuilt.scale(row[spec.encode.x] as number);
      const py = yBuilt.scale(row[spec.encode.y] as number);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      const dx = px - ox;
      const dy = py - oy;
      const qf = ((SQRT3 / 3) * dx - (1 / 3) * dy) / radius;
      const rf = ((2 / 3) * dy) / radius;
      const [q, r] = cubeRound(qf, rf);
      const key = `${q},${r}`;
      const existing = bins.get(key);
      if (existing) {
        existing.count++;
        if (existing.count > maxCount) maxCount = existing.count;
      } else {
        bins.set(key, { q, r, count: 1 });
        if (maxCount < 1) maxCount = 1;
      }
    }

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    const stroke = theme.background;
    const binR = radius - 0.5;
    let idx = 0;
    for (const bin of bins.values()) {
      const cx = ox + radius * SQRT3 * (bin.q + bin.r / 2);
      const cy = oy + radius * 1.5 * bin.r;
      const verts: number[] = [];
      let d = '';
      for (let k = 0; k < 6; k++) {
        const angle = (Math.PI / 180) * (60 * k - 30);
        const vx = round(cx + binR * Math.cos(angle));
        const vy = round(cy + binR * Math.sin(angle));
        verts.push(vx, vy);
        d += k === 0 ? `M ${vx} ${vy}` : ` L ${vx} ${vy}`;
      }
      d += ' Z';
      const t = maxCount <= 1 ? 1 : (bin.count - 1) / (maxCount - 1);
      const colorIdx = Math.min(ramp.length - 1, Math.floor(t * (ramp.length - 1) + 1e-9));
      const fill = ramp[colorIdx]!;
      nodes.push({
        kind: 'path',
        id: `hex-${idx}`,
        d,
        hitPolygons: [verts],
        style: { fill, stroke, strokeWidth: 1, opacity: userStyle.opacity ?? 0.92 },
        ref: nodeRef(idx),
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: idx,
        key: `${bin.q}:${bin.r}`,
        x: round(cx),
        y: round(cy),
        color: fill,
        kind: 'circle',
        value: bin.count,
      });
      idx++;
    }
    return { nodes, anchors, meta: { seriesId: s.id, type: 'hexbin', states } };
  }),
};
