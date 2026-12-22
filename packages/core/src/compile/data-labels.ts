import { labelGrid } from './label-grid.js';
import type { CanonicalOptions, NormalizedDataLabels } from '../normalize/types.js';
import type { Rect } from '../layout/types.js';
import { createValueFormatter } from '../layout/format.js';
import { containsPoint } from '../scene/bounds.js';
import type { ArcNode, GroupNode, RectNode, SceneNode } from '../scene/types.js';
import type { TextFont, TextMeasurer } from '../text/measurer.js';
import { resolveColor } from '../theme/theme.js';
import type { AnchorColumns } from './series-compiler.js';

const PCT: Intl.NumberFormatOptions = { style: 'percent', maximumFractionDigits: 1 };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

interface LabelCfg {
  readonly pie: boolean;
  readonly horiz: boolean;
  readonly dl: NormalizedDataLabels;
  readonly font: TextFont;
  readonly fill: string;
  readonly bg: string;
  readonly pill: boolean;
  readonly h: number;
  readonly half: number;
}

function collectMarks(
  nodes: readonly SceneNode[],
  wanted: ReadonlySet<string>,
  out: Map<string, RectNode | ArcNode>,
): void {
  for (const n of nodes) {
    if (n.kind === 'group') collectMarks(n.children, wanted, out);
    else if ((n.kind === 'rect' || n.kind === 'arc') && n.ref && wanted.has(n.ref.seriesId))
      out.set(n.ref.seriesId + '\0' + n.ref.dataIndex, n);
  }
}

// Labels belong to a separate group so the mark reconciler and hit tester ignore them.
export function dataLabels(
  options: CanonicalOptions,
  cols: AnchorColumns,
  plot: Rect,
  measurer: TextMeasurer,
  fill: string,
  background: string,
  tokens?: Readonly<Record<string, string>>,
  sceneNodes?: readonly SceneNode[],
): GroupNode {
  const cfgs = new Map<string, LabelCfg>();
  const stacks = new Map<string, string>();
  const needMarks = new Set<string>();
  let needTotals = false;
  const resolve = (c: string | undefined, fb: string, p: string) =>
    c ? (tokens ? resolveColor(c, tokens, p) : c) : fb;

  options.series.forEach((s, idx) => {
    if ('stack' in s.spec && s.spec.stack !== undefined) stacks.set(s.id, s.spec.stack);
    const dl = s.dataLabels;
    if (!dl) return;
    if (dl.position !== 'auto') needMarks.add(s.id);
    if (dl.show !== 'value') needTotals = true;
    const st = dl.style;
    const size = st?.fontSize ?? 11;
    const bg = resolve(st?.background, background, `series[${idx}].dataLabels.style.background`);
    const h = Math.ceil(size * 1.45);
    cfgs.set(s.id, {
      pie: s.type === 'pie',
      horiz: s.spec.type === 'bar' && s.spec.orientation === 'horizontal',
      dl,
      font: {
        family: st?.fontFamily ?? 'Inter, system-ui, sans-serif',
        size,
        ...(st?.fontWeight !== undefined && { weight: st.fontWeight }),
      },
      fill: resolve(st?.color, fill, `series[${idx}].dataLabels.style.color`),
      bg,
      pill: bg !== 'transparent' && bg !== 'none',
      h,
      half: h / 2,
    });
  });

  const marks = needMarks.size && sceneNodes ? new Map<string, RectNode | ArcNode>() : undefined;
  if (marks) collectMarks(sceneNodes!, needMarks, marks);

  const totals = needTotals ? new Map<string, number>() : undefined;
  if (totals) {
    for (let i = 0; i < cols.count; i++) {
      const v = cols.values[i]!;
      if (!Number.isFinite(v)) continue;
      const sid = cols.seriesIds[cols.seriesIndices?.[i] ?? 0]!;
      const mag = Math.abs(v);
      totals.set(sid, (totals.get(sid) ?? 0) + mag);
      const stack = stacks.get(sid);
      if (stack !== undefined) {
        const k = '\0' + stack + '\0' + cols.dataIndices[i]!;
        totals.set(k, (totals.get(k) ?? 0) + mag);
      }
    }
  }

  const format = createValueFormatter(options.locale);
  const labels: SceneNode[] = [];
  const occupied = labelGrid(plot);

  for (let i = 0; i < cols.count; i++) {
    const id = cols.seriesIds[cols.seriesIndices?.[i] ?? 0]!;
    const cfg = cfgs.get(id);
    if (!cfg || plot.height < cfg.h) continue;
    const value = cols.values[i]!;
    if (!Number.isFinite(value)) continue;
    let x = cols.xs[i]!,
      y = cols.ys[i]!;
    if (!containsPoint(plot, x, y)) continue;

    const { dl, font, h, half, horiz } = cfg;
    const pos = dl.position;
    const di = cols.dataIndices[i]!;
    const mark = marks?.get(id + '\0' + di);
    const rect = mark?.kind === 'rect' ? mark : undefined;
    const horizOut = pos === 'outside' && !!rect && horiz;

    if (pos === 'auto') {
      if (cols.allCircle || (cols.kinds?.[i] ?? cols.kindCode) === 1)
        y += y - plot.y >= 22 ? -14 : 14;
    } else if (rect) {
      x = rect.x + rect.width / 2;
      y =
        pos === 'inside' || horizOut
          ? rect.y + rect.height / 2
          : pos === 'top' || value >= 0
            ? rect.y - half - 4
            : rect.y + rect.height + half + 4;
    } else if (pos === 'outside' && mark?.kind === 'arc') {
      const mid = (mark.startAngle + mark.endAngle) / 2,
        r = mark.outerRadius + half + 4;
      x = mark.cx + r * Math.sin(mid);
      y = mark.cy - r * Math.cos(mid);
    } else if (pos === 'top') {
      y -= half + 6;
    } else if (pos === 'outside') {
      y += y - plot.y >= h + 6 ? -(half + 6) : half + 6;
    }

    y = clamp(y, plot.y + half, plot.y + plot.height - half);
    if (!horizOut && occupied.has(x, y)) continue;

    let text: string;
    if (dl.show === 'value') {
      text = format(value, dl.format);
    } else {
      const stack = stacks.get(id);
      const denom = cfg.pie
        ? (cols.pieTotals?.[i] ?? 0)
        : (totals?.get(stack !== undefined ? '\0' + stack + '\0' + di : id) ?? 0);
      const share = denom > 0 ? value / denom : 0;
      text =
        dl.show === 'percent'
          ? format(share, dl.format ?? PCT)
          : `${format(value, dl.format)} (${format(share, PCT)})`;
    }

    const w = measurer.measure(text, font).width + 6;
    if (w > plot.width) continue;
    if (horizOut && rect) x = value >= 0 ? rect.x + rect.width + w / 2 + 4 : rect.x - w / 2 - 4;
    x = clamp(x, plot.x + w / 2, plot.x + plot.width - w / 2);
    if (!occupied.reserve(x, y, w, h)) continue;

    if (cfg.pill) {
      labels.push({
        kind: 'rect',
        x: x - w / 2,
        y: y - half,
        width: w,
        height: h,
        radius: 3,
        style: { fill: cfg.bg, opacity: 0.9 },
      });
    }
    labels.push({
      kind: 'text',
      text,
      x,
      y,
      anchor: 'middle',
      baseline: 'middle',
      fontFamily: font.family,
      fontSize: font.size,
      ...(font.weight !== undefined && { fontWeight: font.weight }),
      style: { fill: cfg.fill },
    });
  }
  return { kind: 'group', id: 'data-labels', children: labels };
}
