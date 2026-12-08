// Reproducible zero-dependency benchmark harness against built ESM artifacts (`packages/core/dist/internal.js`).
// Usage: node scripts/bench.mjs [--stress] [--json]
import { performance } from 'node:perf_hooks';
import {
  buildAriaModel,
  buildTooltipIndex,
  Chart,
  compileScene,
  createApproximateMeasurer,
  hitTest,
  layoutChart,
  normalizeOptions,
  prepareData,
  resolveTooltip,
} from '../packages/core/dist/internal.js';

const args = new Set(process.argv.slice(2));
const includeStress = args.has('--stress');
const jsonOut = args.has('--json');
const sizes = includeStress ? [1_000, 10_000, 100_000, 1_000_000] : [1_000, 10_000, 100_000];
const measurer = createApproximateMeasurer();

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

function measureRuns(fn, warmup = 3, iterations = 15) {
  for (let i = 0; i < warmup; i++) fn();
  const samples = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  return { p50: percentile(samples, 50), p95: percentile(samples, 95) };
}

function makeFakeRecordingCtx() {
  const noop = () => {};
  const ctx = {
    canvas: null,
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    save: noop,
    restore: noop,
    clearRect: noop,
    fillRect: noop,
    beginPath: noop,
    rect: noop,
    roundRect: noop,
    moveTo: noop,
    lineTo: noop,
    arcTo: noop,
    arc: noop,
    closePath: noop,
    fill: noop,
    stroke: noop,
    translate: noop,
    rotate: noop,
    fillText: noop,
    strokeText: noop,
    setLineDash: noop,
    setTransform: noop,
    measureText: (t) => ({ width: t.length * 6.5 }),
  };
  return ctx;
}

function makeBenchChart(pointCount) {
  const data = Array.from({ length: pointCount }, (_, i) => ({
    x: i,
    y: Math.sin(i * 0.05) * 50 + 50,
  }));
  let pointer = null;
  let lastScene = null;
  let flushTask = null;
  const ctx = makeFakeRecordingCtx();
  const host = {
    element: {},
    devicePixelRatio: 1,
    measure: () => ({ width: 800, height: 400 }),
    observeResize: () => () => {},
    bindPointer(handlers) {
      pointer = handlers;
      return () => {
        pointer = null;
      };
    },
  };
  const adapter = {
    measurer,
    mount() {},
    render(scene) {
      lastScene = scene;
      // Record draw pass cost deterministically without DOM Path2D dependency.
      const visit = (node) => {
        if (node.kind === 'group') {
          for (const ch of node.children) visit(ch);
          return;
        }
        ctx.save();
        if (node.kind === 'circle') {
          ctx.beginPath();
          ctx.arc(node.cx, node.cy, node.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      };
      visit(scene.root);
    },
    resize() {},
    hitTest: (x, y) => (lastScene ? hitTest(lastScene, x, y) : null),
    toBlob: async () => ({}),
    dispose() {},
  };
  const schedule = (fn) => {
    flushTask = fn;
    return () => {
      if (flushTask === fn) flushTask = null;
    };
  };
  const chart = new Chart(
    '#bench',
    {
      data,
      animation: false,
      series: [
        {
          id: 's',
          type: 'line',
          encode: { x: 'x', y: 'y' },
          states: { hover: { stroke: '#f97316', strokeWidth: 3 } },
        },
      ],
    },
    undefined,
    { adapter, host, schedule },
  );
  const runSync = () => {
    const fn = flushTask;
    flushTask = null;
    if (fn) fn();
  };
  runSync();
  return { chart, pointer, runSync, getScene: () => lastScene, data };
}

function benchSize(n) {
  const data = Array.from({ length: n }, (_, i) => ({
    x: i,
    y: Math.sin(i * 0.05) * 50 + 50,
  }));
  const rawOptions = {
    data,
    animation: false,
    series: [
      {
        id: 's',
        type: 'line',
        encode: { x: 'x', y: 'y' },
        states: { hover: { stroke: '#f97316', strokeWidth: 3 } },
      },
    ],
  };

  const iters = n >= 100_000 ? 5 : 15;
  const warmup = n >= 100_000 ? 1 : 3;

  const opts = normalizeOptions(rawOptions);
  const dataTiming = measureRuns(() => prepareData(opts), warmup, iters);
  const prepared = prepareData(opts);
  const layoutTiming = measureRuns(
    () => layoutChart(opts, prepared, { width: 800, height: 400, measurer }),
    warmup,
    iters,
  );
  const layout = layoutChart(opts, prepared, { width: 800, height: 400, measurer });
  const compileTiming = measureRuns(
    () => compileScene(opts, prepared, { width: 800, height: 400, measurer, layout }),
    warmup,
    iters,
  );
  const compiled = compileScene(opts, prepared, { width: 800, height: 400, measurer, layout });
  const tipIndex = buildTooltipIndex(compiled.scene, opts, prepared, layout, compiled.theme);
  const aria = buildAriaModel(compiled.scene, opts, prepared);

  const tooltipTiming = measureRuns(
    () => {
      resolveTooltip(tipIndex, 400, 200, null);
    },
    warmup,
    Math.max(iters, 30),
  );

  const benchChart = makeBenchChart(n);
  const initialScene = benchChart.getScene();
  const findPoint = (dataIndex) => {
    const visit = (node) => {
      if (node.kind === 'circle' && node.ref?.dataIndex === dataIndex) return node;
      if (node.kind === 'group') {
        for (const c of node.children) {
          const found = visit(c);
          if (found) return found;
        }
      }
      return null;
    };
    return initialScene ? visit(initialScene.root) : null;
  };
  const ptA = findPoint(0);
  const ptB = findPoint(Math.floor(n / 2));
  const hitTestTiming = measureRuns(
    () => {
      if (ptB) hitTest(initialScene, ptB.cx, ptB.cy);
    },
    warmup,
    Math.max(iters, 20),
  );
  let toggle = 0;
  const hoverTiming = measureRuns(
    () => {
      const pt = toggle++ % 2 === 0 ? ptA : ptB;
      benchChart.pointer.onMove(pt ? pt.cx : 250, pt ? pt.cy : 200);
      benchChart.runSync();
    },
    warmup,
    iters,
  );
  benchChart.chart.dispose();

  const memMb = Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1));
  return {
    points: n,
    ariaItems: aria.items.length,
    prepareData: dataTiming,
    layoutChart: layoutTiming,
    compileScene: compileTiming,
    hoverCommit: hoverTiming,
    hitTestLookup: hitTestTiming,
    tooltipLookup: tooltipTiming,
    heapUsedMB: memMb,
  };
}

const results = sizes.map(benchSize);
const report = {
  timestamp: new Date().toISOString(),
  node: process.version,
  platform: `${process.platform}/${process.arch}`,
  results,
};

if (jsonOut) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Ordinate benchmark (${report.node} on ${report.platform})`);
  for (const r of results) {
    console.log(
      `n=${String(r.points).padEnd(7)} | prepare=${r.prepareData.p50}/${r.prepareData.p95}ms` +
        ` | compile=${r.compileScene.p50}/${r.compileScene.p95}ms` +
        ` | hover=${r.hoverCommit.p50}/${r.hoverCommit.p95}ms` +
        ` | hitTest=${r.hitTestLookup.p50}/${r.hitTestLookup.p95}ms` +
        ` | tooltip=${r.tooltipLookup.p50}/${r.tooltipLookup.p95}ms` +
        ` | heap=${r.heapUsedMB}MB`,
    );
  }
}
