import { containsPoint } from '../../scene/bounds.js';
import type { Key } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { Curve } from '../../model/composition.js';
import { resolveCurveAt } from '../../model/curve.js';
import type { AnyRow } from '../../normalize/types.js';
import { checkEnum, defined, joinPath } from '../../normalize/validate.js';
import type { SceneNode, SceneStyle } from '../../scene/types.js';
import {
  round,
  type SeriesCompilerContext,
  type SeriesCompilerResult,
} from '../series-compiler.js';

export function curveOptions(raw: AnyRow, path: string) {
  const step =
    raw['step'] === undefined
      ? undefined
      : checkEnum(raw['step'], ['before', 'middle', 'after'], 'step', joinPath(path, 'step'));
  const smooth = raw['smooth'];
  if (smooth !== undefined && typeof smooth !== 'boolean' && typeof smooth !== 'number') {
    invalidOption('Expected boolean or number between 0 and 1', joinPath(path, 'smooth'));
  }
  resolveCurveAt({ smooth, step }, joinPath(path, step !== undefined ? 'step' : 'smooth'));
  return defined({ smooth, step });
}

export type AnyPoint = readonly [number, number];
const xy = (x: number, y: number): string => `${round(x)} ${round(y)}`;

/** Returns one SVG path command per edge `(i - 1) -> i` so colored runs preserve curve tangents. */
export function curveEdgeCommands(points: readonly AnyPoint[], curve: Curve): string[] {
  const n = points.length;
  const edges: string[] = [];
  if (n < 2) return edges;

  if (curve === 'linear') {
    for (let i = 1; i < n; i++) edges.push(`L ${xy(points[i]![0], points[i]![1])}`);
    return edges;
  }

  if (curve === 'step' || curve === 'stepBefore' || curve === 'stepAfter') {
    for (let i = 1; i < n; i++) {
      const [x0, y0] = points[i - 1]!;
      const [x1, y1] = points[i]!;
      if (curve === 'stepBefore') {
        edges.push(`L ${xy(x0, y1)} L ${xy(x1, y1)}`);
      } else if (curve === 'stepAfter') {
        edges.push(`L ${xy(x1, y0)} L ${xy(x1, y1)}`);
      } else {
        const xm = (x0 + x1) / 2;
        edges.push(`L ${xy(xm, y0)} L ${xy(xm, y1)} L ${xy(x1, y1)}`);
      }
    }
    return edges;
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
      edges.push(
        `C ${xy(x0 + h, y0 + tangents[i]! * h)} ${xy(x1 - h, y1 - tangents[i + 1]! * h)} ${xy(x1, y1)}`,
      );
    }
    return edges;
  }

  const t = (curve.smoothing * 0.5) / 3;
  for (let i = 0; i < n - 1; i++) {
    const prev = points[Math.max(0, i - 1)]!;
    const curr = points[i]!;
    const next = points[i + 1]!;
    const after = points[Math.min(n - 1, i + 2)]!;
    const cp1x = curr[0] + (next[0] - prev[0]) * t;
    const cp1y = curr[1] + (next[1] - prev[1]) * t;
    const cp2x = next[0] - (after[0] - curr[0]) * t;
    const cp2y = next[1] - (after[1] - curr[1]) * t;
    edges.push(`C ${xy(cp1x, cp1y)} ${xy(cp2x, cp2y)} ${xy(next[0], next[1])}`);
  }
  return edges;
}

/** Builds an SVG path string from points using the resolved composition `Curve` (Amendment A8). */
export function buildCurvePath(points: readonly AnyPoint[], curve: Curve): string {
  if (points.length === 0) return '';
  const p0 = points[0]!;
  const head = `M ${xy(p0[0], p0[1])}`;
  if (points.length === 1) return head;
  return `${head} ${curveEdgeCommands(points, curve).join(' ')}`;
}

/** Close a band along its lower edge in the opposite direction. */
export function areaPath(top: string, lower: AnyPoint[], curve: Curve) {
  const reverse =
    curve === 'stepBefore' ? 'stepAfter' : curve === 'stepAfter' ? 'stepBefore' : curve;
  return `${top} ${buildCurvePath(lower.reverse(), reverse).replace(/^M/, 'L')} Z`;
}

/** Finalize point columns after path construction so rounding cannot affect sampling. */
export function finishPath(
  ctx: SeriesCompilerContext,
  nodes: SceneNode[],
  segments: readonly [number, number][],
  columns: { xs: Float64Array; ys: Float64Array; values: Float64Array; dataIndices: Int32Array },
  ptBaseStyle: SceneStyle,
  areaOpacity: number,
  basePx: number,
  suppressMarkers: boolean,
  ordered = false,
  pointColors?: readonly string[],
): SeriesCompilerResult {
  const { table, series: s, nodeRef, states, theme } = ctx;
  const { xs, ys, values, dataIndices } = columns;
  const totalPoints = segments.at(-1)?.[1] ?? 0;
  const len = table.rawData.length;
  const strokeColor = ptBaseStyle.fill!;
  const range = s.type === 'rangeArea';
  const keyOffset = table.keyOffset;
  const keys = table.keyed && keyOffset === undefined ? new Array<Key>(totalPoints) : undefined;
  // Gaps and isolated points need a reverse index. Continuous lines use the
  // data index directly, sharing the rounded anchor coordinates.
  const lookupOffset = totalPoints > 0 ? dataIndices[0]! : 0;
  const lookup =
    suppressMarkers && segments.length > 1 && totalPoints > 0
      ? new Int32Array(dataIndices[totalPoints - 1]! - lookupOffset + 1).fill(-1)
      : undefined;
  let size = 0;
  let overflows: boolean | undefined;
  if (suppressMarkers && !keys && segments.length === 1 && totalPoints > 1) {
    size = totalPoints;
    overflows = false;
    for (let i = 0; i < totalPoints; i++) {
      xs[i] = round(xs[i]!);
      ys[i] = round(ys[i]!);
      if (!containsPoint(ctx.plot, xs[i]!, ys[i]!)) overflows = true;
    }
  } else {
    for (const [start, end] of segments) {
      const single = end - start === 1;
      for (let i = start; i < end; i++) {
        const di = dataIndices[i]!;
        const cx = (xs[i] = round(xs[i]!));
        const cy = (ys[i] = round(ys[i]!));
        if (keys) keys[i] = table.keys[di]!;
        if (!suppressMarkers || single) {
          nodes.push({
            kind: 'circle',
            cx,
            cy,
            r: single ? 4 : 3.5,
            style: pointColors ? { ...ptBaseStyle, fill: pointColors[i]! } : ptBaseStyle,
            ref: nodeRef(di),
          });
        } else {
          if (lookup) lookup[di - lookupOffset] = i;
          size++;
        }
      }
    }
  }
  const position = (k: number) => (lookup ? (lookup[k - lookupOffset] ?? -1) : k - lookupOffset);
  const has = (k: number) => Number.isInteger(k) && position(k) >= 0 && position(k) < totalPoints;
  const markerlessAnchors =
    suppressMarkers && (!range || size > 0)
      ? {
          size,
          has,
          get(k: number) {
            const i = position(k);
            if (!has(k)) return undefined;
            const c = pointColors?.[i];
            return c !== undefined ? { x: xs[i]!, y: ys[i]!, color: c } : { x: xs[i]!, y: ys[i]! };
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
      ...(overflows !== undefined && { overflows }),
      identity: totalPoints === len,
      ordered,
      xs: xs.subarray(0, totalPoints),
      ys: ys.subarray(0, totalPoints),
      values: values.subarray(0, totalPoints),
      dataIndices: dataIndices.subarray(0, totalPoints),
      ...(keys && { keys }),
      ...(keyOffset !== undefined && { keyOffset }),
      ...(pointColors && { colors: pointColors.slice(0, totalPoints) }),
    },
    origin: { horiz: false, basePx: round(basePx) },
    meta: {
      seriesId: s.id,
      type: s.type,
      states,
      baseAreaOpacity: areaOpacity,
      ...(markerlessAnchors && { markerlessAnchors }),
      ...((range || markerlessAnchors) && {
        baseLineStroke: strokeColor,
        backgroundColor: theme.background,
      }),
    },
  };
}
