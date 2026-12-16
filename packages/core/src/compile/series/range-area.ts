import type { Key } from '../../api/ordinate-api.js';
import { invalidOption, OrdinateError } from '../../diagnostics/errors.js';
import type { Curve } from '../../model/composition.js';
import { resolveCurve } from '../../model/curve.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { checkEnum, defined, fail, joinPath, words } from '../../normalize/validate.js';
import type { SceneNode, SceneStyle } from '../../scene/types.js';
import {
  mapCoord,
  resolveStyleColors,
  round,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { cartesianCompose } from './helpers.js';
import { buildCurvePath } from './line.js';
import {
  formatRangeCell,
  parseRangeSource,
  rangeMidpoint,
  readRangeValue,
} from './range-helpers.js';

type AnyPoint = readonly [number, number];

/** Registered Scene IR compiler for cartesian `rangeArea` series (low/high band with null gaps). */
export const rangeAreaSeriesCompiler: SeriesCompiler = {
  type: 'rangeArea',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis smooth step'),
    traits: {
      clipBounded: true,
      valueHeader: 'Range',
      readValue: readRangeValue,
      formatCell: formatRangeCell,
    },
    cartesian: true,
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'rangeArea' ? [spec.encode.y2] : [],
    parseSeries({ raw, path }) {
      const step =
        raw['step'] === undefined
          ? undefined
          : checkEnum(raw['step'], ['before', 'middle', 'after'], 'step', joinPath(path, 'step'));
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
      return { specFields: defined({ smooth, step }) };
    },
    parseSource(ctx) {
      return parseRangeSource(ctx, { allowColor: false, horizontal: false });
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'rangeArea' }>;
      const curve = resolveCurve({ smooth: spec.smooth, step: spec.step });
      return cartesianCompose([{ type: 'area', encode: { ...spec.encode }, curve }]);
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex: idx,
      table,
      baseColor,
      states,
      theme,
      plot,
      scales,
      hidden,
      nodeRef,
    } = ctx;
    if (hidden?.has(s.id) || s.spec.type !== 'rangeArea' || !s.axis) {
      return { nodes: [], anchors: [] };
    }

    const raSpec = s.spec;
    const xBuilt = scales.get(s.axis.x);
    const yBuilt = scales.get(s.axis.y);
    if (!xBuilt || !yBuilt) return { nodes: [], anchors: [] };

    const areaMark = s.composition.marks.find((m) => m.type === 'area');
    const curve: Curve =
      areaMark && 'curve' in areaMark && areaMark.curve ? areaMark.curve : 'linear';
    const explicitStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);
    const fillColor = explicitStyle.fill ?? baseColor;
    const baseAreaStyle: SceneStyle = { fill: fillColor, opacity: 0.25, ...explicitStyle };
    const ptBaseStyle: SceneStyle = {
      fill: fillColor,
      stroke: theme.background,
      strokeWidth: 1.5,
    };
    const origin = { horiz: false, basePx: round(plot.y + plot.height) };

    const len = table.rawData.length;
    const xs = new Float64Array(len);
    const loYs = new Float64Array(len);
    const hiYs = new Float64Array(len);
    const midYs = new Float64Array(len);
    const values = new Float64Array(len);
    const dataIndices = new Int32Array(len);
    const segments: [number, number][] = [];
    let start = 0;
    let totalPoints = 0;

    const getX = table.col(raSpec.encode.x);
    const getLo = table.col(raSpec.encode.y);
    const getHi = table.col(raSpec.encode.y2);
    const keyAt = table.keyed ? (i: number) => table.keys[i]! : (i: number) => i;
    const flush = () => {
      if (totalPoints > start) segments.push([start, totalPoints]);
      start = totalPoints;
    };

    for (let i = 0; i < len; i++) {
      const rawLo = getLo(i);
      const rawHi = getHi(i);
      const px = mapCoord(xBuilt, getX(i));
      const pyLo = mapCoord(yBuilt, rawLo);
      const pyHi = mapCoord(yBuilt, rawHi);
      const mid = rangeMidpoint(rawLo, rawHi);
      if (px === undefined || pyLo === undefined || pyHi === undefined || mid === null) {
        flush();
        continue;
      }
      xs[totalPoints] = px;
      loYs[totalPoints] = pyLo;
      hiYs[totalPoints] = pyHi;
      midYs[totalPoints] = (pyLo + pyHi) / 2;
      values[totalPoints] = mid;
      dataIndices[totalPoints] = i;
      totalPoints++;
    }
    flush();

    const nodes: SceneNode[] = [];
    const revCurve: Curve =
      curve === 'stepBefore' ? 'stepAfter' : curve === 'stepAfter' ? 'stepBefore' : curve;

    segments.forEach(([segStart, segEnd], segIdx) => {
      if (segEnd - segStart <= 1) return;
      const topPts: AnyPoint[] = [];
      const bottomPts: AnyPoint[] = [];
      for (let i = segStart; i < segEnd; i++) {
        topPts.push([xs[i]!, hiYs[i]!]);
        bottomPts.push([xs[i]!, loYs[i]!]);
      }
      bottomPts.reverse();
      const topD = buildCurvePath(topPts, curve);
      const bottomD = buildCurvePath(bottomPts, revCurve).replace(/^M/, 'L');
      nodes.push({
        kind: 'path',
        id: `area-${segIdx}`,
        d: `${topD} ${bottomD} Z`,
        style: baseAreaStyle,
      });
    });

    const keys = table.keyed ? new Array<Key>(totalPoints) : undefined;
    const lookup = totalPoints > 0 ? new Int32Array(len).fill(-1) : undefined;
    let markerlessCount = 0;

    for (const [segStart, segEnd] of segments) {
      const single = segEnd - segStart === 1;
      for (let i = segStart; i < segEnd; i++) {
        const di = dataIndices[i]!;
        const cx = (xs[i] = round(xs[i]!));
        const cy = (midYs[i] = round(midYs[i]!));
        if (keys) keys[i] = keyAt(di);
        if (single) {
          nodes.push({
            kind: 'circle',
            cx,
            cy,
            r: 4,
            style: ptBaseStyle,
            ref: nodeRef(di),
          });
        } else {
          lookup![di] = i;
          markerlessCount++;
        }
      }
    }

    const markerlessAnchors =
      markerlessCount > 0
        ? {
            size: markerlessCount,
            has: (k: number) => Number.isInteger(k) && (lookup![k] ?? -1) >= 0,
            get(k: number) {
              const i = Number.isInteger(k) ? (lookup![k] ?? -1) : -1;
              return i >= 0 ? { x: xs[i]!, y: midYs[i]! } : undefined;
            },
          }
        : undefined;

    return {
      nodes,
      anchors: {
        seriesId: s.id,
        color: fillColor,
        kindCode: 1,
        count: totalPoints,
        xs: xs.subarray(0, totalPoints),
        ys: midYs.subarray(0, totalPoints),
        values: values.subarray(0, totalPoints),
        dataIndices: dataIndices.subarray(0, totalPoints),
        ...(keys && { keys }),
      },
      origin,
      meta: {
        seriesId: s.id,
        type: 'rangeArea',
        states,
        baseAreaOpacity: baseAreaStyle.opacity ?? 0.25,
        baseLineStroke: fillColor,
        backgroundColor: theme.background,
        ...(markerlessAnchors !== undefined && { markerlessAnchors }),
      },
    };
  },
};
