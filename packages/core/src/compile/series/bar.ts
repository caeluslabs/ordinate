import { rectMarks } from './rect-marks.js';
import { categoryKey } from '../../data/category.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isFiniteNum, words } from '../../normalize/validate.js';
import type { SeriesCompiler } from '../series-compiler.js';
import {
  linearBaseline,
  cartesianCompiler,
  cartesianCompose,
  CART_ENCODE_KEYS,
  checkBarPieStyle,
} from './helpers.js';
import { initGroups, parseBand, finalizeGroup, bandSlot } from './bands.js';

/** Registered Scene IR compiler for cartesian `bar` series (vertical, horizontal, dodged, stacked). */
export const barSeriesCompiler: SeriesCompiler = {
  type: 'bar',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis orientation stack stackMode'),
    traits: { dodge: true, includeZero: true, linearValue: true },
    cartesian: true,
    stackable: true,
    encodeKeys: CART_ENCODE_KEYS,
    allowPoints: true,
    checkStyle: checkBarPieStyle,
    initChart: initGroups,
    parseSeries: (ctx) => parseBand(ctx, 'bar'),
    finalizeSeries: finalizeGroup,
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'bar' }>;
      const horiz = spec.orientation === 'horizontal';
      return cartesianCompose(
        [{ type: 'rect', encode: { ...spec.encode } }],
        spec.stack
          ? [
              {
                type: 'stack',
                groupBy: horiz ? spec.encode.y : spec.encode.x,
                mode: spec.stackMode ?? 'normal',
              },
            ]
          : spec.grouped
            ? [{ type: 'dodge' }]
            : [],
        horiz,
      );
    },
  },
  compile: /* @__PURE__ */ cartesianCompiler('bar', (ctx, barSpec, catBuilt, valBuilt, horiz) => {
    const { table, series: s, adjustments } = ctx;
    if (valBuilt.kind !== 'linear') return;
    const catField = horiz ? barSpec.encode.y : barSpec.encode.x;
    const valField = horiz ? barSpec.encode.x : barSpec.encode.y;
    const len = table.rawData.length;
    const getCat = table.col(catField);
    const getVal = table.col(valField);
    const { thickness: barThickness, position } = bandSlot(ctx, catBuilt, horiz);
    const basePx = linearBaseline(valBuilt.scale);
    const marks = rectMarks(ctx, horiz, basePx);
    const seriesRanges = barSpec.stack ? adjustments.stackRanges.get(s.id) : undefined;
    const outerPos = barSpec.stack ? adjustments.stackOuterPos.get(barSpec.stack) : undefined;
    const outerNeg = barSpec.stack ? adjustments.stackOuterNeg.get(barSpec.stack) : undefined;

    for (let i = 0; i < len; i++) {
      const v = getVal(i);
      if (!isFiniteNum(v)) continue;
      const rawCat = getCat(i);
      const g = categoryKey(rawCat);
      let p0 = basePx;
      let endV = v;
      if (barSpec.stack) {
        const rStart = seriesRanges?.[i * 2];
        if (rStart === undefined || Number.isNaN(rStart)) continue;
        p0 = valBuilt.scale(rStart);
        endV = seriesRanges![i * 2 + 1]!;
      }
      const pos = position(rawCat, g);
      if (pos === undefined) continue;

      const p1 = valBuilt.scale(endV);
      const isOuter =
        !barSpec.stack || (v !== 0 && (v > 0 ? outerPos : outerNeg)?.get(g) === `${s.id}:${i}`);
      marks.add(i, pos, barThickness, p0, p1, v, undefined, isOuter);
    }
    return marks.finish();
  }),
};
