import type { AxisType, Key } from '../api/ordinate-api.js';
import type { ChartAdjustments } from './adjustments.js';

export type DataRow = Record<string, unknown>;

export interface SeriesTable {
  readonly seriesId: string;
  /** Uniform tabular rows aligned with `series.spec.encode`. */
  readonly rows: readonly DataRow[];
  /** Stable datum identity per row (`row[dataKey]` or positional index). */
  readonly keys: readonly Key[];
  /** True when `keys` originate from an explicit record `dataKey` rather than positional indices. */
  readonly keyed?: boolean;
  /** Original datum per row for events and tooltip contexts. */
  readonly rawData: readonly unknown[];
  /** Present for dense numeric snapshots. A missing field falls back to col. */
  readonly numericColumn?: (field: string) => Float64Array | undefined;
  /** Present for dense timestamp snapshots (epoch ms). */
  readonly timeColumn?: (field: string) => Float64Array | undefined;
  /** Starting sequence offset when keyed by `keyOffset + index` without materializing `keys`. */
  readonly keyOffset?: number;
  /** Optional dynamic maximum for scatter bubble `encode.size` (e.g. streaming ring buffer). */
  readonly sizeMax?: number;
  /** Columnar reader to avoid lazy row materialization. */
  readonly col: (field: string) => (index: number) => unknown;
}

export interface InferredAxis {
  readonly id: string;
  readonly type: AxisType;
  /** Ordered unique category labels when `type === 'category'`. */
  readonly categories?: readonly string[];
  /** Numeric extent `[min, max]` when `type === 'linear' | 'log'`. */
  readonly domain?: readonly [number, number];
  /** Temporal extent `[start, end]` when `type === 'time'`. */
  readonly timeDomain?: readonly [Date, Date];
}

export interface DataEngineResult {
  readonly tables: ReadonlyMap<string, SeriesTable>;
  readonly axes: ReadonlyMap<string, InferredAxis>;
  readonly adjustments?: ChartAdjustments;
}
