/* global window, document, performance, requestAnimationFrame, PerformanceObserver, DOMParser, PointerEvent, MouseEvent */
import assert from 'node:assert/strict';
import { cpus, release, totalmem } from 'node:os';
import { withBrowser } from './browser-harness.mjs';

// Opt-in so historical CI runs keep the same fixture lifetime and task boundaries.
const isolateFixture = process.argv.includes('--isolate-fixture');
const stress = process.argv.includes('--stress');
const quick = process.argv.includes('--quick');
assert.ok(!(stress && quick), 'Choose --quick or --stress, not both');
const sizes = quick ? [1000] : [1000, 10000, 100000, ...(stress ? [1000000] : [])];
const samples = quick ? 3 : 5;
const warmup = 1;
const results = [];
await withBrowser(async ({ browser, newPage, url }) => {
  for (const points of sizes) {
    const page = await newPage(2);
    try {
      await page.goto(url);
      await page.evaluate(async () => {
        const { Chart } = await import('/index.js');
        window.Chart = Chart;
        await document.fonts.ready;
      });
      const cdp = await page.context().newCDPSession(page);
      const heap = async () => {
        await cdp.send('HeapProfiler.collectGarbage');
        return cdp.send('Runtime.getHeapUsage');
      };
      const heapBefore = await heap();
      const runs = [];
      const fixture = { n: points, isolate: isolateFixture };
      for (let i = -warmup; i < samples; i++) {
        const run = await page.evaluate(async ({ n, isolate }) => {
          const check = (ok, message) => {
            if (!ok) throw new Error(message);
          };
          const host = document.querySelector('#host');
          host.style.width = '800px';
          host.style.height = '400px';
          const makeData = (offset) =>
            Array.from({ length: n }, (_, i) => [
              i,
              i === 0 ? 20 : i === n - 1 ? 80 : 50 + Math.sin(i * 0.07) * 10 + offset,
            ]);
          let data = makeData(0);
          let replacement = makeData(5);
          let chart;
          let revision = 0;
          const enters = [];
          const clicks = [];
          const errors = [];
          const longTasks = [];
          const supported = PerformanceObserver.supportedEntryTypes.includes('longtask');
          const observer = supported
            ? new PerformanceObserver((list) => {
                longTasks.push(...list.getEntries().map((entry) => entry.duration));
              })
            : null;
          const nextFrame = () =>
            new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          // End the task that created both input arrays before observing chart work.
          if (isolate) await nextFrame();
          observer?.observe({ type: 'longtask' });
          const canvas = () => host.querySelector('canvas');
          let previous;
          const stages = {};
          const measure = async (name, action, validate = () => {}) => {
            const before = revision;
            const start = performance.now();
            action();
            const syncMs = performance.now() - start;
            await chart.flush();
            const commitMs = performance.now() - start;
            await nextFrame();
            const frameOpportunityMs = performance.now() - start;
            const c = canvas();
            const readStart = performance.now();
            const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            const readbackMs = performance.now() - readStart;
            check(revision > before, name + ': no new rendered revision');
            check(errors.length === 0, name + ': chart error ' + errors.join(', '));
            check(
              pixels.some((value, index) => index % 4 === 0 && value < 200),
              name + ': empty canvas',
            );
            if (previous) {
              check(
                pixels.length !== previous.length ||
                  pixels.some((v, index) => v !== previous[index]),
                name + ': no pixel change',
              );
            }
            previous = pixels;
            validate();
            stages[name] = { syncMs, commitMs, frameOpportunityMs, readbackMs };
          };
          try {
            await measure('initial', () => {
              chart = new window.Chart('#host', {
                type: 'line',
                id: 's',
                color: '#2563eb',
                data,
                animation: false,
                locale: 'en-US',
                axes: { x: { min: 0, max: n - 1 }, y: { min: 0, max: 100 } },
                tooltip: { trigger: 'item' },
                aria: { keyboard: true },
                interaction: { hover: true, selection: 'single' },
                states: {
                  hover: { stroke: '#f97316', strokeWidth: 4 },
                  selected: { stroke: '#dc2626', strokeWidth: 4 },
                },
              });
              window.benchChart = chart;
              chart.on('rendered', (event) => {
                revision = event.revision;
              });
              chart.on('pointerenter', (event) => enters.push(event.dataIndex));
              chart.on('click', (event) => clicks.push(event.dataIndex));
              chart.on('error', (event) => errors.push(event.error.message));
            });
            check(canvas().width === 1600 && canvas().height === 800, 'wrong initial DPR');
            // Geometry lookup is deliberately outside all measured stages.
            const xml = new DOMParser().parseFromString(await chart.export('svg'), 'image/svg+xml');
            const path = xml.querySelector('path[stroke="#2563eb"]');
            const coords = path
              .getAttribute('d')
              .match(/-?[\d.]+/g)
              .map(Number);
            const first = coords.slice(0, 2);
            const last = coords.slice(-2);
            const dispatch = (type, point) => {
              const box = host.getBoundingClientRect();
              const init = {
                bubbles: true,
                clientX: box.x + point[0],
                clientY: box.y + point[1],
              };
              host.dispatchEvent(
                type === 'click'
                  ? new MouseEvent(type, init)
                  : new PointerEvent(type, { ...init, pointerType: 'mouse', isPrimary: true }),
              );
            };
            await measure(
              'hover',
              () => dispatch('pointermove', first),
              () => {
                check(enters.at(-1) === 0, 'hover did not hit datum 0');
                check(host.querySelector('[aria-hidden="true"]') !== null, 'tooltip DOM missing');
              },
            );
            await measure(
              'selection',
              () => dispatch('click', last),
              () => {
                check(clicks.at(-1) === n - 1, 'selection did not hit final datum');
              },
            );
            await measure(
              'resize',
              () => {
                host.style.width = '840px';
                host.style.height = '420px';
                chart.resize();
              },
              () =>
                check(canvas().width === 1680 && canvas().height === 840, 'resize backing size'),
            );
            await measure('replacement', () => chart.update({ data: replacement }));
            await measure('theme', () => chart.update({ theme: 'dark' }));
            await nextFrame();
            longTasks.push(...(observer?.takeRecords() ?? []).map((entry) => entry.duration));
            // Listeners on the mounted chart share this scope with the benchmark
            // callbacks. Drop both local inputs and the final readback after validation.
            if (isolate) {
              data = null;
              replacement = null;
              previous = null;
            }
            return { stages, longTasks: supported ? longTasks : null };
          } finally {
            observer?.disconnect();
          }
        }, fixture);
        if (i >= 0) runs.push(run);
        // Keep the last sample alive for an independent, post-GC heap measurement.
        if (i < samples - 1) {
          await page.evaluate(() => {
            window.benchChart.dispose();
            delete window.benchChart;
          });
        }
      }
      const heapLoaded = await heap();
      await page.evaluate(() => {
        window.benchChart.dispose();
        delete window.benchChart;
        if (document.querySelector('#host').children.length !== 0) {
          throw new Error('dispose left chart-owned DOM');
        }
      });
      const heapDisposed = await heap();
      const percentile = (values, p) => {
        const sorted = values.toSorted((a, b) => a - b);
        return Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(3));
      };
      const stages = Object.fromEntries(
        Object.keys(runs[0].stages).map((stage) => [
          stage,
          Object.fromEntries(
            Object.keys(runs[0].stages[stage]).map((metric) => {
              const values = runs.map((run) => run.stages[stage][metric]);
              return [metric, { p50: percentile(values, 0.5), p95: percentile(values, 0.95) }];
            }),
          ),
        ]),
      );
      results.push({
        points,
        warmup,
        samples,
        stages,
        longTasks: runs.map((run) => run.longTasks),
        heapBytes: {
          before: heapBefore.usedSize,
          loaded: heapLoaded.usedSize,
          disposed: heapDisposed.usedSize,
        },
        backingBytes: {
          before: heapBefore.backingStorageSize,
          loaded: heapLoaded.backingStorageSize,
          disposed: heapDisposed.backingStorageSize,
        },
      });
    } finally {
      await page.close();
    }
  }
  console.log(
    JSON.stringify(
      {
        ...(isolateFixture && { isolatedFixture: true }),
        timestamp: new Date().toISOString(),
        node: process.version,
        platform: process.platform + '/' + process.arch,
        os: release(),
        cpu: cpus()[0]?.model,
        memoryBytes: totalmem(),
        browser: browser.version(),
        viewport: '1000x700; host 800x400 -> 840x420; DPR 2',
        units:
          'ms; frameOpportunityMs is double-rAF proxy, not presentation timestamp; heap bytes after GC',
        results,
      },
      null,
      2,
    ),
  );
});
