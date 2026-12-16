import { categoryKey } from '../../data/category.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { checkEnum, fail, joinPath, words } from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  barRadii,
  mapCoord,
  resolveStyleColors,
  round,
  type BarCornerMask,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { cartesianCompose, checkBarPieStyle } from './helpers.js';
import {
  formatRangeCell,
  parseRangeSource,
  rangeMidpoint,
  readRangeValue,
} from './range-helpers.js';

const ORIENTATIONS = ['vertical', 'horizontal'] as const;
const ALL_CORNERS: BarCornerMask = [1, 1, 1, 1];

/** Registered Scene IR compiler for cartesian `rangeBar` series (vertical, horizontal, dodged). */
export const rangeBarSeriesCompiler: SeriesCompiler = {
  type: 'rangeBar',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis orientation'),
    traits: {
      dodge: true,
      valueHeader: 'Range',
      readValue: readRangeValue,
      formatCell: formatRangeCell,
    },
    cartesian: true,
    checkStyle: checkBarPieStyle,
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'rangeBar'
        ? [(spec.orientation === 'horizontal' ? spec.encode.x2 : spec.encode.y2)!]
        : [],
    initChart: () => new Map<string, number>(),
    parseSeries({ raw, path, axes, axis, chartState }) {
      const orientation =
        raw['orientation'] === undefined
          ? 'vertical'
          : checkEnum(
              raw['orientation'],
              ORIENTATIONS,
              'orientation',
              joinPath(path, 'orientation'),
            );
      if (axes[orientation === 'horizontal' ? axis!.x : axis!.y]?.type === 'log') {
        fail(
          'unsupported',
          "Log scale is not supported for 'rangeBar' series",
          joinPath(path, 'axis'),
        );
      }
      const groups = chartState as Map<string, number>;
      const key = `${orientation}:${axis!.x}:${axis!.y}`;
      groups.set(key, (groups.get(key) ?? 0) + 1);
      return { specFields: { orientation } };
    },
    parseSource(ctx) {
      return parseRangeSource(ctx, {
        allowColor: true,
        horizontal: ctx.parsed.specFields?.['orientation'] === 'horizontal',
      });
    },
    finalizeSeries(pending, chartState) {
      const spec = pending.spec as Extract<SeriesSpec, { type: 'rangeBar' }>;
      if (
        ((chartState as Map<string, number>).get(
          `${spec.orientation}:${pending.base.axis!.x}:${pending.base.axis!.y}`,
        ) ?? 0) > 1
      ) {
        return { spec: { ...spec, grouped: true } as SeriesSpec };
      }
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
      encodeColor,
      adjustments,
    } = ctx;
    if (hidden?.has(s.id) || s.spec.type !== 'rangeBar' || !s.axis) {
      return { nodes: [], anchors: [] };
    }

    const rbSpec = s.spec;
    const xBuilt = scales.get(s.axis.x);
    const yBuilt = scales.get(s.axis.y);
    if (!xBuilt || !yBuilt) return { nodes: [], anchors: [] };

    const horiz =
      s.composition.coordinate.type === 'cartesian' && s.composition.coordinate.transpose === true;
    const catBuilt = horiz ? yBuilt : xBuilt;
    const valBuilt = horiz ? xBuilt : yBuilt;
    if (valBuilt.kind !== 'linear' && valBuilt.kind !== 'time') return { nodes: [], anchors: [] };

    const catField = horiz ? rbSpec.encode.y : rbSpec.encode.x;
    const loField = horiz ? rbSpec.encode.x : rbSpec.encode.y;
    const hiField = (horiz ? rbSpec.encode.x2 : rbSpec.encode.y2)!;
    const dodge = adjustments.dodgeBySeries.get(s.id) ?? { peers: [s.id], index: 0, count: 1 };
    const dodgeIdx = dodge.index;
    const dodgeCount = dodge.count;

    const len = table.rawData.length;
    const getCat = table.col(catField);
    const getLo = table.col(loField);
    const getHi = table.col(hiField);
    const keyAt = table.keyed ? (i: number) => table.keys[i]! : (i: number) => i;
    const rawBand =
      catBuilt.kind === 'band'
        ? catBuilt.scale.bandwidth
        : Math.max(4, ((horiz ? plot.height : plot.width) / Math.max(1, len)) * 0.65);
    const slotGap = dodgeCount > 1 ? 2 : 0;
    const barThickness = Math.max(1, (rawBand - slotGap * (dodgeCount - 1)) / dodgeCount);
    const explicitStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);
    const borderRadius = s.style && 'borderRadius' in s.style ? s.style.borderRadius : undefined;
    const origin = { horiz, basePx: round(horiz ? plot.x : plot.y + plot.height) };

    const outerBarMasks = new Map<number, BarCornerMask>();
    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    const colorField = rbSpec.encode.color;

    for (let i = 0; i < len; i++) {
      const rawLo = getLo(i);
      const rawHi = getHi(i);
      const p0 = mapCoord(valBuilt, rawLo);
      const p1 = mapCoord(valBuilt, rawHi);
      if (p0 === undefined || p1 === undefined) continue;
      const rawCat = getCat(i);
      const cStart =
        catBuilt.kind === 'band'
          ? catBuilt.scale(categoryKey(rawCat))
          : (() => {
              const center = mapCoord(catBuilt, rawCat);
              return center === undefined ? undefined : center - rawBand / 2;
            })();
      if (cStart === undefined) continue;

      const pos = cStart + dodgeIdx * (barThickness + slotGap);
      const fill =
        colorField !== undefined ? encodeColor(table.rows[i]!, colorField, baseColor) : baseColor;
      const rx = round(horiz ? Math.min(p0, p1) : pos);
      const ry = round(horiz ? pos : Math.min(p0, p1));
      const rw = round(horiz ? Math.abs(p1 - p0) : barThickness);
      const rh = round(horiz ? barThickness : Math.abs(p1 - p0));
      let radius: ReturnType<typeof barRadii>;
      if (p0 !== p1) {
        outerBarMasks.set(i, ALL_CORNERS);
        radius = barRadii(ALL_CORNERS, borderRadius);
      }
      const style = { fill, ...explicitStyle };

      nodes.push({
        kind: 'rect',
        x: rx,
        y: ry,
        width: rw,
        height: rh,
        ...(radius !== undefined && { radius }),
        style,
        ref: nodeRef(i),
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: keyAt(i),
        x: rx + rw / 2,
        y: ry + rh / 2,
        color: style.fill ?? fill,
        kind: 'rect',
        value: rangeMidpoint(rawLo, rawHi),
      });
    }

    return {
      nodes,
      anchors,
      origin,
      meta: {
        seriesId: s.id,
        type: 'rangeBar',
        states,
        ...(borderRadius !== undefined && { borderRadius }),
        ...(outerBarMasks.size > 0 && { outerBarMasks }),
      },
    };
  },
};
