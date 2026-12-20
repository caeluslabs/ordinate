import { rectMarks } from './rect-marks.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { mapCoord, type SeriesCompiler } from '../series-compiler.js';
import { cartesianCompiler, cartesianCompose, checkBarPieStyle } from './helpers.js';
import {
  formatRangeCell,
  parseRangeSource,
  rangeMidpoint,
  readRangeValue,
} from './range-helpers.js';
import { bandNormalizer, bandSlot } from './bands.js';

/** Registered Scene IR compiler for cartesian `rangeBar` series (vertical, horizontal, dodged). */
export const rangeBarSeriesCompiler: SeriesCompiler = {
  type: 'rangeBar',
  normalizer: /* @__PURE__ */ bandNormalizer('rangeBar', {
    traits: {
      dodge: true,
      valueHeader: 'Range',
      readValue: readRangeValue,
      formatCell: formatRangeCell,
    },
    checkStyle: checkBarPieStyle,
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'rangeBar'
        ? [(spec.orientation === 'horizontal' ? spec.encode.x2 : spec.encode.y2)!]
        : [],
    parseSource(ctx) {
      return parseRangeSource(ctx, {
        allowColor: true,
        horizontal: ctx.parsed.specFields?.['orientation'] === 'horizontal',
      });
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'rangeBar' }>;
      const horiz = spec.orientation === 'horizontal';
      return cartesianCompose(
        [{ type: 'rect', encode: { ...spec.encode } }],
        spec.grouped ? [{ type: 'dodge' }] : [],
        horiz,
      );
    },
  }),
  compile: /* @__PURE__ */ cartesianCompiler(
    'rangeBar',
    (ctx, rbSpec, catBuilt, valBuilt, horiz) => {
      const { table, plot } = ctx;
      if (valBuilt.kind !== 'linear' && valBuilt.kind !== 'time') return;
      const catField = horiz ? rbSpec.encode.y : rbSpec.encode.x;
      const loField = horiz ? rbSpec.encode.x : rbSpec.encode.y;
      const hiField = (horiz ? rbSpec.encode.x2 : rbSpec.encode.y2)!;
      const getLo = table.col(loField);
      const getHi = table.col(hiField);
      const { len, thickness: barThickness, position } = bandSlot(ctx, catBuilt, horiz, catField);
      const marks = rectMarks(ctx, horiz, horiz ? plot.x : plot.y + plot.height, {
        corners: 'both',
      });
      for (let i = 0; i < len; i++) {
        const rawLo = getLo(i);
        const rawHi = getHi(i);
        const p0 = mapCoord(valBuilt, rawLo);
        const p1 = mapCoord(valBuilt, rawHi);
        if (p0 === undefined || p1 === undefined) continue;
        const pos = position(i);
        if (pos === undefined) continue;

        marks.add(i, pos, barThickness, p0, p1, rangeMidpoint(rawLo, rawHi));
      }
      return marks.finish();
    },
  ),
};
