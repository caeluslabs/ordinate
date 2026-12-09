// Compare synchronous chart update latency and record materializations (#55).
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { Chart, createApproximateMeasurer, hitTest } from '../packages/core/dist/internal.js';

async function measure(rowsPerSeries, hidden) {
  let materializations = 0;
  let counting = false;
  const data = (offset) =>
    Array.from({ length: rowsPerSeries }, (_, i) => ({
      id: i,
      x: String(i),
      y: (i % 100) + offset,
      get probe() {
        if (counting) materializations++;
        return true;
      },
    }));
  let scene;
  let pointer;
  const host = {
    element: {},
    devicePixelRatio: 1,
    measure: () => ({ width: 800, height: 400 }),
    observeResize: () => () => {},
    bindPointer(handlers) {
      pointer = handlers;
      return () => {};
    },
  };
  const adapter = {
    measurer: createApproximateMeasurer(),
    mount() {},
    render(value) {
      scene = value;
    },
    resize() {},
    hitTest: (x, y) => hitTest(scene, x, y),
    dispose() {},
  };
  const chart = new Chart(
    '#bench',
    {
      animation: false,
      legend: { enabled: true },
      series: [1, 100].map((offset, i) => ({
        id: `s${i}`,
        type: 'bar',
        data: data(offset),
        dataKey: 'id',
        encode: { x: 'x', y: 'y' },
        stack: 'total',
      })),
    },
    undefined,
    { adapter, host },
  );
  try {
    await chart.flush();
    if (hidden) {
      const legend = scene.root.children.find((node) => node.id === 'legend');
      const swatch = legend.children[1].children.find((node) => node.kind === 'rect');
      pointer.onClick(swatch.x + swatch.width / 2, swatch.y + swatch.height / 2);
      await chart.flush();
    }
    const validate = () => {
      assert.ok(scene.root.children.some((node) => node.id === 'series-s0'));
      assert.equal(
        scene.root.children.some((node) => node.id === 'series-s1'),
        !hidden,
      );
    };
    validate();
    const warmup = 3;
    const iterations = 15;
    const samples = [];
    for (let i = -warmup; i < iterations; i++) {
      const start = performance.now();
      chart.update({ title: { text: `Update ${i}` } });
      const elapsed = performance.now() - start;
      if (i >= 0) samples.push(elapsed);
      await chart.flush();
      validate();
    }
    counting = true;
    chart.update({ title: { text: 'Count materializations' } });
    counting = false;
    await chart.flush();
    validate();
    samples.sort((a, b) => a - b);
    const percentile = (p) => Number(samples[Math.ceil(samples.length * p) - 1].toFixed(3));
    return {
      rowsPerSeries,
      hidden,
      warmup,
      iterations,
      p50: percentile(0.5),
      p95: percentile(0.95),
      materializations,
    };
  } finally {
    chart.dispose();
  }
}

const results = [];
for (const n of [1_000, 10_000]) {
  for (const hidden of [false, true]) results.push(await measure(n, hidden));
}
console.log(
  JSON.stringify(
    {
      timestamp: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}/${process.arch}`,
      cpu: cpus()[0]?.model ?? 'unknown',
      units: 'milliseconds; synchronous update and row materialization counts',
      results,
    },
    null,
    2,
  ),
);
