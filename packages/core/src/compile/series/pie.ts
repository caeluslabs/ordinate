import { OrdinateError } from '../../diagnostics/errors.js';
import { pieLegendId } from '../../layout/layout.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  TAU,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';

function resolveRadiusPx(
  spec: number | `${number}%` | undefined,
  maxR: number,
  fallback: number,
): number {
  if (spec === undefined) return fallback;
  if (typeof spec === 'number') return Math.min(maxR, Math.max(0, spec));
  return (parseFloat(spec) / 100) * maxR;
}

/** Registered Scene IR compiler for `pie` / donut series. */
export const pieSeriesCompiler: SeriesCompiler = {
  type: 'pie',
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex: idx,
      table,
      baseColor,
      states,
      theme,
      plot,
      hidden,
      nodeRef,
      encodeColor,
      paletteColor,
    } = ctx;
    if (s.composition.coordinate.type !== 'polar' || s.spec.type !== 'pie') {
      return { nodes: [], anchors: [] };
    }

    const valField = s.spec.encode.value;
    const colorField = s.spec.encode.color;
    let total = 0;
    let visibleSlices = 0;
    const legendColors: Array<readonly [string, string]> = [];

    table.rows.forEach((r, i) => {
      const sliceId = pieLegendId(s.id, table.keys[i] ?? i);
      const sc = colorField
        ? encodeColor(r, colorField, paletteColor(i))
        : s.color
          ? baseColor
          : paletteColor(i);
      legendColors.push([sliceId, sc]);
      if (hidden?.has(sliceId)) return;
      const v = r[valField];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        total += v;
        visibleSlices++;
      }
    });
    if (total <= 0) return { nodes: [], anchors: [], legendColors };

    const cx = plot.x + plot.width / 2;
    const cy = plot.y + plot.height / 2;
    const maxR = Math.max(0, Math.min(plot.width, plot.height) / 2 - 4);
    const outerR = resolveRadiusPx(s.composition.coordinate.outerRadius, maxR, maxR);
    const innerR = resolveRadiusPx(s.composition.coordinate.innerRadius, maxR, 0);
    if (maxR > 0 && innerR >= outerR) {
      throw new OrdinateError(
        'invalid-option',
        'Resolved pie innerRadius must be less than outerRadius',
        { path: `series[${idx}].innerRadius` },
      );
    }
    const cornerRadius = s.style && 'borderRadius' in s.style ? s.style.borderRadius : undefined;
    const explicitStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    const rCx = round(cx);
    const rCy = round(cy);
    const rInner = round(innerR);
    const rOuter = round(outerR);
    const midR = (rInner + rOuter) / 2;
    let angle = 0;
    table.rows.forEach((row, i) => {
      const [sliceId, color] = legendColors[i]!;
      if (hidden?.has(sliceId)) return;
      const v = row[valField];
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return;
      const sweep = (v / total) * TAU;
      const mid = angle + sweep / 2;
      const fill = explicitStyle.fill ?? color;
      nodes.push({
        kind: 'arc',
        cx: rCx,
        cy: rCy,
        innerRadius: rInner,
        outerRadius: rOuter,
        ...(cornerRadius && { cornerRadius }),
        startAngle: angle,
        endAngle: angle + sweep,
        style: {
          fill: color,
          stroke: theme.background,
          strokeWidth: visibleSlices > 1 ? 2 : 0,
          ...explicitStyle,
        },
        ref: nodeRef(i),
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keys[i]!,
        x: rCx + midR * Math.sin(mid),
        y: rCy - midR * Math.cos(mid),
        color: fill,
        kind: 'arc',
        value: v,
        pieTotal: total,
      });
      angle += sweep;
    });

    return {
      nodes,
      anchors,
      meta: { seriesId: s.id, type: 'pie', states },
      legendColors,
    };
  },
};
