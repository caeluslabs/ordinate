/* global window, document */
// Run after pnpm build. Use --line-only for a CPU profile of the record-line compiler.
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  compileScene,
  createApproximateMeasurer,
  layoutChart,
  normalizeOptions,
  prepareData,
} from '../packages/core/dist/internal.js';

const config = { width: 800, height: 400, measurer: createApproximateMeasurer() };
const list = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const value = (i) => 50 + 20 * Math.sin(i * 0.05);

function* fixtures(n) {
  const labels = list(n, String);
  const data = list(n, value);
  const pairs = data.map((y, i) => [i, y]);
  const ranges = data.map((y, i) => [labels[i], y - 5, y + 5]);
  yield { type: 'line', data: pairs };
  yield { type: 'scatter', data: pairs };
  yield { type: 'bar', labels, data };
  yield { type: 'rangeBar', data: ranges };
  yield { type: 'rangeArea', data: ranges };
  yield { type: 'candlestick', data: data.map((y, i) => [labels[i], y, y + 4, y - 4, y + 2]) };
  yield { type: 'waterfall', labels, data: data.map((y) => y - 50) };
  yield { type: 'boxplot', labels, data: data.map((y) => [y, y + 1, y - 1, y + 4, y - 4]) };
  yield { type: 'heatmap', labels, data };
  yield { type: 'histogram', data, bins: 50 };
  // Use a bounded category count for polar charts.
  if (n === 1000) {
    yield { type: 'pie', labels: labels.slice(0, 50), data: data.slice(0, 50) };
    yield { type: 'radar', labels: labels.slice(0, 50), data: data.slice(0, 50) };
    yield { type: 'gauge', data: [50] };
  }
}

function stats(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const p = (x) => Number(sorted[Math.ceil(x * sorted.length) - 1].toFixed(3));
  return { p50: p(0.5), p95: p(0.95) };
}

function run(raw) {
  const input = { animation: false, legend: false, locale: 'en-US', ...raw };
  const samples = [];
  let anchors;
  for (let i = -3; i < 15; i++) {
    const start = performance.now();
    const opts = normalizeOptions(input);
    const normalized = performance.now();
    const data = prepareData(opts);
    const prepared = performance.now();
    const layout = layoutChart(opts, data, config);
    const laidOut = performance.now();
    const out = compileScene(opts, data, { ...config, layout });
    const end = performance.now();
    anchors = out.anchors.length;
    assert.equal(anchors, raw.bins ?? raw.data.length, raw.type);
    if (i >= 0)
      samples.push([
        normalized - start,
        prepared - normalized,
        laidOut - prepared,
        end - laidOut,
        end - start,
      ]);
  }
  const stages = ['normalize', 'prepare', 'layout', 'compile', 'total'];
  return {
    type: raw.type,
    inputs: raw.data.length,
    anchors,
    ...Object.fromEntries(stages.map((stage, i) => [stage, stats(samples.map((row) => row[i]))])),
  };
}

function lineOnly() {
  const n = 1_000_000;
  const opts = normalizeOptions({
    animation: false,
    data: list(n, (i) => ({ x: i, y: Math.sin(i * 0.05) * 50 + 50 })),
    series: [{ id: 's', type: 'line', encode: { x: 'x', y: 'y' } }],
  });
  const data = prepareData(opts);
  const options = { ...config, layout: layoutChart(opts, data, config) };
  const samples = [];
  for (let i = -5; i < 50; i++) {
    const start = performance.now();
    const out = compileScene(opts, data, options);
    const elapsed = performance.now() - start;
    assert.equal(out.anchors.length, n);
    if (i >= 0) samples.push(elapsed);
  }
  return { points: n, compile: stats(samples), samples };
}

async function browserSeries() {
  const { withBrowser } = await import('./browser-harness.mjs');
  const results = [];
  await withBrowser(async ({ browser, newPage, url }) => {
    const page = await newPage(2);
    try {
      await page.goto(url);
      await page.evaluate(async () => {
        window.Chart = (await import('/index.js')).Chart;
        await document.fonts.ready;
      });
      for (const n of [1000, 10000]) {
        for (const raw of fixtures(n)) {
          const samples = await page.evaluate(async (raw) => {
            const times = [];
            const host = document.querySelector('#host');
            for (let i = -2; i < 7; i++) {
              const start = performance.now();
              const chart = new window.Chart('#host', {
                animation: false,
                legend: false,
                locale: 'en-US',
                ...raw,
              });
              try {
                await chart.flush();
                const committed = performance.now();
                const canvas = host.querySelector('canvas');
                const pixels = canvas
                  .getContext('2d')
                  .getImageData(0, 0, canvas.width, canvas.height).data;
                const end = performance.now();
                if (!pixels.some((v, j) => j % 4 === 0 && v < 200))
                  throw new Error('empty ' + raw.type);
                if (i >= 0) times.push({ commit: committed - start, withReadback: end - start });
              } finally {
                chart.dispose();
              }
              if (host.childElementCount) throw new Error('leaked DOM for ' + raw.type);
            }
            return times;
          }, raw);
          results.push({
            type: raw.type,
            inputs: raw.data.length,
            commit: stats(samples.map((r) => r.commit)),
            withReadback: stats(samples.map((r) => r.withReadback)),
          });
        }
      }
      console.log(
        JSON.stringify(
          { browser: browser.version(), cpu: cpus()[0]?.model, units: 'ms', results },
          null,
          2,
        ),
      );
    } finally {
      await page.close();
    }
  });
}

if (process.argv.includes('--browser')) {
  await browserSeries();
} else {
  const results = process.argv.includes('--line-only')
    ? lineOnly()
    : [
        ...[1000, 10000].flatMap((n) => Array.from(fixtures(n), run)),
        run({ type: 'histogram', data: list(1_000_000, value), bins: 50 }),
      ];
  console.log(
    JSON.stringify({ node: process.version, cpu: cpus()[0]?.model, units: 'ms', results }, null, 2),
  );
}
