// Record-key allocation and latency profile (#54), using built ESM artifacts.
// Run after pnpm build: node scripts/bench-record-keys.mjs
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { normalizeOptions } from '../packages/core/dist/internal.js';

function measure(n, count) {
  const rows = Array.from({ length: n }, (_, i) => ({ id: i, x: i, y: i % 100 }));
  const options = {
    data: rows,
    dataKey: 'id',
    series: Array.from({ length: count }, (_, i) => ({
      id: `s${i}`,
      type: 'line',
      encode: { x: 'x', y: 'y' },
    })),
  };
  const validate = (result) => {
    assert.equal(result.series.length, count);
    for (const series of result.series) {
      assert.equal(series.source.kind, 'records');
      assert.equal(series.source.rows, rows);
      assert.equal(series.source.dataKey, 'id');
      assert.deepEqual(series.spec.encode, { x: 'x', y: 'y' });
    }
  };
  const warmup = n === 100_000 ? 1 : 3;
  const iterations = n === 100_000 ? 5 : 15;
  const samples = [];
  for (let i = -warmup; i < iterations; i++) {
    const start = performance.now();
    const result = normalizeOptions(options);
    const elapsed = performance.now() - start;
    validate(result);
    if (i >= 0) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  const percentile = (p) => Number(samples[Math.ceil(samples.length * p) - 1].toFixed(3));

  // Allocation counts are instrumented in a separate, untimed invocation.
  // Count only Object.keys calls on the fixture records and flatMap results on its dataset.
  const rowSet = new Set(rows);
  const originalKeys = Object.keys;
  const originalFlatMap = Array.prototype.flatMap;
  const allocations = {
    rowKeyArrays: 0,
    rowKeyEntries: 0,
    flattenedArrays: 0,
    flattenedEntries: 0,
  };
  Object.keys = (row) => {
    const keys = originalKeys(row);
    if (rowSet.has(row)) {
      allocations.rowKeyArrays++;
      allocations.rowKeyEntries += keys.length;
    }
    return keys;
  };
  Array.prototype.flatMap = function (...args) {
    const flattened = originalFlatMap.apply(this, args);
    if (this === rows) {
      allocations.flattenedArrays++;
      allocations.flattenedEntries += flattened.length;
    }
    return flattened;
  };
  try {
    validate(normalizeOptions(options));
  } finally {
    Object.keys = originalKeys;
    Array.prototype.flatMap = originalFlatMap;
  }
  return {
    rows: n,
    series: count,
    warmup,
    iterations,
    p50: percentile(0.5),
    p95: percentile(0.95),
    allocations,
  };
}

console.log(
  JSON.stringify(
    {
      timestamp: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}/${process.arch}`,
      cpu: cpus()[0]?.model ?? 'unknown',
      units: 'ms; observed temporary array counts and element slots, not heap bytes',
      results: [10_000, 100_000].flatMap((n) => [1, 3].map((count) => measure(n, count))),
    },
    null,
    2,
  ),
);
