import type { SeriesTable } from '../../data/types.js';
import type { Curve, Mark } from '../../model/composition.js';
import { resolveCurve } from '../../model/curve.js';
import type { SeriesSpec } from '../../model/from-series.js';
import {
  isFiniteNum,
  checkEnum,
  defined,
  fail,
  joinPath,
  words,
} from '../../normalize/validate.js';
import {
  linearBaseline,
  cartesianCompiler,
  cartesianCompose,
  CART_ENCODE_KEYS,
  checkLineStyle,
  normalizeArea,
  profileStyles,
} from './helpers.js';
import type { SceneNode, SceneStyle } from '../../scene/types.js';
import { decimateIndices } from '../decimate.js';
import { stackSample } from '../stack-sample.js';
import { mapCoord, round, type SeriesCompiler } from '../series-compiler.js';

import {
  buildCurvePath,
  curveEdgeCommands,
  areaPath,
  curveOptions,
  finishPath,
  type AnyPoint,
} from './paths.js';

export { buildCurvePath };

const monoDirCache = new WeakMap<Float64Array, -1 | 0 | 1>();
const timeColCache = new WeakMap<SeriesTable, Float64Array | null>();

function monotonicDir(arr: Float64Array): -1 | 0 | 1 {
  let dir = monoDirCache.get(arr);
  if (dir !== undefined) return dir;
  dir = 0;
  const n = arr.length;
  if (n > 1 && Number.isFinite(arr[0]!)) {
    let asc = true;
    let desc = true;
    for (let i = 1; i < n && (asc || desc); i++) {
      const v = arr[i]!;
      const p = arr[i - 1]!;
      if (!Number.isFinite(v)) {
        asc = desc = false;
        break;
      }
      if (v < p) asc = false;
      if (v > p) desc = false;
    }
    dir = asc ? 1 : desc ? -1 : 0;
  }
  monoDirCache.set(arr, dir);
  return dir;
}

function getTimeColumn(table: SeriesTable, field: string, len: number): Float64Array | null {
  let cached = timeColCache.get(table);
  if (cached !== undefined) return cached;
  const xs = new Float64Array(len);
  const getX = table.col(field);
  cached = xs;
  for (let i = 0; i < len; i++) {
    const raw = getX(i);
    const ms = raw instanceof Date ? +raw : typeof raw === 'number' ? raw : Date.parse(String(raw));
    if (!Number.isFinite(ms)) {
      cached = null;
      break;
    }
    xs[i] = ms;
  }
  timeColCache.set(table, cached);
  return cached;
}

const bsearch = (arr: Float64Array, lo: number, hi: number, keep: (v: number) => boolean) => {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (keep(arr[mid]!)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

function findVisibleRange(
  arr: Float64Array,
  dir: -1 | 1,
  domMin: number,
  domMax: number,
  pad: number,
): [number, number, number] {
  const n = arr.length;
  const asc = dir === 1;
  const lo = bsearch(arr, 0, n, (v) => (asc ? v < domMin : v > domMax));
  const hi = bsearch(arr, lo, n, (v) => (asc ? v <= domMax : v >= domMin));
  return [Math.max(0, lo - pad), Math.min(n, hi + pad), hi - lo];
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
    parseSeries({ raw, path, axes, axis, stack }) {
      if (stack !== undefined && axes[axis!.y]?.type === 'log') {
        fail(
          'unsupported',
          "Log scale is not supported for stacked 'line' series",
          joinPath(path, 'stack'),
        );
      }
      const decimation =
        raw['decimation'] === undefined
          ? undefined
          : checkEnum(
              raw['decimation'],
              ['auto', 'off'],
              'decimation',
              joinPath(path, 'decimation'),
            );
      const curve = curveOptions(raw, path);
      const area = normalizeArea(raw, path);
      return {
        area,
        decimation,
        specFields: defined({ ...curve, area: area?.enabled ? true : undefined }),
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
  compile: /* @__PURE__ */ cartesianCompiler('line', (ctx, lineSpec, xBuilt, yBuilt) => {
    const { series: s, table, states, theme, plot, adjustments } = ctx;

    const { strokeColor, baseLineStyle, baseAreaStyle } = profileStyles(ctx);
    const colorField = lineSpec.encode.color;
    const explicitAreaFill =
      s.area?.style && 'fill' in s.area.style && s.area.style.fill !== undefined;
    const ptBaseStyle: SceneStyle = {
      fill: strokeColor,
      stroke: theme.background,
      strokeWidth: 1.5,
    };
    const prior = ctx.previous;
    if (prior?.meta && 'count' in prior.anchors && colorField === undefined) {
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

    const baseYPx = yBuilt.kind === 'linear' ? linearBaseline(yBuilt.scale) : plot.y + plot.height;
    const len = table.rawData.length;
    const sourceValues = table.numericColumn?.(lineSpec.encode.y);
    const sourceX = table.numericColumn?.(lineSpec.encode.x);
    const sourceTimeX =
      !sourceX && xBuilt.kind === 'time' ? table.timeColumn?.(lineSpec.encode.x) : undefined;
    let winStart = 0;
    let winEnd = len;
    let visCount = -1;
    let xDir: -1 | 0 | 1 = 0;
    let culled = false;
    if (ctx.cullToPlot && !lineSpec.stack && xBuilt.kind !== 'band' && len > 256) {
      const xCol =
        sourceX ??
        sourceTimeX ??
        (xBuilt.kind === 'time' && len > 256
          ? (getTimeColumn(table, lineSpec.encode.x, len) ?? undefined)
          : undefined);
      if (xCol) {
        xDir = monotonicDir(xCol);
        if (xDir) {
          const [d0, d1] = xBuilt.scale.domain.map(Number) as [number, number];
          const pad = curve === 'linear' || curve.toString().startsWith('step') ? 1 : 2;
          [winStart, winEnd, visCount] = findVisibleRange(
            xCol,
            xDir,
            Math.min(d0, d1),
            Math.max(d0, d1),
            pad,
          );
          culled = winStart > 0 || winEnd < len;
        }
      }
    }
    const winLen = Math.max(0, winEnd - winStart);
    // Store projected coordinates once. Keep full precision through sampling,
    // then round in place for the interaction columns.
    const xs = new Float64Array(winLen);
    const ys = new Float64Array(winLen);
    const bottoms = areaMark && lineSpec.stack ? new Float64Array(winLen) : undefined;
    // Complete numeric records and tuples already have a validated value column. If projection
    // drops a point, compact only the remaining values into a private buffer.
    let values = sourceValues
      ? culled
        ? sourceValues.subarray(winStart, winEnd)
        : sourceValues
      : new Float64Array(winLen);
    const dataIndices = new Int32Array(winLen);
    const pointColors = colorField !== undefined ? new Array<string>(winLen) : undefined;
    const segments: [number, number][] = [];
    let start = 0;
    let totalPoints = 0;
    const getX = table.col(lineSpec.encode.x);
    const getY = table.col(lineSpec.encode.y);
    const flush = () => {
      if (totalPoints > start) segments.push([start, totalPoints]);
      start = totalPoints;
    };
    const seriesRanges =
      lineSpec.stack && yBuilt.kind === 'linear' ? adjustments.stackRanges.get(s.id) : undefined;
    const activeValues = values;
    const fastX =
      sourceValues && !lineSpec.stack && yBuilt.kind === 'linear'
        ? xBuilt.kind === 'linear'
          ? sourceX
          : xBuilt.kind === 'time'
            ? sourceTimeX
            : undefined
        : undefined;
    // Numeric and time columns are validated ahead of compilation. No gaps or row objects here.
    if (fastX && sourceValues && yBuilt.kind === 'linear') {
      const x = xBuilt.scale as (v: number) => number,
        y = yBuilt.scale;
      for (let i = winStart, k = 0; i < winEnd; i++, k++) {
        xs[k] = x(fastX[i]!);
        ys[k] = y(sourceValues[i]!);
        dataIndices[k] = i;
      }
      totalPoints = winLen;
    } else {
      for (let i = winStart; i < winEnd; i++) {
        const rawX = getX(i);
        const rawY = getY(i);
        const px = mapCoord(xBuilt, rawX);
        if (px === undefined || !isFiniteNum(rawY)) {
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
        if (values === activeValues && sourceValues && totalPoints !== i - winStart) {
          values = activeValues.slice();
        }
        if (values !== activeValues || !sourceValues) values[totalPoints] = rawY;
        totalPoints++;
      }
    }
    flush();

    // Both projection paths map visible points back to rows after zoom and gap removal.
    if (pointColors) {
      const rows = table.rows;
      for (let k = 0; k < totalPoints; k++) {
        pointColors[k] = ctx.encodeColor(rows[dataIndices[k]!]!, colorField, strokeColor);
      }
    }

    const nodes: SceneNode[] = [];
    const allowDecimate =
      !ctx.fullResolution && s.decimation !== 'off' && pointColors === undefined;
    const sample =
      allowDecimate && lineSpec.stack
        ? stackSample(ctx, lineSpec.stack, xs.subarray(0, segments[0]?.[1] ?? 0))
        : undefined;
    const plotRight = plot.x + plot.width;
    let anyDecimated = false;
    let ordered = false;
    const visiblePoints = culled && visCount >= 0 ? visCount : totalPoints;
    const isLinear = curve === 'linear';
    const makeLinearStroke = (
      id: string,
      pts: AnyPoint[],
      style: SceneStyle,
      knownD?: string,
    ): SceneNode => {
      const flat = new Float64Array(pts.length * 2);
      for (let j = 0; j < pts.length; j++) {
        flat[j * 2] = round(pts[j]![0]);
        flat[j * 2 + 1] = round(pts[j]![1]);
      }
      let lazyD = knownD;
      return {
        kind: 'path',
        id,
        points: flat,
        get d() {
          return (lazyD ??= buildCurvePath(pts, curve));
        },
        style,
      };
    };
    segments.forEach(([start, end], segIdx) => {
      const span = Math.max(1, Math.min(plot.width, Math.abs(xs[end - 1]! - xs[start]!)));
      const indices =
        allowDecimate && !lineSpec.stack
          ? decimateIndices(xs, ys, start, end, span, plot.x, plotRight)
          : undefined;
      // Decimation or monotonic X culling proved monotonicity. Keep the spatial grid for vertical lines.
      if ((indices || xDir !== 0) && segments.length === 1 && xs[start] !== xs[end - 1]) {
        ordered = true;
      }
      if (sample || indices) anyDecimated = true;
      const topPts: AnyPoint[] = [];
      const bottomPts: AnyPoint[] = [];
      const append = (i: number) => {
        topPts.push([xs[i]!, ys[i]!]);
        if (areaMark) bottomPts.push([xs[i]!, bottoms?.[i] ?? baseYPx]);
      };
      if (indices) indices.forEach(append);
      else for (let i = start; i < end; i++) if (!sample || sample.has(dataIndices[i]!)) append(i);
      if (pointColors && topPts.length > 1) {
        const edges = curveEdgeCommands(topPts, curve);
        let runIdx = 0;
        let edgeStart = 0;
        while (edgeStart < edges.length) {
          const runColor = pointColors[start + edgeStart + 1]!;
          let edgeEnd = edgeStart + 1;
          while (edgeEnd < edges.length && pointColors[start + edgeEnd + 1] === runColor) {
            edgeEnd++;
          }
          const runPts = topPts.slice(edgeStart, edgeEnd + 1);
          const p0 = runPts[0]!;
          const runD = `M ${round(p0[0])} ${round(p0[1])} ${edges.slice(edgeStart, edgeEnd).join(' ')}`;
          if (areaMark) {
            nodes.push({
              kind: 'path',
              id: `area-${segIdx}-${runIdx}`,
              d: areaPath(runD, bottomPts.slice(edgeStart, edgeEnd + 1), curve),
              style: explicitAreaFill ? baseAreaStyle : { ...baseAreaStyle, fill: runColor },
            });
          }
          const strokeStyle = { ...baseLineStyle, stroke: runColor };
          nodes.push(
            isLinear
              ? makeLinearStroke(`line-${segIdx}-${runIdx}`, runPts, strokeStyle, runD)
              : { kind: 'path', id: `line-${segIdx}-${runIdx}`, d: runD, style: strokeStyle },
          );
          runIdx++;
          edgeStart = edgeEnd;
        }
        return;
      }
      const topD = areaMark || !isLinear ? buildCurvePath(topPts, curve) : '';
      if (areaMark && topPts.length > 1) {
        nodes.push({
          kind: 'path',
          id: `area-${segIdx}`,
          d: areaPath(topD, bottomPts, curve),
          style: baseAreaStyle,
        });
      }
      if (topPts.length > 1) {
        nodes.push(
          isLinear
            ? makeLinearStroke(`line-${segIdx}`, topPts, baseLineStyle, areaMark ? topD : undefined)
            : { kind: 'path', id: `line-${segIdx}`, d: topD, style: baseLineStyle },
        );
      }
    });

    const suppressMarkers =
      allowDecimate &&
      (anyDecimated || (visiblePoints > 1 && plot.width / (visiblePoints - 1) < 6));
    return finishPath(
      ctx,
      nodes,
      segments,
      { xs, ys, values, dataIndices },
      ptBaseStyle,
      baseAreaStyle.opacity ?? 0.15,
      baseYPx,
      suppressMarkers,
      ordered,
      pointColors,
    );
  }),
};
