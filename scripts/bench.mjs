// Reproducible zero-dependency benchmark harness against built ESM artifacts (`packages/core/dist/internal.js`).
// Usage: node scripts/bench.mjs [--stress | --quick] [--json] [--profile-format]
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  buildAriaModel,
  buildTooltipIndex,
  Chart,
  compileScene,
  createApproximateMeasurer,
  createPointHitIndex,
  findNearestPointHit,
  hitTest,
  layoutChart,
  normalizeOptions,
  prepareData,
  resolveTooltip,
} from '../packages/core/dist/internal.js';

const args = new Set(process.argv.slice(2));
const includeStress = args.has('--stress');
const jsonOut = args.has('--json');
const profileFormat = args.has('--profile-format');
const quick = args.has('--quick');
assert.ok(!(quick && includeStress), '--quick and --stress are mutually exclusive');
const sizes = quick ? [1_000, 10_000] : [1_000, 10_000, 100_000];
if (includeStress) sizes.push(1_000_000);
const measurer = createApproximateMeasurer();

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

function measureRuns(fn, warmup = 3, iterations = 15, validate = () => {}) {
  const samples = [];
  for (let i = -warmup; i < iterations; i++) {
    const t0 = performance.now();
    const result = fn();
    const elapsed = performance.now() - t0;
    validate(result);
    if (i >= 0) samples.push(elapsed);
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

function makeBenchChart(rawOptions) {
  let pointer = null;
  let lastScene = null;
  let flushTask = null;
  let renders = 0;
  let entered = 0;
  let left = 0;
  let lastEnter = null;
  let lastLeave = null;
  let tooltip = null;
  const ctx = makeFakeRecordingCtx();
  const host = {
    element: {},
    devicePixelRatio: 1,
    measure: () => ({ width: 800, height: 400 }),
    observeResize: () => () => {},
    setTooltip(value) {
      tooltip = value;
    },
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
      renders++;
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
  const chart = new Chart('#bench', rawOptions, undefined, { adapter, host, schedule });
  chart.on('pointerenter', (event) => {
    entered++;
    lastEnter = event;
  });
  chart.on('pointerleave', (event) => {
    left++;
    lastLeave = event;
  });
  const runSync = () => {
    const fn = flushTask;
    flushTask = null;
    if (fn) fn();
  };
  runSync();
  return {
    chart,
    pointer,
    runSync,
    state: () => ({ renders, entered, left, lastEnter, lastLeave, tooltip }),
  };
}

function assertRef(hit, expected) {
  assert.ok(hit, 'expected a successful datum hit');
  assert.equal(hit.ref.seriesId, expected.seriesId);
  assert.equal(hit.ref.dataIndex, expected.dataIndex);
}

function assertMiss(hit) {
  assert.equal(hit, null, 'expected an intentional miss');
}

// Non-overlapping circles make the expected shape identity independent of paint-order ties.
function shapeFixture(n) {
  const children = Array.from({ length: n }, (_, i) => ({
    kind: 'circle',
    cx: (i % 400) * 6,
    cy: Math.floor(i / 400) * 6,
    r: 2,
    ref: { seriesId: 'shape', dataIndex: i },
  }));
  const target = children[Math.floor(n / 2)];
  return {
    scene: () => ({
      width: 2400,
      height: Math.ceil(n / 400) * 6,
      root: { kind: 'group', children },
    }),
    target,
  };
}

// Exact projected coordinate ties resolve to the last anchor in painter's order.
function targetAt(anchors, index) {
  const candidate = anchors[index];
  assert.ok(candidate);
  let target = candidate;
  for (const anchor of anchors) {
    if (anchor.x === candidate.x && anchor.y === candidate.y) target = anchor;
  }
  return target;
}

function datumText(datum) {
  return `${datum.seriesId}:${datum.dataIndex}`;
}

function benchSize(n) {
  const data = Array.from({ length: n }, (_, i) => ({
    x: i,
    y: Math.sin(i * 0.05) * 50 + 50,
  }));
  const rawOptions = {
    data,
    animation: false,
    tooltip: { trigger: 'item', formatter: (items) => items.map(datumText).join(',') },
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
  const tipIndex = buildTooltipIndex(
    compiled.scene,
    opts,
    prepared,
    layout,
    compiled.theme,
    compiled.anchors,
  );
  const aria = buildAriaModel(compiled.scene, opts, prepared, undefined, compiled.anchors);
  let formatting;
  if (profileFormat) {
    const buildTooltip = () =>
      buildTooltipIndex(compiled.scene, opts, prepared, layout, compiled.theme, compiled.anchors);
    const buildAria = () =>
      buildAriaModel(compiled.scene, opts, prepared, undefined, compiled.anchors);
    const initialLoad = () => {
      const instance = makeBenchChart(rawOptions);
      assert.equal(instance.state().renders, 1);
      instance.chart.dispose();
    };
    // Use fewer repetitions for these expensive stages; counts are sampled separately.
    const samples = n >= 100_000 ? 3 : 5;
    const measure = (fn) => measureRuns(fn, 1, samples);
    const count = (fn) => {
      const original = Intl.NumberFormat;
      let constructors = 0;
      Intl.NumberFormat = new Proxy(original, {
        construct(target, args, newTarget) {
          constructors++;
          return Reflect.construct(target, args, newTarget);
        },
      });
      try {
        fn();
        return constructors;
      } finally {
        Intl.NumberFormat = original;
      }
    };
    formatting = {
      warmup: 1,
      samples,
      tooltipIndex: measure(buildTooltip),
      ariaModel: measure(buildAria),
      initialLoad: measure(initialLoad),
      numberConstructors: {
        tooltipIndex: count(buildTooltip),
        ariaModel: count(buildAria),
        initialLoad: count(initialLoad),
      },
    };
  }

  assert.equal(compiled.anchors.length, n);
  assert.equal(aria.items.length, n);
  const pt0 = targetAt(compiled.anchors, 0);
  const ptMid = targetAt(compiled.anchors, Math.floor(n / 2));
  assert.notEqual(pt0.dataIndex, ptMid.dataIndex);
  const lookups = Math.max(iters, 30);
  const shape = shapeFixture(n);
  const shapeScene = shape.scene();
  const shapeQuery = (scene) => hitTest(scene, shape.target.cx, shape.target.cy);
  const shapeCheck = (hit) => assertRef(hit, shape.target.ref);
  const shapeColdHit = measureRuns(() => shapeQuery(shape.scene()), warmup, iters, shapeCheck);
  shapeCheck(shapeQuery(shapeScene));
  const shapeWarmHit = measureRuns(() => shapeQuery(shapeScene), warmup, lookups, shapeCheck);
  const shapeWarmMiss = measureRuns(
    () => hitTest(shapeScene, -100, -100),
    warmup,
    lookups,
    assertMiss,
  );
  const markerlessShapeMiss = measureRuns(
    () => hitTest(compiled.scene, ptMid.x, ptMid.y),
    warmup,
    lookups,
    assertMiss,
  );

  const pointQuery = (index) => findNearestPointHit(index, ptMid.x, ptMid.y);
  const pointCheck = (hit) => assertRef(hit, ptMid);
  const anchorColdHit = measureRuns(
    () => pointQuery(createPointHitIndex(compiled.anchors)),
    warmup,
    iters,
    pointCheck,
  );
  const pointIndex = tipIndex.pointHitIndex;
  pointCheck(pointQuery(pointIndex));
  const anchorWarmHit = measureRuns(() => pointQuery(pointIndex), warmup, lookups, pointCheck);
  const anchorWarmMiss = measureRuns(
    () => findNearestPointHit(pointIndex, -100, -100),
    warmup,
    lookups,
    assertMiss,
  );
  const tooltipTiming = measureRuns(
    () => resolveTooltip(tipIndex, ptMid.x, ptMid.y, null),
    warmup,
    lookups,
    (tip) => assert.equal(tip?.text, datumText(ptMid)),
  );

  const benchChart = makeBenchChart(rawOptions);
  let toggle = 0;
  let previous = null;
  let before = benchChart.state();
  const hoverTiming = measureRuns(
    () => {
      const pt = toggle++ % 2 === 0 ? pt0 : ptMid;
      benchChart.pointer.onMove(pt.x, pt.y);
      benchChart.runSync();
      return pt;
    },
    warmup,
    iters,
    (pt) => {
      const after = benchChart.state();
      assert.equal(after.renders - before.renders, 1, 'one actual render per hover');
      assert.equal(after.entered - before.entered, 1, 'one pointerenter per changed hover');
      assert.equal(after.left - before.left, previous ? 1 : 0);
      assert.equal(datumText(after.lastEnter), datumText(pt));
      assert.equal(after.tooltip?.text, datumText(pt));
      if (previous) assert.equal(datumText(after.lastLeave), datumText(previous));
      previous = pt;
      before = after;
    },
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
    samples: { warmup, iterations: iters, lookups },
    shapeColdHit,
    shapeWarmHit,
    shapeWarmMiss,
    markerlessShapeMiss,
    anchorColdHit,
    anchorWarmHit,
    anchorWarmMiss,
    itemTooltipLookup: tooltipTiming,
    heapUsedMB: memMb,
    ...(formatting && { formatting }),
  };
}

const results = sizes.map(benchSize);
const report = {
  timestamp: new Date().toISOString(),
  node: process.version,
  platform: `${process.platform}/${process.arch}`,
  cpu: cpus()[0]?.model ?? 'unknown',
  renderer: 'headless recording adapter (no native rasterization)',
  units: 'milliseconds; process-wide heap in MiB',
  results,
};

if (jsonOut) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Ordinate benchmark (${report.node} on ${report.platform})`);
  console.log(`CPU: ${report.cpu}`);
  console.log(`Renderer: ${report.renderer}`);
  for (const r of results) {
    console.log(
      `n=${r.points} (${r.samples.warmup} warmups, ${r.samples.iterations} samples, ${r.samples.lookups} lookup samples)`,
    );
    for (const [name, value] of Object.entries(r)) {
      if (value && typeof value === 'object' && 'p50' in value) {
        console.log(`  ${name}: ${value.p50}/${value.p95} ms (p50/p95)`);
      }
    }
    console.log(`  heap: ${r.heapUsedMB} MiB; aria items: ${r.ariaItems}`);
    if (r.formatting) console.log('  formatting profile:', JSON.stringify(r.formatting));
  }
}
