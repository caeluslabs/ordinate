// Opt-in headless CPU benchmark. Build first: pnpm --filter @caelushq/ordinate build.
// Run: node scripts/benchmark-core.mjs [--stress]
import { performance } from 'node:perf_hooks';
import { cpus, platform, arch, release } from 'node:os';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import {
  Chart,
  buildAriaModel,
  buildTooltipIndex,
  compileScene,
  createApproximateMeasurer,
  drawScene,
  hitTest,
  layoutChart,
  normalizeOptions,
  prepareData,
  resolveTooltip,
  toSvg,
} from '../packages/core/dist/internal.js';

const width = 1000;
const height = 600;
const measurer = createApproximateMeasurer();
const config = { width, height, measurer };
const noop = () => {};
// Exercise Canvas scene traversal and command dispatch, not native rasterization.
const context = new Proxy({}, { get: () => noop });
const sizes = process.argv.includes('--stress')
  ? [1000, 10000, 100000, 1000000]
  : [1000, 10000, 100000];
const warmup = 1;

async function measure(fn, samples) {
  const durations = [];
  for (let i = 0; i < warmup + samples; i++) {
    const start = performance.now();
    await fn(i);
    const ms = performance.now() - start;
    if (i >= warmup) durations.push(ms);
  }
  durations.sort((a, b) => a - b);
  const percentile = (p) => Number(durations[Math.ceil(p * durations.length) - 1].toFixed(3));
  return { p50: percentile(0.5), p95: percentile(0.95) };
}

const budgets = JSON.parse(
  readFileSync(new URL('../packages/core/size-budget.json', import.meta.url), 'utf8'),
);
const bundleSizes = Object.entries(budgets).map(([file, budget]) => {
  const raw = readFileSync(new URL(`../packages/core/${file}`, import.meta.url));
  const gzip = gzipSync(raw, { level: 9 }).length;
  return { file, raw: raw.length, gzip, budget, headroom: budget - gzip };
});
console.log(
  JSON.stringify({
    node: process.version,
    platform: platform(),
    arch: arch(),
    os: release(),
    cpu: cpus()[0]?.model,
    width,
    height,
    warmup,
    renderer: 'headless Canvas replay (no rasterization)',
    units: 'ms',
    bundleSizes,
  }),
);

for (const n of sizes) {
  const samples = n <= 1000 ? 20 : n <= 10000 ? 10 : 3;
  const raw = {
    type: 'line',
    id: 'line',
    locale: 'en-US',
    theme: 'light',
    animation: false,
    data: Array.from({ length: n }, (_, i) => [i, 50 + 20 * Math.sin(i / 29)]),
    states: { hover: { strokeWidth: 4 } },
    aria: { dataTable: true },
  };
  const options = normalizeOptions(raw);
  const data = prepareData(options);
  const layout = layoutChart(options, data, config);
  const { scene, theme } = compileScene(options, data, { ...config, layout });
  const index = buildTooltipIndex(scene, options, data, layout, theme);
  const first = index.points[0];
  const last = index.points.at(-1);
  if (!first || !last) throw new Error('Expected line point anchors');
  const result = { n, samples };
  result.prepare = await measure(() => prepareData(options), samples);
  result.layout = await measure(() => layoutChart(options, data, config), samples);
  result.compile = await measure(() => compileScene(options, data, { ...config, layout }), samples);
  result.tooltipIndex = await measure(
    () => buildTooltipIndex(scene, options, data, layout, theme),
    samples,
  );
  result.ariaModel = await measure(() => buildAriaModel(scene, options, data), samples);
  result.hitTest = await measure((i) => {
    const p = i % 2 ? first : last;
    hitTest(scene, p.mx, p.my);
  }, samples);
  result.tooltipLookup = await measure((i) => {
    const p = i % 2 ? first : last;
    resolveTooltip(index, p.mx, p.my, null);
  }, samples);
  result.canvasReplay = await measure(
    () => drawScene(context, scene, { createPath: (d) => ({ d }) }),
    samples,
  );
  result.svg = await measure(() => toSvg(scene), samples);

  let currentScene;
  let pointer;
  let renders = 0;
  let ariaSyncs = 0;
  const adapter = {
    measurer,
    mount: noop,
    resize: noop,
    dispose: noop,
    render: (s) => {
      currentScene = s;
      renders++;
    },
    hitTest: (x, y) => hitTest(currentScene, x, y),
    toBlob: () => {
      throw new Error('Not a raster benchmark');
    },
  };
  const host = {
    element: {},
    devicePixelRatio: 1,
    measure: () => ({ width, height }),
    observeResize: () => noop,
    bindPointer: (handlers) => {
      pointer = handlers;
      return noop;
    },
    setTooltip: noop,
    setAria: () => {
      ariaSyncs++;
    },
  };
  const chart = new Chart('#benchmark', raw, undefined, { adapter, host });
  try {
    await chart.flush();
    const startRenders = renders;
    const startAria = ariaSyncs;
    result.hover = await measure(async (i) => {
      const p = i % 2 ? first : last;
      pointer.onMove(p.mx, p.my);
      await chart.flush();
    }, samples);
    result.hoverRenders = renders - startRenders;
    result.hoverAriaSyncs = ariaSyncs - startAria;
    if (result.hoverRenders !== samples + warmup) {
      throw new Error('Hover workload did not commit every move');
    }
  } finally {
    chart.dispose();
  }
  // Process-wide heap at the end of the workload; not an isolated allocation delta or peak.
  result.heapUsedMiB = Number((process.memoryUsage().heapUsed / 1048576).toFixed(1));
  console.log(JSON.stringify(result));
}
