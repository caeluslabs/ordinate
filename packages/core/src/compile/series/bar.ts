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
import { cartesianCompose, CART_ENCODE_KEYS, checkBarPieStyle } from './helpers.js';

const ORIENTATIONS = ['vertical', 'horizontal'] as const;

/** Registered Scene IR compiler for cartesian `bar` series (vertical, horizontal, dodged, stacked). */
export const barSeriesCompiler: SeriesCompiler = {
  type: 'bar',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis orientation stack stackMode'),
    cartesian: true,
    stackable: true,
    encodeKeys: CART_ENCODE_KEYS,
    allowPoints: true,
    checkStyle: checkBarPieStyle,
    initChart: () => new Map<string, number>(),
    parseSeries({ raw, path, axes, axis, stack, chartState }) {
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
        fail('unsupported', "Log scale is not supported for 'bar' series", joinPath(path, 'axis'));
      }
      if (stack === undefined) {
        const groups = chartState as Map<string, number>;
        const key = `${orientation}:${axis!.x}:${axis!.y}`;
        groups.set(key, (groups.get(key) ?? 0) + 1);
      }
      return {
        specFields: { orientation },
        ...(orientation === 'horizontal' && {
          numericEncode: { x: '__value', y: '__category' },
        }),
      };
    },
    finalizeSeries(pending, chartState) {
      const spec = pending.spec as Extract<SeriesSpec, { type: 'bar' }>;
      if (
        spec.stack === undefined &&
        ((chartState as Map<string, number>).get(
          `${spec.orientation}:${pending.base.axis!.x}:${pending.base.axis!.y}`,
        ) ?? 0) > 1
      ) {
        return { spec: { ...spec, grouped: true } as SeriesSpec };
      }
    },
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
    if (hidden?.has(s.id) || s.spec.type !== 'bar' || !s.axis) return { nodes: [], anchors: [] };

    const barSpec = s.spec;
    const xBuilt = scales.get(s.axis.x);
    const yBuilt = scales.get(s.axis.y);
    if (!xBuilt || !yBuilt) return { nodes: [], anchors: [] };

    const horiz =
      s.composition.coordinate.type === 'cartesian' && s.composition.coordinate.transpose === true;
    const catBuilt = horiz ? yBuilt : xBuilt;
    const valBuilt = horiz ? xBuilt : yBuilt;
    if (valBuilt.kind !== 'linear') return { nodes: [], anchors: [] };

    const catField = horiz ? barSpec.encode.y : barSpec.encode.x;
    const valField = horiz ? barSpec.encode.x : barSpec.encode.y;
    const dodge = !barSpec.stack
      ? (adjustments.dodgeBySeries.get(s.id) ?? { peers: [s.id], index: 0, count: 1 })
      : { peers: [s.id], index: 0, count: 1 };
    const dodgeIdx = dodge.index;
    const dodgeCount = dodge.count;

    const len = table.rawData.length;
    const getCat = table.col ? table.col(catField) : (i: number) => table.rows[i]?.[catField];
    const getVal = table.col ? table.col(valField) : (i: number) => table.rows[i]?.[valField];
    const keyAt = table.keyed ? (i: number) => table.keys[i]! : (i: number) => i;
    const rawBand =
      catBuilt.kind === 'band'
        ? catBuilt.scale.bandwidth
        : Math.max(4, ((horiz ? plot.height : plot.width) / Math.max(1, len)) * 0.65);
    const slotGap = dodgeCount > 1 ? 2 : 0;
    const barThickness = Math.max(1, (rawBand - slotGap * (dodgeCount - 1)) / dodgeCount);
    const explicitStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);
    const borderRadius = s.style && 'borderRadius' in s.style ? s.style.borderRadius : undefined;
    const baseVal = Math.min(Math.max(0, valBuilt.scale.domain[0]), valBuilt.scale.domain[1]);
    const origin = { horiz, basePx: round(valBuilt.scale(baseVal)) };

    const outerBarMasks = new Map<number, BarCornerMask>();
    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    const colorField = barSpec.encode.color;
    const seriesRanges = barSpec.stack ? adjustments.stackRanges.get(s.id) : undefined;
    const outerPos = barSpec.stack ? adjustments.stackOuterPos.get(barSpec.stack) : undefined;
    const outerNeg = barSpec.stack ? adjustments.stackOuterNeg.get(barSpec.stack) : undefined;

    for (let i = 0; i < len; i++) {
      const v = getVal(i);
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      const rawCat = getCat(i);
      const g = categoryKey(rawCat);
      let startV = baseVal;
      let endV = v;
      if (barSpec.stack) {
        const rStart = seriesRanges?.[i * 2];
        if (rStart === undefined || Number.isNaN(rStart)) continue;
        startV = rStart;
        endV = seriesRanges![i * 2 + 1]!;
      }
      const cStart =
        catBuilt.kind === 'band'
          ? catBuilt.scale(g)
          : (() => {
              const center = mapCoord(catBuilt, rawCat);
              return center === undefined ? undefined : center - rawBand / 2;
            })();
      if (cStart === undefined) continue;
      const pos = cStart + dodgeIdx * (barThickness + slotGap);
      const p0 = valBuilt.scale(startV);
      const p1 = valBuilt.scale(endV);
      const fill =
        colorField !== undefined ? encodeColor(table.rows[i]!, colorField, baseColor) : baseColor;
      const rx = round(horiz ? Math.min(p0, p1) : pos);
      const ry = round(horiz ? pos : Math.min(p0, p1));
      const rw = round(horiz ? Math.abs(p1 - p0) : barThickness);
      const rh = round(horiz ? barThickness : Math.abs(p1 - p0));
      const isOuter =
        !barSpec.stack ||
        (v > 0
          ? outerPos?.get(g) === `${s.id}:${i}`
          : v < 0
            ? outerNeg?.get(g) === `${s.id}:${i}`
            : false);
      let mask: BarCornerMask | undefined;
      if (isOuter && p0 !== p1) {
        mask = horiz
          ? p1 > p0
            ? [0, 1, 1, 0]
            : [1, 0, 0, 1]
          : p1 < p0
            ? [1, 1, 0, 0]
            : [0, 0, 1, 1];
        outerBarMasks.set(i, mask);
      }
      const radius = barRadii(mask, borderRadius);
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
        value: v,
      });
    }

    return {
      nodes,
      anchors,
      origin,
      meta: {
        seriesId: s.id,
        type: 'bar',
        states,
        ...(borderRadius !== undefined && { borderRadius }),
        ...(outerBarMasks.size > 0 && { outerBarMasks }),
      },
    };
  },
};
