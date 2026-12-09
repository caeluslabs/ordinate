import type { Curve } from '../../model/composition.js';
import type { SceneNode, SceneStyle } from '../../scene/types.js';
import { decimatePoints } from '../decimate.js';
import { stackSample } from '../stack-sample.js';
import {
  mapCoord,
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';

type AnyPoint = readonly [number, number];

/** Builds an SVG path string from points using the resolved composition `Curve` (Amendment A8). */
export function buildCurvePath(points: readonly AnyPoint[], curve: Curve): string {
  const n = points.length;
  if (n === 0) return '';
  const p0 = points[0]!;
  if (n === 1) return `M ${round(p0[0])} ${round(p0[1])}`;

  const parts = [`M ${round(p0[0])} ${round(p0[1])}`];

  if (curve === 'linear') {
    for (let i = 1; i < n; i++) parts.push(`L ${round(points[i]![0])} ${round(points[i]![1])}`);
    return parts.join(' ');
  }

  if (curve === 'step' || curve === 'stepBefore' || curve === 'stepAfter') {
    for (let i = 1; i < n; i++) {
      const [x0, y0] = points[i - 1]!;
      const [x1, y1] = points[i]!;
      if (curve === 'stepBefore') {
        parts.push(`L ${round(x0)} ${round(y1)} L ${round(x1)} ${round(y1)}`);
      } else if (curve === 'stepAfter') {
        parts.push(`L ${round(x1)} ${round(y0)} L ${round(x1)} ${round(y1)}`);
      } else {
        const xm = (x0 + x1) / 2;
        parts.push(
          `L ${round(xm)} ${round(y0)} L ${round(xm)} ${round(y1)} L ${round(x1)} ${round(y1)}`,
        );
      }
    }
    return parts.join(' ');
  }

  if (curve === 'monotone') {
    // Fritsch-Carlson monotone cubic Hermite interpolation (never overshoots data).
    const dx: number[] = [];
    const slope: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const h = points[i + 1]![0] - points[i]![0];
      dx.push(h);
      slope.push(h === 0 ? 0 : (points[i + 1]![1] - points[i]![1]) / h);
    }
    const tangents: number[] = new Array<number>(n).fill(0);
    tangents[0] = slope[0]!;
    tangents[n - 1] = slope[n - 2]!;
    for (let i = 1; i < n - 1; i++) {
      const s0 = slope[i - 1]!;
      const s1 = slope[i]!;
      if (s0 * s1 <= 0) {
        tangents[i] = 0;
      } else {
        const w1 = 2 * dx[i]! + dx[i - 1]!;
        const w2 = dx[i]! + 2 * dx[i - 1]!;
        tangents[i] = (w1 + w2) / (w1 / s0 + w2 / s1);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const [x0, y0] = points[i]!;
      const [x1, y1] = points[i + 1]!;
      const h = (x1 - x0) / 3;
      parts.push(
        `C ${round(x0 + h)} ${round(y0 + tangents[i]! * h)} ${round(x1 - h)} ${round(y1 - tangents[i + 1]! * h)} ${round(x1)} ${round(y1)}`,
      );
    }
    return parts.join(' ');
  }

  const t = curve.smoothing * 0.5;
  for (let i = 0; i < n - 1; i++) {
    const prev = points[Math.max(0, i - 1)]!;
    const curr = points[i]!;
    const next = points[i + 1]!;
    const after = points[Math.min(n - 1, i + 2)]!;
    const cp1x = curr[0] + (next[0] - prev[0]) * (t / 3);
    const cp1y = curr[1] + (next[1] - prev[1]) * (t / 3);
    const cp2x = next[0] - (after[0] - curr[0]) * (t / 3);
    const cp2y = next[1] - (after[1] - curr[1]) * (t / 3);
    parts.push(
      `C ${round(cp1x)} ${round(cp1y)} ${round(cp2x)} ${round(cp2y)} ${round(next[0])} ${round(next[1])}`,
    );
  }
  return parts.join(' ');
}

/** Registered Scene IR compiler for cartesian `line` & `area` series. */
export const lineSeriesCompiler: SeriesCompiler = {
  type: 'line',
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
      adjustments,
    } = ctx;
    if (hidden?.has(s.id) || s.spec.type !== 'line' || !s.axis) return { nodes: [], anchors: [] };

    const lineSpec = s.spec;
    const xBuilt = scales.get(s.axis.x);
    const yBuilt = scales.get(s.axis.y);
    if (!xBuilt || !yBuilt) return { nodes: [], anchors: [] };

    const lineMark = s.composition.marks.find((m) => m.type === 'line');
    const curve: Curve =
      lineMark && 'curve' in lineMark && lineMark.curve ? lineMark.curve : 'linear';
    const areaMark = s.composition.marks.find((m) => m.type === 'area');

    const baseYVal =
      yBuilt.kind === 'linear'
        ? Math.min(Math.max(0, yBuilt.scale.domain[0]), yBuilt.scale.domain[1])
        : 0;
    const baseYPx = yBuilt.kind === 'linear' ? yBuilt.scale(baseYVal) : plot.y + plot.height;
    const origin = { horiz: false, basePx: round(baseYPx) };

    type SegPoint = { x: number; y: number; y0: number; dataIndex: number; value: number };
    const segments: SegPoint[][] = [];
    let current: SegPoint[] = [];

    table.rows.forEach((row, i) => {
      const rawX = row[lineSpec.encode.x];
      const rawY = row[lineSpec.encode.y];
      const px = mapCoord(xBuilt, rawX);
      if (px === undefined || typeof rawY !== 'number' || !Number.isFinite(rawY)) {
        if (current.length > 0) {
          segments.push(current);
          current = [];
        }
        return;
      }
      let y0Px = baseYPx;
      let y1Val = rawY;
      if (lineSpec.stack && yBuilt.kind === 'linear') {
        const range = adjustments.stackRanges.get(`${s.id}:${i}`);
        if (!range) {
          if (current.length > 0) {
            segments.push(current);
            current = [];
          }
          return;
        }
        y0Px = yBuilt.scale(range.start);
        y1Val = range.end;
      }
      const py = mapCoord(yBuilt, y1Val);
      if (py === undefined) return;
      current.push({ x: px, y: py, y0: y0Px, dataIndex: i, value: rawY });
    });
    if (current.length > 0) segments.push(current);

    const explicitLineStyle = resolveStyleColors(s.style, theme, `series[${idx}].style`);
    const strokeColor = explicitLineStyle.stroke ?? baseColor;
    const explicitAreaStyle = s.area?.style
      ? resolveStyleColors(s.area.style, theme, `series[${idx}].area.style`)
      : {};
    const baseLineStyle: SceneStyle = {
      stroke: strokeColor,
      strokeWidth: 2,
      ...explicitLineStyle,
    };
    const baseAreaStyle: SceneStyle = {
      fill: strokeColor,
      opacity: 0.15,
      ...explicitAreaStyle,
    };

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    let totalPoints = 0;
    for (const seg of segments) totalPoints += seg.length;

    const allowDecimate = !ctx.fullResolution && s.decimation !== 'off';
    const sample = allowDecimate && lineSpec.stack ? stackSample(ctx, lineSpec.stack) : undefined;
    let anyDecimated = false;
    const drawSegments = segments.map((seg) => {
      if (!allowDecimate || seg.length <= 2) return seg;
      if (lineSpec.stack) {
        if (!sample) return seg;
        const points = seg.filter((pt) => sample.has(pt.dataIndex));
        anyDecimated ||= points.length < seg.length;
        return points;
      }
      const segSpan = Math.max(
        1,
        Math.min(plot.width, Math.abs(seg[seg.length - 1]!.x - seg[0]!.x)),
      );
      const res = decimatePoints(seg, segSpan);
      if (res.decimated) anyDecimated = true;
      return res.points;
    });

    const avgSpacing = totalPoints > 1 ? plot.width / (totalPoints - 1) : plot.width;
    const suppressMarkers = allowDecimate && (anyDecimated || avgSpacing < 6);
    const markerlessAnchors = suppressMarkers
      ? new Map<number, { readonly x: number; readonly y: number }>()
      : undefined;

    drawSegments.forEach((drawSeg, segIdx) => {
      const topPts: AnyPoint[] = drawSeg.map((pt) => [pt.x, pt.y]);
      const topD = buildCurvePath(topPts, curve);
      if (areaMark && drawSeg.length > 1) {
        const bottomPts: AnyPoint[] = [...drawSeg].reverse().map((pt) => [pt.x, pt.y0]);
        const revCurve: Curve =
          curve === 'stepBefore' ? 'stepAfter' : curve === 'stepAfter' ? 'stepBefore' : curve;
        const bottomD = buildCurvePath(bottomPts, revCurve).replace(/^M/, 'L');
        nodes.push({
          kind: 'path',
          id: `area-${segIdx}`,
          d: `${topD} ${bottomD} Z`,
          style: baseAreaStyle,
        });
      }
      if (drawSeg.length > 1) {
        nodes.push({ kind: 'path', id: `line-${segIdx}`, d: topD, style: baseLineStyle });
      }
    });

    const ptBaseStyle: SceneStyle = {
      fill: strokeColor,
      stroke: theme.background,
      strokeWidth: 1.5,
    };
    for (const seg of segments) {
      const ptBaseR = seg.length === 1 ? 4 : 3.5;
      for (const pt of seg) {
        const rx = round(pt.x);
        const ry = round(pt.y);
        // A singleton has no stroke or area path, so its marker is its only geometry.
        if (!suppressMarkers || seg.length === 1) {
          nodes.push({
            kind: 'circle',
            cx: rx,
            cy: ry,
            r: ptBaseR,
            style: ptBaseStyle,
            ref: nodeRef(pt.dataIndex),
          });
        } else {
          markerlessAnchors!.set(pt.dataIndex, { x: rx, y: ry });
        }
        anchors.push({
          seriesId: s.id,
          dataIndex: pt.dataIndex,
          key: table.keys[pt.dataIndex]!,
          x: rx,
          y: ry,
          color: strokeColor,
          kind: 'circle',
          value: pt.value,
        });
      }
    }

    return {
      nodes,
      anchors,
      origin,
      meta: {
        seriesId: s.id,
        type: 'line',
        states,
        baseAreaOpacity: baseAreaStyle.opacity ?? 0.15,
        ...(markerlessAnchors !== undefined && {
          markerlessAnchors,
          baseLineStroke: strokeColor,
          backgroundColor: theme.background,
        }),
      },
    };
  },
};
