import { labelGrid } from './label-grid.js';
import type { CanonicalOptions } from '../normalize/types.js';
import type { Rect } from '../layout/types.js';
import { createValueFormatter } from '../layout/format.js';
import { containsPoint } from '../scene/bounds.js';
import type { GroupNode, SceneNode } from '../scene/types.js';
import type { TextMeasurer } from '../text/measurer.js';
import type { AnchorColumns } from './series-compiler.js';

// Labels belong to a separate group so the mark reconciler and hit tester ignore them.
export function dataLabels(
  options: CanonicalOptions,
  cols: AnchorColumns,
  plot: Rect,
  measurer: TextMeasurer,
  fill: string,
  background: string,
): GroupNode {
  const enabled = new Set(options.series.filter((s) => s.dataLabels).map((s) => s.id));
  const font = { family: 'Inter, system-ui, sans-serif', size: 11 };
  const format = createValueFormatter(options.locale);
  const labels: SceneNode[] = [];
  const occupied = labelGrid(plot);
  for (let i = 0; i < cols.count && plot.height >= 16; i++) {
    const id = cols.seriesIds[cols.seriesIndices?.[i] ?? 0]!;
    const value = cols.values[i]!;
    if (!enabled.has(id) || !Number.isFinite(value)) continue;
    let x = cols.xs[i]!,
      y = cols.ys[i]!;
    if (!containsPoint(plot, x, y)) continue;
    // Center on each bar segment or pie slice. Offset point labels into the plot.
    if (cols.allCircle || (cols.kinds?.[i] ?? cols.kindCode) === 1)
      y += y - plot.y >= 22 ? -14 : 14;
    y = Math.max(plot.y + 8, Math.min(plot.y + plot.height - 8, y));
    if (occupied.has(x, y)) continue;
    const text = format(value, undefined);
    const w = measurer.measure(text, font).width + 6;
    if (w > plot.width) continue;
    x = Math.max(plot.x + w / 2, Math.min(plot.x + plot.width - w / 2, x));
    if (!occupied.reserve(x, y, w)) continue;
    labels.push(
      {
        kind: 'rect',
        x: x - w / 2,
        y: y - 8,
        width: w,
        height: 16,
        radius: 3,
        style: { fill: background, opacity: 0.9 },
      },
      {
        kind: 'text',
        text,
        x,
        y,
        anchor: 'middle',
        baseline: 'middle',
        fontFamily: font.family,
        fontSize: font.size,
        style: { fill },
      },
    );
  }
  return { kind: 'group', id: 'data-labels', children: labels };
}
