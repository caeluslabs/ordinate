import { decimatePoints, type PointLike } from './decimate.js';
import type { SeriesCompilerContext } from './series-compiler.js';

type GridPoint = PointLike & { readonly dataIndex: number };

/** One union per stack; retain full paths when compatibility cannot be proved. */
export function stackSample(
  ctx: SeriesCompilerContext,
  stack: string,
  grid: readonly GridPoint[],
): ReadonlySet<number> | undefined {
  const { samples } = ctx.stackContext;
  if (!samples.has(stack)) samples.set(stack, sample(ctx, stack, grid));
  return samples.get(stack);
}

function sample(
  ctx: SeriesCompilerContext,
  stack: string,
  grid: readonly GridPoint[],
): ReadonlySet<number> | undefined {
  const { series, tables } = ctx.stackContext;
  const axis = ctx.series.axis!;
  const spec = ctx.series.spec;
  const n = grid.length;
  if (
    spec.type !== 'line' ||
    ctx.scales.get(axis.x)?.kind !== 'linear' ||
    ctx.scales.get(axis.y)?.kind !== 'linear' ||
    n !== ctx.table.rows.length ||
    n <= 2
  ) {
    return;
  }
  const span = Math.max(1, Math.min(ctx.plot.width, Math.abs(grid[n - 1]!.x - grid[0]!.x)));
  if (n <= 2 * Math.floor(span)) return;
  const ascending = grid[1]!.x > grid[0]!.x;
  for (let i = 1; i < n; i++) {
    const dx = grid[i]!.x - grid[i - 1]!.x;
    if (!dx || (dx > 0) !== ascending) return;
  }

  const selected = new Set<number>();
  const ends = new Float64Array(n);
  for (const s of series) {
    const p = s.spec;
    if (p.type === 'pie' || p.stack !== stack || ctx.hidden?.has(s.id)) continue;
    if (
      p.type !== 'line' ||
      s.decimation === 'off' ||
      p.smooth ||
      p.step ||
      s.axis?.x !== axis.x ||
      s.axis.y !== axis.y
    ) {
      return;
    }
    const rows = tables.get(s.id)?.rows;
    if (rows?.length !== n) return;
    const negative = Number(rows[0]![p.encode.y]) < 0;
    for (let i = 0; i < n; i++) {
      const row = rows[i]!;
      const y = row[p.encode.y];
      const end = ctx.adjustments.stackRanges.get(`${s.id}:${i}`)?.end;
      if (
        row[p.encode.x] !== ctx.table.rows[i]![spec.encode.x] ||
        typeof y !== 'number' ||
        (y < 0) !== negative ||
        end === undefined
      ) {
        return;
      }
      ends[i] = end;
    }
    for (const point of decimatePoints(grid, span, ends).points) selected.add(point.dataIndex);
    if (selected.size === n) return;
  }
  return selected;
}
