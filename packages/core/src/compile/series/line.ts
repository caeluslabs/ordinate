import type { Key } from '../../api/ordinate-api.js';
import { invalidOption, OrdinateError } from '../../diagnostics/errors.js';
import type { Curve, Mark } from '../../model/composition.js';
import { resolveCurve } from '../../model/curve.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { checkEnum, defined, fail, joinPath, words } from '../../normalize/validate.js';
import {
  cartesianCompose,
  CART_ENCODE_KEYS,
  checkLineStyle,
  normalizeArea,
  profileStyles,
} from './helpers.js';
import type { SceneNode, SceneStyle } from '../../scene/types.js';
import { decimateIndices } from '../decimate.js';
import { stackSample } from '../stack-sample.js';
import {
  mapCoord,
  round,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';

type AnyPoint = readonly [number, number];
const xy = (x: number, y: number): string => `${round(x)} ${round(y)}`;

/** Builds an SVG path string from points using the resolved composition `Curve` (Amendment A8). */
export function buildCurvePath(points: readonly AnyPoint[], curve: Curve): string {
  const n = points.length;
  if (n === 0) return '';
  const p0 = points[0]!;
  if (n === 1) return `M ${xy(p0[0], p0[1])}`;

  const parts = [`M ${xy(p0[0], p0[1])}`];

  if (curve === 'linear') {
    for (let i = 1; i < n; i++) parts.push(`L ${xy(points[i]![0], points[i]![1])}`);
    return parts.join(' ');
  }

  if (curve === 'step' || curve === 'stepBefore' || curve === 'stepAfter') {
    for (let i = 1; i < n; i++) {
      const [x0, y0] = points[i - 1]!;
      const [x1, y1] = points[i]!;
      if (curve === 'stepBefore') {
        parts.push(`L ${xy(x0, y1)} L ${xy(x1, y1)}`);
      } else if (curve === 'stepAfter') {
        parts.push(`L ${xy(x1, y0)} L ${xy(x1, y1)}`);
      } else {
        const xm = (x0 + x1) / 2;
        parts.push(`L ${xy(xm, y0)} L ${xy(xm, y1)} L ${xy(x1, y1)}`);
      }
    }
    return parts.join(' ');
  }

  if (curve === 'monotone') {
    const dx: number[] = [];
    const slope: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const h = points[i + 1]![0] - points[i]![0];
      dx.push(h);
      slope.push(h === 0 ? 0 : (points[i + 1]![1] - points[i]![1]) / h);
    }
    const tangents: number[] = new Array<number>(n).fill(0);
    tangents[0] = slope[0]!;
    tangents[n - 1] = slope[n - 2]!;
    for (let i = 1; i < n - 1; i++) {
      const s0 = slope[i - 1]!;
      const s1 = slope[i]!;
      if (s0 * s1 <= 0) {
        tangents[i] = 0;
      } else {
        const w1 = 2 * dx[i]! + dx[i - 1]!;
        const w2 = dx[i]! + 2 * dx[i - 1]!;
        tangents[i] = (w1 + w2) / (w1 / s0 + w2 / s1);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const [x0, y0] = points[i]!;
      const [x1, y1] = points[i + 1]!;
      const h = (x1 - x0) / 3;
      parts.push(
        `C ${xy(x0 + h, y0 + tangents[i]! * h)} ${xy(x1 - h, y1 - tangents[i + 1]! * h)} ${xy(x1, y1)}`,
      );
    }
    return parts.join(' ');
  }

  const t = curve.smoothing * 0.5;
  for (let i = 0; i < n - 1; i++) {
    const prev = points[Math.max(0, i - 1)]!;
    const curr = points[i]!;
    const next = points[i + 1]!;
    const after = points[Math.min(n - 1, i + 2)]!;
    const cp1x = curr[0] + (next[0] - prev[0]) * (t / 3);
    const cp1y = curr[1] + (next[1] - prev[1]) * (t / 3);
    const cp2x = next[0] - (after[0] - curr[0]) * (t / 3);
    const cp2y = next[1] - (after[1] - curr[1]) * (t / 3);
    parts.push(`C ${xy(cp1x, cp1y)} ${xy(cp2x, cp2y)} ${xy(next[0], next[1])}`);
  }
  return parts.join(' ');
}

/** Registered Scene IR compiler for cartesian `line` & `area` series. */
export const lineSeriesCompiler: SeriesCompiler = {
  type: 'line',
  normalizer: {
    extraKeys: /* @__PURE__ */ words(
      'color style encode axis stack stackMode smooth step area decimation',
    ),
    cartesian: true,
    stackable: true,
    encodeKeys: CART_ENCODE_KEYS,
    allowPoints: true,
    checkStyle: checkLineStyle,
    checkEncode(encode, encodePath) {
      if (encode['color'] !== undefined) {
        fail('unsupported', "Lines do not support 'encode.color'", `${encodePath}.color`);
      }
    },
    parseSeries({ raw, path, axes, axis, stack }) {
      if (stack !== undefined && axes[axis!.y]?.type === 'log') {
        fail(
          'unsupported',
          "Log scale is not supported for stacked 'line' series",
          joinPath(path, 'stack'),
        );
      }
      const optEnum = <T extends string>(k: string, vals: readonly T[]) =>
        raw[k] === undefined ? undefined : checkEnum(raw[k], vals, k, joinPath(path, k));
      const decimation = optEnum('decimation', ['auto', 'off']);
      const step = optEnum('step', ['before', 'middle', 'after']);
      const smooth = raw['smooth'] as boolean | number | undefined;
      if (smooth !== undefined && typeof smooth !== 'boolean' && typeof smooth !== 'number') {
        invalidOption('Expected boolean or number between 0 and 1', joinPath(path, 'smooth'));
      }
      try {
        resolveCurve({ smooth, step });
      } catch (err) {
        if (err instanceof OrdinateError) {
          fail(err.code, err.message, joinPath(path, step !== undefined ? 'step' : 'smooth'));
        }
        throw err;
      }
      const area = normalizeArea(raw, path);
      return {
        area,
        decimation,
        specFields: defined({ smooth, step, area: area?.enabled ? true : undefined }),
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'line' }>;
      const curve = resolveCurve({ smooth: spec.smooth, step: spec.step });
      const encode = { ...spec.encode };
      const line: Mark<Record<string, unknown>> = { type: 'line', encode, curve };
      return cartesianCompose(
        spec.area ? [{ type: 'area', encode, curve }, line] : [line],
        spec.stack
          ? [{ type: 'stack', groupBy: spec.encode.x, mode: spec.stackMode ?? 'normal' }]
          : undefined,
      );
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const { series: s, table, states, theme, plot, scales, hidden, nodeRef, adjustments } = ctx;
    if (hidden?.has(s.id) || s.spec.type !== 'line' || !s.axis) return { nodes: [], anchors: [] };

    const lineSpec = s.spec;
    const xBuilt = scales.get(s.axis.x);
    const yBuilt = scales.get(s.axis.y);
    if (!xBuilt || !yBuilt) return { nodes: [], anchors: [] };

    const { strokeColor, baseLineStyle, baseAreaStyle } = profileStyles(ctx);
    const ptBaseStyle: SceneStyle = {
      fill: strokeColor,
      stroke: theme.background,
      strokeWidth: 1.5,
    };
    const prior = ctx.previous;
    if (prior?.meta && 'count' in prior.anchors) {
      return {
        ...prior,
        nodes: prior.nodes.map((node) => ({
          ...node,
          style:
            node.kind === 'circle'
              ? ptBaseStyle
              : node.id?.startsWith('area-')
                ? baseAreaStyle
                : baseLineStyle,
        })),
        anchors: { ...prior.anchors, color: strokeColor },
        meta: {
          ...prior.meta,
          states,
          baseLineStroke: strokeColor,
          backgroundColor: theme.background,
          baseAreaOpacity: baseAreaStyle.opacity ?? 0.15,
        },
      };
    }

    const lineMark = s.composition.marks.find((m) => m.type === 'line');
    const curve: Curve =
      lineMark && 'curve' in lineMark && lineMark.curve ? lineMark.curve : 'linear';
    const areaMark = s.composition.marks.find((m) => m.type === 'area');

    const baseYVal =
      yBuilt.kind === 'linear'
        ? Math.min(Math.max(0, yBuilt.scale.domain[0]), yBuilt.scale.domain[1])
        : 0;
    const baseYPx = yBuilt.kind === 'linear' ? yBuilt.scale(baseYVal) : plot.y + plot.height;
    const origin = { horiz: false, basePx: round(baseYPx) };

    const len = table.rawData.length;
    // Store projected coordinates once. Keep full precision through sampling,
    // then round in place for the interaction columns.
    const xs = new Float64Array(len);
    const ys = new Float64Array(len);
    const bottoms = areaMark && lineSpec.stack ? new Float64Array(len) : undefined;
    // A complete tuple line already has a validated value column. If projection
    // drops a point, compact only the remaining values into a private buffer.
    const sourceValues = s.source.kind === 'points' ? s.source.columns?.[1] : undefined;
    let values = sourceValues ?? new Float64Array(len);
    const dataIndices = new Int32Array(len);
    const segments: [number, number][] = [];
    let start = 0;
    let totalPoints = 0;
    const getX = table.col(lineSpec.encode.x);
    const getY = table.col(lineSpec.encode.y);
    const keyAt = table.keyed ? (i: number) => table.keys[i]! : (i: number) => i;
    const flush = () => {
      if (totalPoints > start) segments.push([start, totalPoints]);
      start = totalPoints;
    };
    const seriesRanges =
      lineSpec.stack && yBuilt.kind === 'linear' ? adjustments.stackRanges.get(s.id) : undefined;
    for (let i = 0; i < len; i++) {
      const rawX = getX(i);
      const rawY = getY(i);
      const px = mapCoord(xBuilt, rawX);
      if (px === undefined || typeof rawY !== 'number' || !Number.isFinite(rawY)) {
        flush();
        continue;
      }
      let y0Px = baseYPx;
      let y1Val = rawY;
      if (lineSpec.stack && yBuilt.kind === 'linear') {
        const rStart = seriesRanges?.[i * 2];
        if (rStart === undefined || Number.isNaN(rStart)) {
          flush();
          continue;
        }
        y0Px = yBuilt.scale(rStart);
        y1Val = seriesRanges![i * 2 + 1]!;
      }
      const py = mapCoord(yBuilt, y1Val);
      if (py === undefined) {
        flush();
        continue;
      }
      xs[totalPoints] = px;
      ys[totalPoints] = py;
      if (bottoms) bottoms[totalPoints] = y0Px;
      dataIndices[totalPoints] = i;
      if (values === sourceValues && totalPoints !== i) values = values.slice();
      if (values !== sourceValues) values[totalPoints] = rawY;
      totalPoints++;
    }
    flush();

    const nodes: SceneNode[] = [];
    const allowDecimate = !ctx.fullResolution && s.decimation !== 'off';
    const sample =
      allowDecimate && lineSpec.stack
        ? stackSample(ctx, lineSpec.stack, xs.subarray(0, segments[0]?.[1] ?? 0))
        : undefined;
    let anyDecimated = false;
    segments.forEach(([start, end], segIdx) => {
      const span = Math.max(1, Math.min(plot.width, Math.abs(xs[end - 1]! - xs[start]!)));
      const indices =
        allowDecimate && !lineSpec.stack ? decimateIndices(xs, ys, start, end, span) : undefined;
      if (sample || indices) anyDecimated = true;
      const topPts: AnyPoint[] = [];
      const bottomPts: AnyPoint[] = [];
      const append = (i: number) => {
        topPts.push([xs[i]!, ys[i]!]);
        if (areaMark) bottomPts.push([xs[i]!, bottoms?.[i] ?? baseYPx]);
      };
      if (indices) indices.forEach(append);
      else for (let i = start; i < end; i++) if (!sample || sample.has(dataIndices[i]!)) append(i);
      const topD = buildCurvePath(topPts, curve);
      if (areaMark && topPts.length > 1) {
        bottomPts.reverse();
        const revCurve: Curve =
          curve === 'stepBefore' ? 'stepAfter' : curve === 'stepAfter' ? 'stepBefore' : curve;
        const bottomD = buildCurvePath(bottomPts, revCurve).replace(/^M/, 'L');
        nodes.push({
          kind: 'path',
          id: `area-${segIdx}`,
          d: `${topD} ${bottomD} Z`,
          style: baseAreaStyle,
        });
      }
      if (topPts.length > 1) {
        nodes.push({ kind: 'path', id: `line-${segIdx}`, d: topD, style: baseLineStyle });
      }
    });

    const suppressMarkers =
      allowDecimate && (anyDecimated || (totalPoints > 1 && plot.width / (totalPoints - 1) < 6));
    const keys = table.keyed ? new Array<Key>(totalPoints) : undefined;
    // Gaps and isolated points need a reverse index. Continuous lines use the
    // data index directly, sharing the rounded anchor coordinates.
    const lookup =
      suppressMarkers && segments.length > 1 ? new Int32Array(len).fill(-1) : undefined;
    let size = 0;
    for (const [start, end] of segments) {
      const single = end - start === 1;
      for (let i = start; i < end; i++) {
        const di = dataIndices[i]!;
        const cx = (xs[i] = round(xs[i]!));
        const cy = (ys[i] = round(ys[i]!));
        if (keys) keys[i] = keyAt(di);
        if (!suppressMarkers || single) {
          nodes.push({
            kind: 'circle',
            cx,
            cy,
            r: single ? 4 : 3.5,
            style: ptBaseStyle,
            ref: nodeRef(di),
          });
        } else {
          if (lookup) lookup[di] = i;
          size++;
        }
      }
    }
    const position = (k: number) => (lookup ? (lookup[k] ?? -1) : k - dataIndices[0]!);
    const has = (k: number) => Number.isInteger(k) && position(k) >= 0 && position(k) < totalPoints;
    const markerlessAnchors = suppressMarkers
      ? {
          size,
          has,
          get(k: number) {
            const i = position(k);
            return has(k) ? { x: xs[i]!, y: ys[i]! } : undefined;
          },
        }
      : undefined;

    return {
      nodes,
      anchors: {
        seriesId: s.id,
        color: strokeColor,
        kindCode: 1,
        count: totalPoints,
        xs: xs.subarray(0, totalPoints),
        ys: ys.subarray(0, totalPoints),
        values: values.subarray(0, totalPoints),
        dataIndices: dataIndices.subarray(0, totalPoints),
        ...(keys && { keys }),
      },
      origin,
      meta: {
        seriesId: s.id,
        type: 'line',
        states,
        baseAreaOpacity: baseAreaStyle.opacity ?? 0.15,
        ...(markerlessAnchors !== undefined && {
          markerlessAnchors,
          baseLineStroke: strokeColor,
          backgroundColor: theme.background,
        }),
      },
    };
  },
};
