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
import { mapCoord, type SeriesCompiler } from '../series-compiler.js';

import { buildCurvePath, areaPath, curveOptions, finishPath, type AnyPoint } from './paths.js';

export { buildCurvePath };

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

    const baseYPx = yBuilt.kind === 'linear' ? linearBaseline(yBuilt.scale) : plot.y + plot.height;
    const len = table.rawData.length;
    // Store projected coordinates once. Keep full precision through sampling,
    // then round in place for the interaction columns.
    const xs = new Float64Array(len);
    const ys = new Float64Array(len);
    const bottoms = areaMark && lineSpec.stack ? new Float64Array(len) : undefined;
    // Complete numeric records and tuples already have a validated value column. If projection
    // drops a point, compact only the remaining values into a private buffer.
    const sourceValues = table.numericColumn?.(lineSpec.encode.y);
    const sourceX = table.numericColumn?.(lineSpec.encode.x);
    let values = sourceValues ?? new Float64Array(len);
    const dataIndices = new Int32Array(len);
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
    // Numeric columns are validated by prepareData. No gaps, getters or row objects here.
    if (
      sourceX &&
      sourceValues &&
      !lineSpec.stack &&
      xBuilt.kind === 'linear' &&
      yBuilt.kind === 'linear'
    ) {
      const x = xBuilt.scale,
        y = yBuilt.scale;
      for (let i = 0; i < len; i++) {
        xs[i] = x(sourceX[i]!);
        ys[i] = y(sourceValues[i]!);
        dataIndices[i] = i;
      }
      totalPoints = len;
    } else {
      for (let i = 0; i < len; i++) {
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
        if (values === sourceValues && totalPoints !== i) values = values.slice();
        if (values !== sourceValues) values[totalPoints] = rawY;
        totalPoints++;
      }
    }
    flush();

    const nodes: SceneNode[] = [];
    const allowDecimate = !ctx.fullResolution && s.decimation !== 'off';
    const sample =
      allowDecimate && lineSpec.stack
        ? stackSample(ctx, lineSpec.stack, xs.subarray(0, segments[0]?.[1] ?? 0))
        : undefined;
    let anyDecimated = false;
    let ordered = false;
    segments.forEach(([start, end], segIdx) => {
      const span = Math.max(1, Math.min(plot.width, Math.abs(xs[end - 1]! - xs[start]!)));
      const indices =
        allowDecimate && !lineSpec.stack ? decimateIndices(xs, ys, start, end, span) : undefined;
      // Decimation proved monotonicity. Keep the spatial grid for vertical lines.
      if (indices && segments.length === 1 && xs[start] !== xs[end - 1]) ordered = true;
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
        nodes.push({
          kind: 'path',
          id: `area-${segIdx}`,
          d: areaPath(topD, bottomPts, curve),
          style: baseAreaStyle,
        });
      }
      if (topPts.length > 1) {
        nodes.push({ kind: 'path', id: `line-${segIdx}`, d: topD, style: baseLineStyle });
      }
    });

    const suppressMarkers =
      allowDecimate && (anyDecimated || (totalPoints > 1 && plot.width / (totalPoints - 1) < 6));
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
    );
  }),
};
