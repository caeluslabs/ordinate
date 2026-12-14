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
  const tableLen = ctx.table.rawData.length;
  const n = grid.length;
  if (
    spec.type !== 'line' ||
    ctx.scales.get(axis.x)?.kind !== 'linear' ||
    ctx.scales.get(axis.y)?.kind !== 'linear' ||
    n !== tableLen ||
    n <= 2
  ) {
    return;
  }
  const getTableX = ctx.table.col
    ? ctx.table.col(spec.encode.x)
    : (i: number) => ctx.table.rows[i]![spec.encode.x];
  const span = Math.max(1, Math.min(ctx.plot.width, Math.abs(grid[n - 1]!.x - grid[0]!.x)));
  if (n <= 2 * Math.floor(span)) return;
  if (grid.some((p, i) => i > 0 && p.x === grid[i - 1]!.x)) return;

  const selected = new Set<number>();
  const ends = new Float64Array(n);
  for (const s of series) {
    const p = s.spec;
    if (p.type === 'pie' || p.stack !== stack || ctx.hidden?.has(s.id)) continue;
    if (p.type !== 'line' || s.decimation === 'off' || p.smooth || p.step) return;
    const sTable = tables.get(s.id);
    if (!sTable || sTable.rawData.length !== n) return;
    const getX = sTable.col ? sTable.col(p.encode.x) : (i: number) => sTable.rows[i]![p.encode.x];
    const getY = sTable.col ? sTable.col(p.encode.y) : (i: number) => sTable.rows[i]![p.encode.y];
    const ranges = ctx.adjustments.stackRanges.get(s.id);
    const negative = Number(getY(0)) < 0;
    for (let i = 0; i < n; i++) {
      const y = getY(i);
      const end = ranges?.[i * 2 + 1];
      if (
        getX(i) !== getTableX(i) ||
        typeof y !== 'number' ||
        y < 0 !== negative ||
        end === undefined ||
        !Number.isFinite(end)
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
