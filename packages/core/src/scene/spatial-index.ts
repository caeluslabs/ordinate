export interface Box2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface GridIndex2D {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly cellW: number;
  readonly cellH: number;
  readonly cols: number;
  readonly rows: number;
  readonly cells: ReadonlyArray<number[] | undefined>;
  readonly overflow: readonly number[];
}

export const SPATIAL_INDEX_THRESHOLD = 64;

const MAX_GRID_DIM = 128;
const MAX_CELLS_PER_ITEM = 64;

function clampCell(c: number, max: number): number {
  return c < 0 ? 0 : c >= max ? max - 1 : c;
}

/**
 * Nearest-match binary search over `coord`-ascending items (ties at equal `coord` already ordered
 * by ascending original order), matching a linear `<`-distance scan identically.
 */
export function findNearestByCoord<T extends { readonly coord: number }>(
  sorted: readonly T[],
  target: number,
  tieOrder?: (item: T) => number,
): T | undefined {
  const n = sorted.length;
  if (n === 0) return undefined;

  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid]!.coord < target) lo = mid + 1;
    else hi = mid;
  }

  const rightIdx = lo < n ? lo : -1;
  let leftIdx = lo - 1;
  if (leftIdx > 0 && sorted[leftIdx - 1]!.coord === sorted[leftIdx]!.coord) {
    const lc = sorted[leftIdx]!.coord;
    let lLo = 0;
    let lHi = leftIdx;
    while (lLo < lHi) {
      const mid = (lLo + lHi) >>> 1;
      if (sorted[mid]!.coord < lc) lLo = mid + 1;
      else lHi = mid;
    }
    leftIdx = lLo;
  }

  if (leftIdx < 0) return sorted[rightIdx]!;
  if (rightIdx < 0) return sorted[leftIdx]!;

  const left = sorted[leftIdx]!;
  const right = sorted[rightIdx]!;
  const dl = Math.abs(target - left.coord);
  const dr = Math.abs(target - right.coord);
  if (dl < dr) return left;
  if (dr < dl) return right;
  const loOrder = tieOrder ? tieOrder(left) : leftIdx;
  const roOrder = tieOrder ? tieOrder(right) : rightIdx;
  return loOrder <= roOrder ? left : right;
}

/**
 * Builds a uniform-grid 2D spatial index over `count` items if `count >= threshold`.
 * Returns `null` below `threshold` so small scenes avoid index allocation completely.
 */
export function createGridIndex(
  count: number,
  writeBox: (index: number, out: Box2D) => boolean,
  threshold = SPATIAL_INDEX_THRESHOLD,
): GridIndex2D | null {
  if (count < threshold) return null;

  const boxes = new Float64Array(count * 4);
  const box: Box2D = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < count; i++) {
    const off = i * 4;
    if (!writeBox(i, box)) {
      boxes[off] = NaN;
      continue;
    }
    boxes[off] = box.minX;
    boxes[off + 1] = box.minY;
    boxes[off + 2] = box.maxX;
    boxes[off + 3] = box.maxY;
    if (box.minX < minX) minX = box.minX;
    if (box.minY < minY) minY = box.minY;
    if (box.maxX > maxX) maxX = box.maxX;
    if (box.maxY > maxY) maxY = box.maxY;
  }

  if (minX > maxX || minY > maxY) return null;

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const aspect = spanX > 0 && spanY > 0 ? Math.min(8, Math.max(0.125, spanX / spanY)) : 1;
  const cols = Math.max(1, Math.min(MAX_GRID_DIM, Math.ceil(Math.sqrt(count * aspect))));
  const rows = Math.max(1, Math.min(MAX_GRID_DIM, Math.ceil(count / cols)));
  const cellW = spanX > 0 ? spanX / cols : 1;
  const cellH = spanY > 0 ? spanY / rows : 1;

  const cells: Array<number[] | undefined> = new Array<number[] | undefined>(cols * rows);
  const overflow: number[] = [];

  for (let i = 0; i < count; i++) {
    const off = i * 4;
    const bx0 = boxes[off]!;
    if (Number.isNaN(bx0)) continue;
    const by0 = boxes[off + 1]!;
    const bx1 = boxes[off + 2]!;
    const by1 = boxes[off + 3]!;
    const c0 = clampCell(Math.floor((bx0 - minX) / cellW), cols);
    const c1 = clampCell(Math.floor((bx1 - minX) / cellW), cols);
    const r0 = clampCell(Math.floor((by0 - minY) / cellH), rows);
    const r1 = clampCell(Math.floor((by1 - minY) / cellH), rows);

    if ((c1 - c0 + 1) * (r1 - r0 + 1) > MAX_CELLS_PER_ITEM) {
      overflow.push(i);
      continue;
    }
    for (let r = r0; r <= r1; r++) {
      const rowBase = r * cols;
      for (let c = c0; c <= c1; c++) {
        const idx = rowBase + c;
        let bucket = cells[idx];
        if (!bucket) {
          bucket = [];
          cells[idx] = bucket;
        }
        bucket.push(i);
      }
    }
  }

  return { minX, minY, maxX, maxY, cellW, cellH, cols, rows, cells, overflow };
}

/** Visits all item indices whose cell (or overflow list) covers `(x, y)`. */
export function visitGridPoint(
  grid: GridIndex2D,
  x: number,
  y: number,
  visitor: (index: number) => void,
): void {
  if (x < grid.minX || x > grid.maxX || y < grid.minY || y > grid.maxY) return;
  for (let i = 0; i < grid.overflow.length; i++) visitor(grid.overflow[i]!);
  const c = clampCell(Math.floor((x - grid.minX) / grid.cellW), grid.cols);
  const r = clampCell(Math.floor((y - grid.minY) / grid.cellH), grid.rows);
  const bucket = grid.cells[r * grid.cols + c];
  if (bucket) {
    for (let i = 0; i < bucket.length; i++) visitor(bucket[i]!);
  }
}

/** Visits all item indices whose cell overlaps `[qMinX..qMaxX] x [qMinY..qMaxY]`. */
export function visitGridBox(
  grid: GridIndex2D,
  qMinX: number,
  qMinY: number,
  qMaxX: number,
  qMaxY: number,
  visitor: (index: number) => void,
): void {
  if (qMaxX < grid.minX || qMinX > grid.maxX || qMaxY < grid.minY || qMinY > grid.maxY) return;
  for (let i = 0; i < grid.overflow.length; i++) visitor(grid.overflow[i]!);
  const c0 = clampCell(Math.floor((qMinX - grid.minX) / grid.cellW), grid.cols);
  const c1 = clampCell(Math.floor((qMaxX - grid.minX) / grid.cellW), grid.cols);
  const r0 = clampCell(Math.floor((qMinY - grid.minY) / grid.cellH), grid.rows);
  const r1 = clampCell(Math.floor((qMaxY - grid.minY) / grid.cellH), grid.rows);
  for (let r = r0; r <= r1; r++) {
    const rowBase = r * grid.cols;
    for (let c = c0; c <= c1; c++) {
      const bucket = grid.cells[rowBase + c];
      if (bucket) {
        for (let i = 0; i < bucket.length; i++) visitor(bucket[i]!);
      }
    }
  }
}
