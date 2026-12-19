/* global window, document, performance */
// Streaming memory and disposal audit simulating 30 minutes at 10,000 points/sec (18,000,000 points).
// Usage: node scripts/bench-stream-memory.mjs [--quick] [--realtime-seconds=N]
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { withBrowser } from './browser-harness.mjs';

const args = process.argv.slice(2);
const quick = args.includes('--quick');
const rtArg = args.find((a) => a.startsWith('--realtime-seconds='));
const realtimeSeconds = rtArg ? Number(rtArg.slice('--realtime-seconds='.length)) : 0;
assert.ok(Number.isFinite(realtimeSeconds) && realtimeSeconds >= 0, 'Invalid --realtime-seconds');

const TOTAL_POINTS = quick ? 600_000 : 18_000_000; // 18M = 30 min * 60 s * 10,000 pts/sec
const BATCH_SIZE = 10_000;
const MAX_POINTS = 10_000;
const TOTAL_BATCHES = TOTAL_POINTS / BATCH_SIZE;
const MAX_HEAP_DRIFT_BYTES = 2 * 1024 * 1024;
const MAX_BACKING_DRIFT_BYTES = 1 * 1024 * 1024;

await withBrowser(async ({ browser, newPage, url }) => {
  const page = await newPage(2);
  try {
    await page.goto(url);
    const cdp = await page.context().newCDPSession(page);

    async function sample(stage) {
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
      const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters');
      return { stage, heap: usedSize, backing: backingStorageSize, nodes, jsEventListeners };
    }

    await page.evaluate(async () => {
      window.Chart = (await import('/index.js')).Chart;
      await document.fonts.ready;
    });

    const baseline = await sample('baseline');

    // Phase 1: Accelerated 30-minute equivalent soak with shifting time labels (stresses TextMeasurer cache bounds)
    await page.evaluate(
      async ({ maxPoints, batchSize }) => {
        const host = document.querySelector('#host');
        host.style.width = '800px';
        host.style.height = '400px';
        window.t0 = Date.UTC(2026, 0, 1, 0, 0, 0);
        window.soakChart = new window.Chart('#host', {
          type: 'line',
          id: 'soak',
          data: [],
          axes: { x: { type: 'time' }, y: { min: 0, max: 100 } },
          stream: { maxPoints },
          animation: false,
        });
        window.soakSeq = 0;
        const fill = Array.from({ length: batchSize }, (_, i) => [
          window.t0 + i * 100,
          50 + Math.sin(i * 0.03) * 35,
        ]);
        window.soakChart.append(fill);
        window.soakSeq += batchSize;
        await window.soakChart.flush();
      },
      { maxPoints: MAX_POINTS, batchSize: BATCH_SIZE },
    );

    const warmupSample = await sample('post-fill-warmup');
    const checkpoints = [warmupSample];
    const marks = new Set([
      Math.round(TOTAL_BATCHES * 0.2),
      Math.round(TOTAL_BATCHES * 0.4),
      Math.round(TOTAL_BATCHES * 0.6),
      Math.round(TOTAL_BATCHES * 0.8),
      TOTAL_BATCHES,
    ]);

    const chunkSize = 50;
    for (let b = 1; b < TOTAL_BATCHES;) {
      const nextStop = Math.min(TOTAL_BATCHES, b + chunkSize);
      const count = nextStop - b;
      await page.evaluate(
        async ({ count, batchSize }) => {
          for (let c = 0; c < count; c++) {
            const startSeq = window.soakSeq;
            const batch = new Array(batchSize);
            for (let i = 0; i < batchSize; i++) {
              const s = startSeq + i;
              batch[i] = [window.t0 + s * 100, 50 + Math.sin(s * 0.03) * 35];
            }
            window.soakChart.append(batch);
            window.soakSeq += batchSize;
          }
          await window.soakChart.flush();
        },
        { count, batchSize: BATCH_SIZE },
      );
      b = nextStop;
      const hitMark = [...marks].find((m) => b >= m);
      if (hitMark !== undefined) {
        marks.delete(hitMark);
        const pct = Math.round((b / TOTAL_BATCHES) * 100);
        checkpoints.push(await sample(`soak-${pct}pct-${b * BATCH_SIZE}`));
      }
    }

    // Optional real-time soak tail
    const realtime = [];
    for (let elapsed = 0; elapsed < realtimeSeconds; elapsed += 60) {
      const seconds = Math.min(60, realtimeSeconds - elapsed);
      const stats = await page.evaluate(async (secs) => {
        const intervals = [];
        const first = window.soakSeq;
        const start = performance.now();
        const endAt = performance.now() + secs * 1000;
        let last = performance.now();
        while (performance.now() < endAt) {
          await new Promise((r) => window.requestAnimationFrame(r));
          const now = performance.now();
          intervals.push(now - last);
          const n = Math.max(
            1,
            Math.min(1000, Math.round((now - start) * 10) - (window.soakSeq - first)),
          );
          last = now;
          const batch = Array.from({ length: n }, (_, i) => [
            window.t0 + (window.soakSeq + i) * 100,
            50 + Math.sin((window.soakSeq + i) * 0.03) * 35,
          ]);
          window.soakSeq += n;
          window.soakChart.append(batch);
          await window.soakChart.flush();
        }
        const durationMs = performance.now() - start;
        intervals.sort((a, b) => a - b);
        return {
          durationMs,
          points: window.soakSeq - first,
          frames: intervals.length,
          p95IntervalMs: intervals[Math.ceil(intervals.length * 0.95) - 1],
          over25Ms: intervals.filter((ms) => ms > 25).length,
          maxIntervalMs: intervals.at(-1),
        };
      }, seconds);
      realtime.push(stats);
      const checkpoint = await sample(`realtime-${elapsed + seconds}s`);
      checkpoints.push(checkpoint);
      console.error(JSON.stringify({ ...stats, ...checkpoint }));
    }

    const finalSoak = checkpoints.at(-1);
    const heapDrift = finalSoak.heap - warmupSample.heap;
    const backingDrift = finalSoak.backing - warmupSample.backing;
    const nodeDrift = finalSoak.nodes - warmupSample.nodes;
    const listenerDrift = finalSoak.jsEventListeners - warmupSample.jsEventListeners;

    // Dispose soak chart while holding controller reference
    await page.evaluate(() => {
      window.soakChart.dispose();
      window.soakControllerRef = new WeakRef(window.soakChart);
    });
    assert.equal(await page.evaluate(() => document.querySelector('#host').childElementCount), 0);
    const soakDisposedRetained = await sample('soak-disposed-retained');
    await page.evaluate(() => {
      delete window.soakChart;
    });
    const soakDisposed = await sample('soak-disposed');
    assert.equal(
      await page.evaluate(() => Boolean(window.soakControllerRef.deref())),
      false,
      'soak controller was retained after dispose',
    );

    // Phase 2: Keyed record WeakRef eviction + multi-configuration lifecycle & disposal audit
    // WeakRef targets survive the job that creates or dereferences them. Let
    // pending browser work settle before forcing GC, as in the lifecycle audit.
    const settle = () =>
      page.evaluate(
        () =>
          new Promise((done) =>
            window.requestAnimationFrame(() => window.requestAnimationFrame(done)),
          ),
      );
    const phase2Base = await sample('phase2-baseline');
    const evictionCheck = await page.evaluate(async () => {
      const host = document.createElement('div');
      host.style.cssText = 'width:600px;height:300px';
      document.body.appendChild(host);
      const evictedRefs = [];
      const chart = new window.Chart(host, {
        type: 'line',
        id: 'k',
        dataKey: 'id',
        encode: { x: 'x', y: 'y' },
        data: [],
        axes: { x: { type: 'linear' } },
        stream: { maxPoints: 100 },
        animation: false,
      });
      for (let b = 0; b < 5; b++) {
        const batch = Array.from({ length: 100 }, (_, i) => {
          const obj = { id: `k-${b}-${i}`, x: b * 100 + i, y: i };
          evictedRefs.push(new WeakRef(obj));
          return obj;
        });
        chart.append(batch);
        await chart.flush();
      }
      window.evictedRefs = evictedRefs;
      window.evictionChart = chart;
      window.evictionHost = host;
      return evictedRefs.length;
    });
    assert.equal(evictionCheck, 500);
    await settle();
    await cdp.send('HeapProfiler.collectGarbage');
    const retainedEvicted = await page.evaluate(() => {
      const live = window.evictedRefs.map((ref) => !!ref.deref());
      return {
        expired: live.slice(0, 400).filter(Boolean).length,
        active: live.slice(400).filter(Boolean).length,
      };
    });
    assert.deepEqual(retainedEvicted, { expired: 0, active: 100 });
    await page.evaluate(() => {
      window.evictionChart.dispose();
      window.evictionHost.remove();
      delete window.evictionChart;
      delete window.evictionHost;
    });
    await settle();
    await cdp.send('HeapProfiler.collectGarbage');
    const retainedAfterDispose = await page.evaluate(
      () => window.evictedRefs.filter((ref) => ref.deref()).length,
    );
    assert.equal(retainedAfterDispose, 0, 'Keyed records retained after disposal');

    // Lifecycle cycles across numeric, tuple, keyed record, zoom, tooltip+a11y, un-flushed append, double-dispose
    await page.evaluate(async () => {
      window.cycleRefs = [];
      window.retainedControllers = [];
      const configs = [
        { type: 'line', data: [1, 2, 3], stream: { maxPoints: 50 } },
        {
          type: 'line',
          data: [
            [0, 1],
            [1, 2],
          ],
          axes: { x: { type: 'linear' } },
          stream: { maxPoints: 50 },
        },
        {
          type: 'line',
          dataKey: 'id',
          encode: { x: 'x', y: 'y' },
          data: [{ id: 1, x: 0, y: 1 }],
          axes: { x: { type: 'linear' } },
          stream: { maxPoints: 50 },
        },
        {
          type: 'line',
          data: [
            [0, 1],
            [1, 2],
          ],
          axes: { x: { min: 0, max: 10 }, y: { min: 0, max: 10 } },
          zoom: true,
          stream: { maxPoints: 50 },
        },
        {
          type: 'line',
          data: [1, 2, 3],
          tooltip: { trigger: 'item' },
          aria: { keyboard: true, dataTable: true },
          stream: { maxPoints: 50 },
        },
      ];
      for (let i = 0; i < configs.length; i++) {
        const host = document.createElement('div');
        host.style.cssText = 'width:600px;height:300px';
        document.body.appendChild(host);
        const chart = new window.Chart(host, configs[i]);
        if (i === 1)
          chart.append([2, 3]); // intentionally un-flushed pending append
        else await chart.flush();
        if (i === 2) chart.append({ id: 2, x: 1, y: 2 });
        chart.dispose();
        chart.dispose(); // idempotent double dispose
        let threwDisposed = false;
        try {
          chart.append(i === 2 ? { id: 3, x: 2, y: 3 } : i === 1 || i === 3 ? [3, 4] : 4);
        } catch (err) {
          threwDisposed = err?.code === 'disposed';
        }
        if (!threwDisposed)
          throw new Error(`config ${i}: append after dispose did not throw disposed`);
        host.remove();
        window.cycleRefs.push(new WeakRef(host));
        if (i === 0) window.retainedControllers.push(chart);
        else window.cycleRefs.push(new WeakRef(chart));
      }
    });
    await settle();
    const phase2Done = await sample('phase2-done');
    const retainedCycleObjects = await page.evaluate(
      () => window.cycleRefs.filter((ref) => ref.deref()).length,
    );

    assert.ok(
      heapDrift < MAX_HEAP_DRIFT_BYTES,
      `Soak heap drift exceeded 2 MiB: ${(heapDrift / 1048576).toFixed(2)} MiB`,
    );
    assert.ok(
      backingDrift < MAX_BACKING_DRIFT_BYTES,
      `Soak backing storage drift exceeded 1 MiB: ${(backingDrift / 1048576).toFixed(2)} MiB`,
    );
    assert.equal(nodeDrift, 0, `DOM node drift during soak: ${nodeDrift}`);
    assert.equal(listenerDrift, 0, `Event listener drift during soak: ${listenerDrift}`);
    assert.ok(
      soakDisposedRetained.backing < baseline.backing + MAX_BACKING_DRIFT_BYTES,
      'Backing storage retained while holding disposed soak controller',
    );
    assert.equal(
      phase2Done.jsEventListeners,
      phase2Base.jsEventListeners,
      'Leaked event listeners in Phase 2 lifecycle cycles',
    );
    assert.equal(
      retainedCycleObjects,
      0,
      `Retained cycle hosts/controllers: ${retainedCycleObjects}`,
    );

    console.log(
      JSON.stringify(
        {
          browser: browser.version(),
          node: process.version,
          platform: `${process.platform}/${process.arch}`,
          cpu: cpus()[0]?.model ?? 'unknown',
          totalPointsStreamed: TOTAL_POINTS + realtime.reduce((sum, r) => sum + r.points, 0),
          realtime,
          equivalentMinutesAt10kPtsSec: Number((TOTAL_POINTS / 10_000 / 60).toFixed(1)),
          maxPoints: MAX_POINTS,
          realtimeSeconds,
          units: 'bytes after forced GC',
          drift: {
            heapBytes: heapDrift,
            backingBytes: backingDrift,
            domNodes: nodeDrift,
            jsEventListeners: listenerDrift,
          },
          retainedEvictedRecords: retainedEvicted.expired,
          retainedAfterDispose,
          retainedCycleObjects,
          samples: [
            baseline,
            ...checkpoints,
            soakDisposedRetained,
            soakDisposed,
            phase2Base,
            phase2Done,
          ],
        },
        null,
        2,
      ),
    );
  } finally {
    await page.close();
  }
});
