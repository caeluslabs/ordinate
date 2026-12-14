import type { DataTransform } from '../model/composition.js';
import { categoryKey } from './category.js';
import type { DataRow } from './types.js';

function compareValues(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

/**
 * Row-to-row data transforms run in the data engine before scales (Amendment A4).
 * Never mutates input rows.
 */
export function applyTransforms(
  rows: readonly DataRow[],
  transforms?: readonly DataTransform<DataRow>[],
): DataRow[] {
  let current: DataRow[] = rows.map((row) => ({ ...row }));
  if (!transforms || transforms.length === 0) return current;

  for (const transform of transforms) {
    switch (transform.type) {
      case 'sort': {
        const dir = transform.order === 'desc' ? -1 : 1;
        current = [...current].sort(
          (a, b) => compareValues(a[transform.by], b[transform.by]) * dir,
        );
        break;
      }
      case 'cumulative': {
        let sum = 0;
        current = current.map((row) => {
          const val = row[transform.field];
          if (typeof val === 'number' && Number.isFinite(val)) {
            sum += val;
            return { ...row, [transform.field]: sum };
          }
          return row;
        });
        break;
      }
      case 'normalize': {
        const totals = new Map<string, number>();
        for (const row of current) {
          const group = transform.groupBy ? categoryKey(row[transform.groupBy]) : '__all';
          const val = row[transform.field];
          if (typeof val === 'number' && Number.isFinite(val)) {
            totals.set(group, (totals.get(group) ?? 0) + Math.abs(val));
          }
        }
        current = current.map((row) => {
          const group = transform.groupBy ? categoryKey(row[transform.groupBy]) : '__all';
          const total = totals.get(group) ?? 0;
          const val = row[transform.field];
          if (typeof val === 'number' && Number.isFinite(val)) {
            return { ...row, [transform.field]: total === 0 ? 0 : val / total };
          }
          return row;
        });
        break;
      }
      case 'bin': {
        const nums: number[] = [];
        for (const row of current) {
          const val = row[transform.field];
          if (typeof val === 'number' && Number.isFinite(val)) nums.push(val);
        }
        if (nums.length === 0) {
          current = [];
          break;
        }
        let cuts: number[];
        if (typeof transform.thresholds === 'number' || transform.thresholds === undefined) {
          const count = Math.max(1, Math.floor(transform.thresholds ?? 10));
          const min = Math.min(...nums);
          const max = Math.max(...nums);
          const step = min === max ? 1 : (max - min) / count;
          cuts = Array.from({ length: count + 1 }, (_, i) => min + i * step);
        } else {
          cuts = [...transform.thresholds].sort((a, b) => a - b);
        }
        const bins: { x0: number; x1: number; count: number }[] = [];
        for (let i = 0; i < cuts.length - 1; i++) {
          bins.push({ x0: cuts[i]!, x1: cuts[i + 1]!, count: 0 });
        }
        for (const n of nums) {
          for (let i = 0; i < bins.length; i++) {
            const bin = bins[i]!;
            const isLast = i === bins.length - 1;
            if (n >= bin.x0 && (isLast ? n <= bin.x1 : n < bin.x1)) {
              bin.count++;
              break;
            }
          }
        }
        current = bins.map((b) => ({ x0: b.x0, x1: b.x1, count: b.count }));
        break;
      }
    }
  }
  return current;
}
