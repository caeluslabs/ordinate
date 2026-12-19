/* global document, requestAnimationFrame, PerformanceObserver, WheelEvent, PointerEvent */
// Zoom and pan performance benchmarks targeting 60 FPS where feasible.
// Usage: node scripts/bench-zoom.mjs [--browser] [--quick] [--json]
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { Chart, createApproximateMeasurer, hitTest } from '../packages/core/dist/internal.js';
import { withBrowser } from './browser-harness.mjs';

const args = process.argv.slice(2);
const browserMode = args.includes('--browser');
const quick = args.includes('--quick');
const jsonOut = args.includes('--json');

function stats(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const p = (q) =>
    Number(sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)].toFixed(3));
  const p50 = p(0.5);
  return {
    p50,
    p95: p(0.95),
    fps: p50 > 0 ? Number((1000 / p50).toFixed(1)) : 0,
    meets60Fps: p50 <= 16.67,
  };
}

function makeHeadlessChart(rawOptions) {
  let flushTask = null;
  let frameCb = null;
  let moveZoom = null;
  let pointer = null;
  let lastScene = null;
  let renders = 0;
  const measurer = createApproximateMeasurer();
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
    bindZoom(_zoom, _inside, move) {
      moveZoom = move;
      return () => {
        moveZoom = null;
      };
    },
    requestFrame(cb) {
      frameCb = cb;
      return () => {
        if (frameCb === cb) frameCb = null;
      };
    },
  };
  const adapter = {
    measurer,
    mount() {},
    render(scene) {
      lastScene = scene;
      renders++;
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
  const chart = new Chart('#zoom-bench', rawOptions, undefined, { adapter, host, schedule });
  const runFrame = () => {
    const raf = frameCb;
    frameCb = null;
    if (raf) raf(performance.now());
    const fn = flushTask;
    flushTask = null;
    if (fn) fn();
  };
  runFrame();
  return {
    chart,
    moveZoom: () => moveZoom,
    pointer: () => pointer,
    runFrame,
    renders: () => renders,
  };
}

function runHeadlessWorkload({ name, options, xMin, xMax, yMin, yMax, hasYZoom }) {
  const inst = makeHeadlessChart(options);
  const zoomSteps = quick ? 15 : 30;
  const panFrames = quick ? 20 : 60;
  const spanX = xMax - xMin;
  const spanY = yMax - yMin;

  // 1. Wheel zoom-in cascade (1x -> ~1000x)
  const factor = 0.001 ** (1 / zoomSteps);
  const zoomTimes = [];
  for (let i = 0; i < zoomSteps; i++) {
    const t0 = performance.now();
    inst.moveZoom()({ factor, x: 400, y: 200 });
    inst.runFrame();
    zoomTimes.push(performance.now() - t0);
  }

  // 2. Continuous pan sweep at 10x zoom
  const winW = spanX * 0.1;
  inst.chart.setZoom(
    hasYZoom
      ? { x: [xMin, xMin + winW], y: [yMin, yMin + spanY * 0.5] }
      : { x: [xMin, xMin + winW] },
  );
  inst.runFrame();
  const panTimes = [];
  for (let i = 0; i < panFrames; i++) {
    const t0 = performance.now();
    inst.moveZoom()({ factor: 1, dx: -12, dy: hasYZoom ? (i % 2 === 0 ? -4 : 4) : 0 });
    inst.runFrame();
    panTimes.push(performance.now() - t0);
  }

  // 3. Deep 100,000x zoom pan + hover hit-testing
  const deepW = spanX / 100_000;
  const midX = xMin + spanX * 0.5;
  inst.chart.setZoom(
    hasYZoom
      ? { x: [midX - deepW / 2, midX + deepW / 2], y: [yMin, yMax] }
      : { x: [midX - deepW / 2, midX + deepW / 2] },
  );
  inst.runFrame();
  const deepPanTimes = [];
  const hoverTimes = [];
  for (let i = 0; i < (quick ? 10 : 20); i++) {
    const t0 = performance.now();
    inst.moveZoom()({ factor: 1, dx: -8, dy: 0 });
    inst.runFrame();
    deepPanTimes.push(performance.now() - t0);

    const h0 = performance.now();
    inst.pointer().onMove(400 + (i % 5), 200);
    hoverTimes.push(performance.now() - h0);
  }

  // 4. Coalescing check: 10 gesture events in one frame render exactly once
  const beforeCoalesce = inst.renders();
  for (let i = 0; i < 10; i++) inst.moveZoom()({ factor: 1, dx: -2, dy: 0 });
  inst.runFrame();
  assert.equal(
    inst.renders() - beforeCoalesce,
    1,
    `${name}: expected 1 render for 10 coalesced events`,
  );

  // 5. setZoom / resetZoom round-trip
  const rt0 = performance.now();
  inst.chart.setZoom({ x: [xMin + spanX * 0.2, xMin + spanX * 0.6] });
  inst.runFrame();
  inst.chart.resetZoom();
  inst.runFrame();
  const roundTripMs = Number((performance.now() - rt0).toFixed(3));

  inst.chart.dispose();
  return {
    name,
    zoomCascade: stats(zoomTimes),
    panSweep10x: stats(panTimes),
    deepPan100kx: stats(deepPanTimes),
    deepHoverMs: stats(hoverTimes),
    roundTripMs,
    coalesced10To1: true,
  };
}

function runHeadless() {
  const workloads = [];
  const lineSizes = quick ? [10_000, 100_000] : [10_000, 100_000, 1_000_000];
  for (const n of lineSizes) {
    workloads.push(
      runHeadlessWorkload({
        name: `line-linear-${n}`,
        options: {
          type: 'line',
          id: 's',
          data: Array.from({ length: n }, (_, i) => [i, 50 + Math.sin(i * 0.05) * 35]),
          axes: { x: { min: 0, max: n - 1 }, y: { min: 0, max: 100 } },
          zoom: true,
          animation: false,
        },
        xMin: 0,
        xMax: n - 1,
        yMin: 0,
        yMax: 100,
        hasYZoom: false,
      }),
    );
  }

  const t0 = Date.UTC(2026, 0, 1, 0, 0, 0);
  const timeN = quick ? 10_000 : 100_000;
  workloads.push(
    runHeadlessWorkload({
      name: `line-time-${timeN}`,
      options: {
        type: 'line',
        id: 't',
        data: Array.from({ length: timeN }, (_, i) => [
          new Date(t0 + i * 1000),
          50 + Math.sin(i * 0.05) * 35,
        ]),
        axes: { y: { min: 0, max: 100 } },
        zoom: true,
        animation: false,
      },
      xMin: t0,
      xMax: t0 + (timeN - 1) * 1000,
      yMin: 0,
      yMax: 100,
      hasYZoom: false,
    }),
  );

  const scatterSizes = quick ? [10_000] : [10_000, 50_000];
  for (const n of scatterSizes) {
    workloads.push(
      runHeadlessWorkload({
        name: `scatter-xy-${n}`,
        options: {
          type: 'scatter',
          id: 'sc',
          data: Array.from({ length: n }, (_, i) => [i, 50 + Math.sin(i * 0.13) * 40]),
          axes: { x: { min: 0, max: n - 1 }, y: { min: 0, max: 100 } },
          zoom: { axes: ['x', 'y'] },
          animation: false,
        },
        xMin: 0,
        xMax: n - 1,
        yMin: 0,
        yMax: 100,
        hasYZoom: true,
      }),
    );
  }

  return {
    mode: 'headless',
    timestamp: new Date().toISOString(),
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
    cpu: cpus()[0]?.model ?? 'unknown',
    units: 'ms',
    workloads,
  };
}

async function runBrowser() {
  let out;
  await withBrowser(async ({ browser, newPage, url }) => {
    const page = await newPage(2);
    try {
      await page.goto(url);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('HeapProfiler.collectGarbage');
      const listenersBefore = (await cdp.send('Memory.getDOMCounters')).jsEventListeners;
      const workloads = await page.evaluate(
        async ({ isQuick }) => {
          const { Chart: BrowserChart } = await import('/index.js');
          const host = document.querySelector('#host');
          host.style.width = '800px';
          host.style.height = '400px';
          const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
          const statsOf = (values) => {
            const s = values.toSorted((a, b) => a - b);
            const p = (q) =>
              Number(s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)].toFixed(3));
            const p50 = p(0.5);
            return {
              p50,
              p95: p(0.95),
              fps: p50 > 0 ? Number((1000 / p50).toFixed(1)) : 0,
              meets60Fps: p50 <= 16.67,
            };
          };

          const specs = isQuick
            ? [{ name: 'line-linear-10000', type: 'line', n: 10_000, axes: ['x'] }]
            : [
                { name: 'line-linear-100000', type: 'line', n: 100_000, axes: ['x'] },
                { name: 'scatter-xy-10000', type: 'scatter', n: 10_000, axes: ['x', 'y'] },
              ];

          const out = [];
          for (const spec of specs) {
            const longTasks = [];
            const hasLT = PerformanceObserver.supportedEntryTypes.includes('longtask');
            const obs = hasLT
              ? new PerformanceObserver((list) => {
                  for (const entry of list.getEntries()) longTasks.push(entry.duration);
                })
              : null;
            obs?.observe({ type: 'longtask' });

            const chart = new BrowserChart('#host', {
              type: spec.type,
              id: 'b',
              color: '#2563eb',
              data: Array.from({ length: spec.n }, (_, i) => [i, 50 + Math.sin(i * 0.05) * 35]),
              axes: { x: { min: 0, max: spec.n - 1 }, y: { min: 0, max: 100 } },
              zoom: { axes: spec.axes },
              animation: false,
            });
            await chart.flush();
            await nextFrame();

            const canvas = host.querySelector('canvas');
            const ctx = canvas.getContext('2d');
            const rect = host.getBoundingClientRect();
            const pxBefore = ctx.getImageData(0, 0, canvas.width, canvas.height).data.slice();

            // Real WheelEvent zoom cascade
            const zoomTimes = [];
            const wheelSteps = isQuick ? 10 : 20;
            for (let i = 0; i < wheelSteps; i++) {
              const t0 = performance.now();
              host.dispatchEvent(
                new WheelEvent('wheel', {
                  bubbles: true,
                  cancelable: true,
                  clientX: rect.left + rect.width / 2,
                  clientY: rect.top + rect.height / 2,
                  deltaY: -120,
                }),
              );
              await chart.flush();
              zoomTimes.push(performance.now() - t0);
            }
            const pxAfter = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            const zoomChanged = pxAfter.some((v, idx) => v !== pxBefore[idx]);
            if (!zoomChanged) throw new Error(`${spec.name}: wheel zoom did not change pixels`);

            // Real PointerEvent drag pan sweep
            const panTimes = [];
            const panSteps = isQuick ? 10 : 25;
            host.dispatchEvent(
              new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                isPrimary: true,
                pointerId: 1,
                clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2,
              }),
            );
            for (let i = 1; i <= panSteps; i++) {
              const t0 = performance.now();
              host.dispatchEvent(
                new PointerEvent('pointermove', {
                  bubbles: true,
                  pointerId: 1,
                  clientX: rect.left + rect.width / 2 - i * 8,
                  clientY: rect.top + rect.height / 2,
                }),
              );
              await chart.flush();
              panTimes.push(performance.now() - t0);
            }
            host.dispatchEvent(
              new PointerEvent('pointerup', {
                bubbles: true,
                pointerId: 1,
                clientX: rect.left + rect.width / 2 - panSteps * 8,
                clientY: rect.top + rect.height / 2,
              }),
            );

            obs?.disconnect();
            chart.dispose();
            out.push({
              name: spec.name,
              wheelZoom: statsOf(zoomTimes),
              dragPan: statsOf(panTimes),
              longTasksCount: hasLT ? longTasks.length : null,
            });
          }
          return out;
        },
        { isQuick: quick },
      );
      await cdp.send('HeapProfiler.collectGarbage');
      const listenersAfter = (await cdp.send('Memory.getDOMCounters')).jsEventListeners;
      assert.equal(
        listenersAfter,
        listenersBefore,
        'Leaked event listeners after browser zoom benchmark',
      );

      out = {
        mode: 'browser',
        timestamp: new Date().toISOString(),
        node: process.version,
        platform: `${process.platform}/${process.arch}`,
        cpu: cpus()[0]?.model ?? 'unknown',
        browser: browser.version(),
        listenersLeaked: listenersAfter - listenersBefore,
        units: 'ms',
        workloads,
      };
    } finally {
      await page.close();
    }
  });
  return out;
}

const report = browserMode ? await runBrowser() : runHeadless();

if (jsonOut) {
  console.log(JSON.stringify(report, null, 2));
} else if (browserMode) {
  console.log(`Ordinate browser zoom/pan benchmark (${report.browser}, DPR 2)`);
  for (const w of report.workloads) {
    console.log(
      `  ${w.name}: wheel ${w.wheelZoom.p50}/${w.wheelZoom.p95} ms (${w.wheelZoom.fps} FPS) | pan ${w.dragPan.p50}/${w.dragPan.p95} ms (${w.dragPan.fps} FPS) | longTasks: ${w.longTasksCount ?? 'n/a'}`,
    );
  }
  console.log(`  listeners leaked: ${report.listenersLeaked}`);
} else {
  console.log(`Ordinate headless zoom/pan benchmark (${report.node} on ${report.platform})`);
  console.log(`CPU: ${report.cpu}`);
  for (const w of report.workloads) {
    console.log(
      `  ${w.name}: zoom ${w.zoomCascade.p50}/${w.zoomCascade.p95} ms (${w.zoomCascade.fps} FPS) | pan10x ${w.panSweep10x.p50}/${w.panSweep10x.p95} ms (${w.panSweep10x.fps} FPS) | deepPan ${w.deepPan100kx.p50}/${w.deepPan100kx.p95} ms (${w.deepPan100kx.fps} FPS) | hover ${w.deepHoverMs.p50} ms`,
    );
  }
}
