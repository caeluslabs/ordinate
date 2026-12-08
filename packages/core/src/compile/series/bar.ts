import type { CornerRadii, SceneNode } from '../../scene/types.js';
import {
  categoryKey,
  mapCoord,
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';

function barCornerRadii(
  r: number | undefined,
  horiz: boolean,
  p0: number,
  p1: number,
): CornerRadii | undefined {
  if (r === undefined || r <= 0 || p0 === p1) return undefined;
  if (horiz) return p1 > p0 ? [0, r, r, 0] : [r, 0, 0, r];
  return p1 < p0 ? [r, r, 0, 0] : [0, 0, r, r];
}

/** Registered Scene IR compiler for cartesian `bar` series (vertical, horizontal, dodged, stacked). */
export const barSeriesCompiler: SeriesCompiler = {
  type: 'bar',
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

    const rawBand =
      catBuilt.kind === 'band'
        ? catBuilt.scale.bandwidth
        : Math.max(4, ((horiz ? plot.height : plot.width) / Math.max(1, table.rows.length)) * 0.65);
    const slotGap = dodgeCount > 1 ? 2 : 0;
    const barThickness = Math.max(1, (rawBand - slotGap * (dodgeCount - 1)) / dodgeCount);
    const explicitStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);
    const borderRadius = s.style && 'borderRadius' in s.style ? s.style.borderRadius : undefined;
    const baseVal = Math.min(Math.max(0, valBuilt.scale.domain[0]), valBuilt.scale.domain[1]);
    const origin = { horiz, basePx: round(valBuilt.scale(baseVal)) };

    const outerBarMasks = new Map<number, readonly [0 | 1, 0 | 1, 0 | 1, 0 | 1]>();
    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];

    table.rows.forEach((row, i) => {
      const v = row[valField];
      if (typeof v !== 'number' || !Number.isFinite(v)) return;
      const g = categoryKey(row[catField]);
      let startV = baseVal;
      let endV = v;
      if (barSpec.stack) {
        const range = adjustments.stackRanges.get(`${s.id}:${i}`);
        if (!range) return;
        startV = range.start;
        endV = range.end;
      }
      const cStart =
        catBuilt.kind === 'band'
          ? catBuilt.scale(g)
          : (() => {
              const center = mapCoord(catBuilt, row[catField]);
              return center === undefined ? undefined : center - rawBand / 2;
            })();
      if (cStart === undefined) return;
      const pos = cStart + dodgeIdx * (barThickness + slotGap);
      const p0 = valBuilt.scale(startV);
      const p1 = valBuilt.scale(endV);
      const fill = encodeColor(row, barSpec.encode.color, baseColor);
      const rx = round(horiz ? Math.min(p0, p1) : pos);
      const ry = round(horiz ? pos : Math.min(p0, p1));
      const rw = round(horiz ? Math.abs(p1 - p0) : barThickness);
      const rh = round(horiz ? barThickness : Math.abs(p1 - p0));
      const isOuter =
        !barSpec.stack ||
        (v > 0
          ? adjustments.stackOuterPos.get(barSpec.stack)?.get(g) === `${s.id}:${i}`
          : v < 0
            ? adjustments.stackOuterNeg.get(barSpec.stack)?.get(g) === `${s.id}:${i}`
            : false);
      if (isOuter && p0 !== p1) {
        outerBarMasks.set(
          i,
          horiz ? (p1 > p0 ? [0, 1, 1, 0] : [1, 0, 0, 1]) : p1 < p0 ? [1, 1, 0, 0] : [0, 0, 1, 1],
        );
      }
      const radius = isOuter ? barCornerRadii(borderRadius, horiz, p0, p1) : undefined;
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
        key: table.keys[i]!,
        x: rx + rw / 2,
        y: ry + rh / 2,
        color: style.fill ?? fill,
        kind: 'rect',
        value: v,
      });
    });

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
