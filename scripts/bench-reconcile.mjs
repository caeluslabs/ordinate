import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { reconcileScene } from '../packages/core/dist/internal.js';

const count = 20_000;
const scene = (y, reverse = false) => ({
  width: count,
  height: 200,
  root: {
    kind: 'group',
    children: [
      {
        kind: 'group',
        id: 'series-s',
        children: Array.from({ length: count }, (_, i) => ({
          kind: 'rect',
          ref: { seriesId: 's', key: reverse ? count - 1 - i : i, dataIndex: i },
          x: i,
          y,
          width: 1,
          height: 100 - y,
          style: { fill: '#000' },
        })),
      },
    ],
  },
});

const before = scene(5);
const config = { duration: 200, easing: 'linear' };
function benchmark(reverse) {
  const after = scene(15, reverse);
  const samples = [];
  for (let i = 0; i < 26; i++) {
    globalThis.gc?.();
    const start = performance.now();
    const result = reconcileScene(before, after, 100, config);
    const elapsed = performance.now() - start;
    const rects = result.root.children[0].children;
    assert.equal(rects.length, count);
    assert.equal(rects[1].height, 90);
    assert.equal(rects[1].x, reverse ? (count - 1) / 2 : 1);
    if (i >= 5) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  return { p50: samples[10], p95: samples[19] };
}
console.log(
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      marks: count,
      units: 'ms',
      gc: !!globalThis.gc,
      ordered: benchmark(false),
      reversed: benchmark(true),
    },
    null,
    2,
  ),
);
