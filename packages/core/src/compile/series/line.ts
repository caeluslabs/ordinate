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
import { decimatePoints } from '../decimate.js';
import { stackSample } from '../stack-sample.js';
import {
  mapCoord,
  round,
  type DatumAnchor,
  type SeriesAnchorColumns,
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
    parseSeries({ raw, path }) {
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

    type SegPoint = { x: number; y: number; y0: number; dataIndex: number; value: number };
    const segments: SegPoint[][] = [];
    let current: SegPoint[] = [];

    const len = table.rawData.length;
    const getX = table.col
      ? table.col(lineSpec.encode.x)
      : (i: number) => table.rows[i]?.[lineSpec.encode.x];
    const getY = table.col
      ? table.col(lineSpec.encode.y)
      : (i: number) => table.rows[i]?.[lineSpec.encode.y];
    const keyAt = table.keyed ? (i: number) => table.keys[i]! : (i: number) => i;
    const flush = () => {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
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
      if (py === undefined) continue;
      current.push({ x: px, y: py, y0: y0Px, dataIndex: i, value: rawY });
    }
    flush();

    const { strokeColor, baseLineStyle, baseAreaStyle } = profileStyles(ctx);
    const nodes: SceneNode[] = [];
    let totalPoints = 0;
    for (const seg of segments) totalPoints += seg.length;

    const allowDecimate = !ctx.fullResolution && s.decimation !== 'off';
    const sample =
      allowDecimate && lineSpec.stack
        ? stackSample(ctx, lineSpec.stack, segments[0] ?? [])
        : undefined;
    let anyDecimated = false;
    const drawSegments = segments.map((seg) => {
      if (!allowDecimate || seg.length <= 2) return seg;
      if (lineSpec.stack) {
        if (!sample) return seg;
        anyDecimated = true;
        return seg.filter((pt) => sample.has(pt.dataIndex));
      }
      const segSpan = Math.max(
        1,
        Math.min(plot.width, Math.abs(seg[seg.length - 1]!.x - seg[0]!.x)),
      );
      const res = decimatePoints(seg, segSpan);
      if (res.decimated) anyDecimated = true;
      return res.points;
    });

    const avgSpacing = totalPoints > 1 ? plot.width / (totalPoints - 1) : plot.width;
    const suppressMarkers = allowDecimate && (anyDecimated || avgSpacing < 6);
    const mlCoords = suppressMarkers ? new Float64Array(len * 2).fill(Number.NaN) : undefined;
    let mlSize = 0;
    const markerlessAnchors = mlCoords
      ? {
          get size() {
            return mlSize;
          },
          has(k: number) {
            return Number.isInteger(k) && k >= 0 && k < len && !Number.isNaN(mlCoords[k * 2]!);
          },
          get(k: number) {
            if (!Number.isInteger(k) || k < 0 || k >= len) return undefined;
            const x = mlCoords[k * 2]!;
            return Number.isNaN(x) ? undefined : { x, y: mlCoords[k * 2 + 1]! };
          },
        }
      : undefined;

    drawSegments.forEach((drawSeg, segIdx) => {
      const topPts: AnyPoint[] = drawSeg.map((pt) => [pt.x, pt.y]);
      const topD = buildCurvePath(topPts, curve);
      if (areaMark && drawSeg.length > 1) {
        const bottomPts: AnyPoint[] = [...drawSeg].reverse().map((pt) => [pt.x, pt.y0]);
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
      if (drawSeg.length > 1) {
        nodes.push({ kind: 'path', id: `line-${segIdx}`, d: topD, style: baseLineStyle });
      }
    });

    const ptBaseStyle: SceneStyle = {
      fill: strokeColor,
      stroke: theme.background,
      strokeWidth: 1.5,
    };
    const xs = totalPoints > 0 ? new Float64Array(totalPoints) : undefined;
    const ys = totalPoints > 0 ? new Float64Array(totalPoints) : undefined;
    const values = totalPoints > 0 ? new Float64Array(totalPoints) : undefined;
    const dataIndices = totalPoints > 0 ? new Int32Array(totalPoints) : undefined;
    const keys = totalPoints > 0 && table.keyed ? new Array<Key>(totalPoints) : undefined;
    let anchorIdx = 0;
    for (const seg of segments) {
      const ptBaseR = seg.length === 1 ? 4 : 3.5;
      for (const pt of seg) {
        const rx = round(pt.x);
        const ry = round(pt.y);
        // A singleton has no stroke or area path, so its marker is its only geometry.
        if (!suppressMarkers || seg.length === 1) {
          nodes.push({
            kind: 'circle',
            cx: rx,
            cy: ry,
            r: ptBaseR,
            style: ptBaseStyle,
            ref: nodeRef(pt.dataIndex),
          });
        } else {
          const off = pt.dataIndex * 2;
          if (Number.isNaN(mlCoords![off]!)) mlSize++;
          mlCoords![off] = rx;
          mlCoords![off + 1] = ry;
        }
        xs![anchorIdx] = rx;
        ys![anchorIdx] = ry;
        values![anchorIdx] = pt.value;
        dataIndices![anchorIdx] = pt.dataIndex;
        if (keys) keys[anchorIdx] = keyAt(pt.dataIndex);
        anchorIdx++;
      }
    }

    const anchorCols: SeriesAnchorColumns | undefined =
      totalPoints > 0
        ? {
            seriesId: s.id,
            color: strokeColor,
            kindCode: 1,
            count: totalPoints,
            xs: xs!,
            ys: ys!,
            values: values!,
            dataIndices: dataIndices!,
            ...(keys !== undefined && { keys }),
          }
        : undefined;
    let materializedAnchors: DatumAnchor[] | undefined;

    return {
      nodes,
      get anchors(): readonly DatumAnchor[] {
        if (!anchorCols) return [];
        return (materializedAnchors ??= Array.from({ length: anchorCols.count }, (_, i) => {
          const di = anchorCols.dataIndices[i]!;
          return {
            seriesId: anchorCols.seriesId,
            dataIndex: di,
            key: anchorCols.keys ? anchorCols.keys[i]! : di,
            x: anchorCols.xs[i]!,
            y: anchorCols.ys[i]!,
            color: anchorCols.color,
            kind: 'circle' as const,
            value: anchorCols.values[i]!,
          };
        }));
      },
      ...(anchorCols !== undefined && { anchorCols }),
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
