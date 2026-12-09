import { decimatePoints } from './decimate.js';
import { categoryKey, mapCoord, type SeriesCompilerContext } from './series-compiler.js';

/**
 * Union of min/max bucket samples from every visible member's cumulative end boundary.
 * On complete aligned grids with a fixed sign per member, each start boundary is zero
 * or another member's end. Other configurations retain the original full paths.
 */
export function stackSample(
  ctx: SeriesCompilerContext,
  stack: string,
): ReadonlySet<number> | undefined {
  const { series, tables, samples } = ctx.stackContext;
  if (!samples.has(stack)) {
    samples.set(stack, coordinatedSample(ctx, series, tables, stack));
  }
  return samples.get(stack);
}

function coordinatedSample(
  ctx: SeriesCompilerContext,
  series: SeriesCompilerContext['stackContext']['series'],
  tables: SeriesCompilerContext['stackContext']['tables'],
  stack: string,
): ReadonlySet<number> | undefined {
  const axis = ctx.series.axis!;
  const xScale = ctx.scales.get(axis.x);
  if (!xScale || ctx.scales.get(axis.y)?.kind !== 'linear') return;
  const n = ctx.table.rows.length;
  if (n <= 2) return;
  const grid: { x: number; key: string }[] = [];
  const selected = new Set<number>([0, n - 1]);
  let span = 0;
  for (const s of series) {
    const spec = s.spec;
    if (spec.type === 'pie' || spec.stack !== stack || ctx.hidden?.has(s.id)) continue;
    if (
      spec.type !== 'line' ||
      s.decimation === 'off' ||
      spec.smooth ||
      spec.step ||
      s.axis?.x !== axis.x ||
      s.axis.y !== axis.y
    ) {
      return;
    }
    const rows = tables.get(s.id)?.rows;
    if (!rows || rows.length !== n) return;
    const first = grid.length === 0;
    const points: { x: number; y: number; index: number }[] = [];
    const negative = Number(rows[0]![spec.encode.y]) < 0;
    for (let i = 0; i < n; i++) {
      const row = rows[i]!;
      const raw = row[spec.encode.x];
      const x = mapCoord(xScale, raw);
      const value = row[spec.encode.y];
      const range = ctx.adjustments.stackRanges.get(`${s.id}:${i}`);
      if (
        x === undefined ||
        !Number.isFinite(x) ||
        typeof value !== 'number' ||
        (value < 0) !== negative ||
        !range ||
        !Number.isFinite(range.end) ||
        !Number.isFinite(range.start)
      ) {
        return;
      }
      const key = categoryKey(raw);
      if (first) {
        if (i > 0 && x === grid[i - 1]!.x) return;
        if (i > 1 && (x > grid[i - 1]!.x) !== (grid[1]!.x > grid[0]!.x)) return;
        grid.push({ x, key });
      } else if (grid[i]!.key !== key || grid[i]!.x !== x) {
        return;
      }
      points.push({ x, y: range.end, index: i });
    }
    if (first) {
      span = Math.max(1, Math.min(ctx.plot.width, Math.abs(grid[n - 1]!.x - grid[0]!.x)));
      if (n <= Math.floor(span) * 2) return;
    }
    for (const point of decimatePoints(points, span).points) selected.add(point.index);
    if (selected.size === n) return;
  }
  return selected;
}
