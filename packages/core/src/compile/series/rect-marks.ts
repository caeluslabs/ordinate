import type { SceneNode } from '../../scene/types.js';
import {
  barRadii,
  resolveStyleColors,
  round,
  type BarCornerMask,
  type DatumAnchor,
  type SeriesCompilerContext,
  type SeriesCompilerResult,
} from '../series-compiler.js';

const ALL: BarCornerMask = [1, 1, 1, 1];
const TOP: BarCornerMask = [1, 1, 0, 0],
  BOTTOM: BarCornerMask = [0, 0, 1, 1],
  LEFT: BarCornerMask = [1, 0, 0, 1],
  RIGHT: BarCornerMask = [0, 1, 1, 0];

/** Accumulate rect marks, keeping interaction masks and datum anchors in sync. */
export function rectMarks(
  {
    series: s,
    table,
    states,
    nodeRef,
    theme,
    seriesIndex,
    baseColor,
    encodeColor,
  }: SeriesCompilerContext,
  horiz: boolean,
  basePx: number,
  {
    corners = 'end',
    minSpan = 0,
    roundCenter = false,
  }: {
    corners?: 'both' | 'end' | 'none';
    minSpan?: number;
    roundCenter?: boolean;
  } = {},
) {
  const nodes: SceneNode[] = [];
  const anchors: DatumAnchor[] = [];
  const outerBarMasks = new Map<number, BarCornerMask>();
  const borderRadius = s.style && 'borderRadius' in s.style ? s.style.borderRadius : undefined;
  const explicitStyle = resolveStyleColors(s.style, theme, `series[${seriesIndex}].style`);
  const colorField = 'color' in s.spec.encode ? s.spec.encode.color : undefined;
  const defaultStyle = { fill: baseColor, ...explicitStyle };
  // The returned anchor is still under construction. A median or wick may
  // supply a more precise interaction target than the rounded body center.
  function add(
    i: number,
    pos: number,
    thickness: number,
    p0: number,
    p1: number,
    value: number | null,
    fill?: string,
    outer = true,
  ) {
    const extent = Math.abs(p1 - p0);
    const size = Math.max(minSpan, extent);
    const start = Math.min(p0, p1) - (extent < size ? (size - extent) / 2 : 0);
    const x = round(horiz ? start : pos);
    const y = round(horiz ? pos : start);
    const width = round(horiz ? size : thickness);
    const height = round(horiz ? thickness : size);
    // Retain masks even without an explicit radius, for hover/selection overrides.
    let mask: BarCornerMask | undefined;
    if (outer && corners !== 'none' && size > 0) {
      mask = corners === 'both' ? ALL : horiz ? (p1 > p0 ? RIGHT : LEFT) : p1 < p0 ? TOP : BOTTOM;
      outerBarMasks.set(i, mask);
    }
    const radius = barRadii(mask, borderRadius);
    if (colorField !== undefined) fill = encodeColor(table.rows[i]!, colorField, baseColor);
    const style =
      fill === undefined
        ? defaultStyle
        : colorField !== undefined
          ? { ...explicitStyle, fill }
          : { fill, ...explicitStyle };
    const ref = nodeRef(i);
    nodes.push({
      kind: 'rect',
      x,
      y,
      width,
      height,
      ...(radius !== undefined && { radius }),
      style,
      ref,
    });
    const cx = x + width / 2,
      cy = y + height / 2;
    const anchor = {
      seriesId: s.id,
      dataIndex: i,
      key: table.keyed ? table.keys[i]! : i,
      x: roundCenter ? round(cx) : cx,
      y: roundCenter ? round(cy) : cy,
      color: style.fill,
      kind: 'rect',
      value,
    } satisfies DatumAnchor;
    anchors.push(anchor);
    return anchor;
  }
  function finish(underlay?: SceneNode[]): SeriesCompilerResult {
    return {
      nodes: underlay ? underlay.concat(nodes) : nodes,
      anchors,
      origin: { horiz, basePx: round(basePx) },
      meta: {
        seriesId: s.id,
        type: s.type,
        states,
        ...(borderRadius !== undefined && { borderRadius }),
        ...(outerBarMasks.size && { outerBarMasks }),
      },
    };
  }
  return { nodes, explicitStyle, add, finish };
}
