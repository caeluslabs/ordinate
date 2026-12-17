import type { Curve } from '../../model/composition.js';
import { resolveCurve } from '../../model/curve.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { words } from '../../normalize/validate.js';
import type { SceneNode, SceneStyle } from '../../scene/types.js';
import { mapCoord, resolveStyleColors, type SeriesCompiler } from '../series-compiler.js';
import { cartesianCompiler, cartesianCompose } from './helpers.js';
import {
  formatRangeCell,
  parseRangeSource,
  rangeMidpoint,
  readRangeValue,
} from './range-helpers.js';

import { buildCurvePath, areaPath, curveOptions, finishPath, type AnyPoint } from './paths.js';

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
      return { specFields: curveOptions(raw, path) };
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
  compile: /* @__PURE__ */ cartesianCompiler('rangeArea', (ctx, raSpec, xBuilt, yBuilt) => {
    const { table, series: s, seriesIndex: idx, baseColor, theme, plot } = ctx;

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
    segments.forEach(([segStart, segEnd], segIdx) => {
      if (segEnd - segStart <= 1) return;
      const topPts: AnyPoint[] = [];
      const bottomPts: AnyPoint[] = [];
      for (let i = segStart; i < segEnd; i++) {
        topPts.push([xs[i]!, hiYs[i]!]);
        bottomPts.push([xs[i]!, loYs[i]!]);
      }
      nodes.push({
        kind: 'path',
        id: `area-${segIdx}`,
        d: areaPath(buildCurvePath(topPts, curve), bottomPts, curve),
        style: baseAreaStyle,
      });
    });

    return finishPath(
      ctx,
      nodes,
      segments,
      { xs, ys: midYs, values, dataIndices },
      ptBaseStyle,
      baseAreaStyle.opacity ?? 0.25,
      plot.y + plot.height,
      true,
    );
  }),
};
