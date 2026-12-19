/* global document, requestAnimationFrame, PerformanceObserver */
// Streaming stress benchmarks targeting 10,000 points/sec sustained.
// Usage: node scripts/bench-stream.mjs [--browser] [--quick] [--seconds=N] [--json]
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { Chart, createApproximateMeasurer, hitTest } from '../packages/core/dist/internal.js';
import { withBrowser } from './browser-harness.mjs';

const args = process.argv.slice(2);
const browserMode = args.includes('--browser');
const quick = args.includes('--quick');
const jsonOut = args.includes('--json');
const secondsArg = args.find((a) => a.startsWith('--seconds='));
const realtimeSeconds = secondsArg ? Number(secondsArg.slice('--seconds='.length)) : quick ? 1 : 3;
assert.ok(Number.isFinite(realtimeSeconds) && realtimeSeconds > 0, 'Invalid --seconds value');

const TARGET_PTS_PER_SEC = 10_000;
const BATCH_60HZ = 167; // 167 * 60 = 10,020 pts/sec

function stats(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const p = (q) =>
    Number(sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)].toFixed(3));
  return { p50: p(0.5), p95: p(0.95), max: p(1) };
}

function makeHeadlessChart(rawOptions) {
  let flushTask = null;
  let lastScene = null;
  let renders = 0;
  const measurer = createApproximateMeasurer();
  const host = {
    element: {},
    devicePixelRatio: 1,
    measure: () => ({ width: 800, height: 400 }),
    observeResize: () => () => {},
    bindPointer: () => () => {},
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
  const chart = new Chart('#stream-bench', rawOptions, undefined, { adapter, host, schedule });
  const runSync = () => {
    const fn = flushTask;
    flushTask = null;
    if (fn) fn();
  };
  runSync();
  return { chart, runSync, renders: () => renders };
}

function runHeadlessScenario({ name, options, makeBatch, frames, warmup, pointsPerFrame, multi }) {
  const inst = makeHeadlessChart(options);
  let seq = 0;
  const appendSamples = [];
  const commitSamples = [];
  const totalSamples = [];
  const beforeRenders = inst.renders();

  for (let f = -warmup; f < frames; f++) {
    const t0 = performance.now();
    if (multi) {
      for (const sId of multi) {
        inst.chart.append(sId, makeBatch(seq, pointsPerFrame / multi.length));
      }
    } else if (pointsPerFrame === 1) {
      for (let i = 0; i < BATCH_60HZ; i++) inst.chart.append(makeBatch(seq + i, 1));
    } else {
      inst.chart.append(makeBatch(seq, pointsPerFrame));
    }
    const t1 = performance.now();
    inst.runSync();
    const t2 = performance.now();
    seq += pointsPerFrame === 1 ? BATCH_60HZ : pointsPerFrame;
    if (f >= 0) {
      appendSamples.push(t1 - t0);
      commitSamples.push(t2 - t1);
      totalSamples.push(t2 - t0);
    }
  }
  const actualRenders = inst.renders() - beforeRenders;
  inst.chart.dispose();

  const ptsPerFrame = pointsPerFrame === 1 ? BATCH_60HZ : pointsPerFrame;
  const totalPts = ptsPerFrame * frames;
  const totalMs = totalSamples.reduce((a, b) => a + b, 0);
  const pointsPerSec = Math.round((totalPts / Math.max(0.001, totalMs)) * 1000);
  const total = stats(totalSamples);
  assert.ok(actualRenders >= frames + warmup, `${name}: expected one render per frame`);
  return {
    name,
    pointsPerFrame: ptsPerFrame,
    frames,
    appendMs: stats(appendSamples),
    commitMs: stats(commitSamples),
    totalFrameMs: total,
    achievablePointsPerSec: pointsPerSec,
    meets10kSustained: pointsPerSec >= TARGET_PTS_PER_SEC && total.p50 <= 16.67,
  };
}

function runHeadless() {
  const frames = quick ? 20 : 60;
  const warmup = quick ? 3 : 5;
  const caps = quick ? [1_000, 10_000] : [1_000, 10_000, 50_000];
  const scenarios = [];

  for (const maxPoints of caps) {
    scenarios.push(
      runHeadlessScenario({
        name: `tuple-60hz-max${maxPoints}`,
        options: {
          type: 'line',
          id: 's',
          data: [],
          axes: { x: { type: 'linear' } },
          stream: { maxPoints },
          animation: false,
        },
        makeBatch: (seq, n) =>
          Array.from({ length: n }, (_, i) => [seq + i, 50 + Math.sin((seq + i) * 0.03) * 30]),
        frames,
        warmup,
        pointsPerFrame: BATCH_60HZ,
      }),
    );
    scenarios.push(
      runHeadlessScenario({
        name: `numeric-60hz-max${maxPoints}`,
        options: {
          type: 'line',
          id: 's',
          data: [],
          stream: { maxPoints },
          animation: false,
        },
        makeBatch: (seq, n) =>
          Array.from({ length: n }, (_, i) => 50 + Math.sin((seq + i) * 0.03) * 30),
        frames,
        warmup,
        pointsPerFrame: BATCH_60HZ,
      }),
    );
    scenarios.push(
      runHeadlessScenario({
        name: `record-60hz-max${maxPoints}`,
        options: {
          type: 'line',
          id: 's',
          data: [],
          encode: { x: 'x', y: 'y' },
          axes: { x: { type: 'linear' } },
          stream: { maxPoints },
          animation: false,
        },
        makeBatch: (seq, n) =>
          Array.from({ length: n }, (_, i) => ({
            x: seq + i,
            y: 50 + Math.sin((seq + i) * 0.03) * 30,
          })),
        frames,
        warmup,
        pointsPerFrame: BATCH_60HZ,
      }),
    );
  }

  scenarios.push(
    runHeadlessScenario({
      name: 'single-point-coalesced-max10000',
      options: {
        type: 'line',
        id: 's',
        data: [],
        axes: { x: { type: 'linear' } },
        stream: { maxPoints: 10_000 },
        animation: false,
      },
      makeBatch: (seq) => [seq, 50 + Math.sin(seq * 0.03) * 30],
      frames,
      warmup,
      pointsPerFrame: 1,
    }),
  );

  scenarios.push(
    runHeadlessScenario({
      name: 'multi-series-4x42-max10000',
      options: {
        series: [0, 1, 2, 3].map((idx) => ({
          id: `s${idx}`,
          type: 'line',
          data: [],
          encode: { x: 'x', y: 'y' },
        })),
        axes: { x: { type: 'linear' } },
        stream: { maxPoints: 10_000 },
        animation: false,
      },
      makeBatch: (seq, n) =>
        Array.from({ length: n }, (_, i) => ({
          x: seq + i,
          y: 50 + Math.sin((seq + i) * 0.03) * 30,
        })),
      frames,
      warmup,
      pointsPerFrame: 42 * 4,
      multi: ['s0', 's1', 's2', 's3'],
    }),
  );

  return {
    mode: 'headless',
    timestamp: new Date().toISOString(),
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
    cpu: cpus()[0]?.model ?? 'unknown',
    targetPointsPerSec: TARGET_PTS_PER_SEC,
    units: 'ms',
    scenarios,
  };
}

async function runBrowser() {
  let out;
  await withBrowser(async ({ browser, newPage, url }) => {
    const page = await newPage(2);
    try {
      await page.goto(url);
      const result = await page.evaluate(
        async ({ seconds, targetRate, batchSize }) => {
          const { Chart: BrowserChart } = await import('/index.js');
          const host = document.querySelector('#host');
          host.style.width = '800px';
          host.style.height = '400px';
          const errors = [];
          const longTasks = [];
          const hasLongTask = PerformanceObserver.supportedEntryTypes.includes('longtask');
          const obs = hasLongTask
            ? new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) longTasks.push(entry.duration);
              })
            : null;
          obs?.observe({ type: 'longtask' });

          const chart = new BrowserChart('#host', {
            type: 'line',
            id: 'live',
            color: '#2563eb',
            data: [],
            axes: { x: { type: 'linear' }, y: { min: 0, max: 100 } },
            stream: { maxPoints: 10_000 },
            animation: false,
            tooltip: { trigger: 'item' },
          });
          chart.on('error', (e) => errors.push(e.error.message));
          await chart.flush();

          const canvas = host.querySelector('canvas');
          const ctx = canvas.getContext('2d');
          const frameMs = [];
          const appendMs = [];
          const commitMs = [];
          let seq = 0;
          let emitted = 0;
          let droppedFrames = 0;
          let prevTime = 0;
          let firstPixels = null;
          let lastPixels = null;

          // Real-time sustained 10,000 pts/sec rAF loop.
          const start = performance.now();
          const endAt = start + seconds * 1000;
          await new Promise((resolve) => {
            const step = async (now) => {
              if (prevTime > 0) {
                const dt = now - prevTime;
                frameMs.push(dt);
                if (dt > 33.3) droppedFrames++;
              }
              prevTime = now;
              const elapsedSec = (now - start) / 1000;
              const desired = Math.min(
                Math.ceil(seconds * targetRate),
                Math.max(emitted + batchSize, Math.floor(elapsedSec * targetRate)),
              );
              const count = Math.max(0, desired - emitted);
              if (count > 0) {
                const batch = Array.from({ length: count }, (_, i) => [
                  seq + i,
                  50 + Math.sin((seq + i) * 0.03) * 35,
                ]);
                const t0 = performance.now();
                chart.append(batch);
                const t1 = performance.now();
                await chart.flush();
                const t2 = performance.now();
                appendMs.push(t1 - t0);
                commitMs.push(t2 - t1);
                seq += count;
                emitted += count;
                if (!firstPixels && emitted >= batchSize * 3) {
                  firstPixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data.slice();
                }
              }
              if (now >= endAt) {
                lastPixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                resolve();
                return;
              }
              requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          });

          const wallMs = performance.now() - start;
          obs?.disconnect();
          chart.dispose();

          const nonEmpty = lastPixels.some((v, idx) => idx % 4 === 0 && v < 200);
          const changed = firstPixels && lastPixels.some((v, idx) => v !== firstPixels[idx]);
          if (errors.length) throw new Error('Browser stream errors: ' + errors.join(', '));
          if (!nonEmpty) throw new Error('Stream canvas remained empty');
          if (!changed) throw new Error('Stream canvas pixels did not change');
          return {
            wallMs,
            emittedPoints: emitted,
            achievedPointsPerSec: Math.round((emitted / wallMs) * 1000),
            frames: commitMs.length,
            droppedFrames,
            appendMs,
            commitMs,
            frameMs,
            longTasks: hasLongTask ? longTasks : null,
          };
        },
        { seconds: realtimeSeconds, targetRate: TARGET_PTS_PER_SEC, batchSize: BATCH_60HZ },
      );

      out = {
        mode: 'browser',
        timestamp: new Date().toISOString(),
        node: process.version,
        platform: `${process.platform}/${process.arch}`,
        cpu: cpus()[0]?.model ?? 'unknown',
        browser: browser.version(),
        targetPointsPerSec: TARGET_PTS_PER_SEC,
        durationSeconds: realtimeSeconds,
        emittedPoints: result.emittedPoints,
        achievedPointsPerSec: result.achievedPointsPerSec,
        frames: result.frames,
        droppedFrames: result.droppedFrames,
        appendMs: stats(result.appendMs),
        commitMs: stats(result.commitMs),
        frameIntervalMs: result.frameMs.length ? stats(result.frameMs) : null,
        longTasksCount: result.longTasks?.length ?? null,
        maxLongTaskMs: result.longTasks?.length ? Math.max(...result.longTasks) : null,
        meets10kSustained: result.achievedPointsPerSec >= TARGET_PTS_PER_SEC,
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
  console.log(`Ordinate browser streaming benchmark (${report.browser}, DPR 2)`);
  console.log(
    `  emitted ${report.emittedPoints} pts in ${(report.emittedPoints / report.achievedPointsPerSec).toFixed(2)}s -> ${report.achievedPointsPerSec.toLocaleString()} pts/sec (target ${TARGET_PTS_PER_SEC.toLocaleString()})`,
  );
  console.log(
    `  append: ${report.appendMs.p50}/${report.appendMs.p95} ms | commit: ${report.commitMs.p50}/${report.commitMs.p95} ms (p50/p95)`,
  );
  console.log(
    `  frames: ${report.frames}, dropped (>33.3ms): ${report.droppedFrames}, longTasks: ${report.longTasksCount ?? 'n/a'}`,
  );
} else {
  console.log(`Ordinate headless streaming benchmark (${report.node} on ${report.platform})`);
  console.log(`CPU: ${report.cpu}`);
  for (const s of report.scenarios) {
    console.log(
      `  ${s.name}: append ${s.appendMs.p50}/${s.appendMs.p95} ms | commit ${s.commitMs.p50}/${s.commitMs.p95} ms | total ${s.totalFrameMs.p50}/${s.totalFrameMs.p95} ms | ${s.achievablePointsPerSec.toLocaleString()} pts/sec ${s.meets10kSustained ? 'OK' : 'SLOW'}`,
    );
  }
}
