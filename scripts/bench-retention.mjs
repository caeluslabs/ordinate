/* global window, document */
// Separate input ownership from chart allocations, outside the latency benchmark.
import assert from 'node:assert/strict';
import { withBrowser } from './browser-harness.mjs';

await withBrowser(async ({ browser, newPage, url }) => {
  const page = await newPage(2);
  try {
    await page.goto(url);
    const cdp = await page.context().newCDPSession(page);
    const samples = [];
    async function sample(stage, expectCurrent = true) {
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
      const live = await page.evaluate(() => window.inputs.map((ref) => Boolean(ref.deref())));
      assert.deepEqual(
        live,
        live.map((_, i) => expectCurrent && i === live.length - 1),
        stage,
      );
      const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters');
      samples.push({
        stage,
        heap: usedSize,
        backing: backingStorageSize,
        nodes,
        jsEventListeners,
        live,
      });
    }
    await page.evaluate(async () => {
      window.Chart = (await import('/index.js')).Chart;
      window.inputs = [];
      window.makeData = (offset) => {
        const data = Array.from({ length: 1_000_000 }, (_, i) => [
          i,
          50 + 10 * Math.sin(i * 0.07) + offset,
        ]);
        window.inputs.push(new WeakRef(data));
        return data;
      };
    });
    await sample('baseline');
    await page.evaluate(() => {
      window.input = window.makeData(0);
    });
    await sample('input');
    await page.evaluate(async () => {
      window.chart = new window.Chart('#host', {
        type: 'line',
        id: 's',
        data: window.input,
        animation: false,
        axes: { x: { min: 0, max: 999999 }, y: { min: 0, max: 100 } },
        tooltip: { trigger: 'item' },
        aria: { keyboard: true },
        interaction: { hover: true, selection: 'single' },
      });
      delete window.input;
      await window.chart.flush();
    });
    await sample('mounted');
    for (let i = 1; i <= 5; i++) {
      await page.evaluate(async (offset) => {
        window.chart.update({ data: window.makeData(offset) });
        await window.chart.flush();
        if (window.chart.getOption().data[0][1] !== 50 + offset) throw new Error('stale input');
      }, i);
      await sample('replacement-' + i);
      if (i === 1) {
        await page.waitForTimeout(1000);
        await sample('idle');
      }
    }
    await page.evaluate(() => {
      window.chart.dispose();
      window.controller = new WeakRef(window.chart);
    });
    assert.equal(await page.evaluate(() => document.querySelector('#host').childElementCount), 0);
    // Holding the controller must not pin the last input or its typed columns.
    await sample('disposed-retained', false);
    assert.ok(samples.at(-1).backing < samples[0].backing + 1048576, 'retained data columns');
    await page.evaluate(() => {
      delete window.chart;
    });
    await sample('disposed', false);
    assert.equal(
      await page.evaluate(() => !!window.controller.deref()),
      false,
      'retained controller',
    );

    // Exercise immediate teardown of queued work, active animation and open disclosures.
    await page.evaluate(async () => {
      window.cycles = [];
      window.disposedCharts = [];
      for (let i = 0; i < 6; i++) {
        const host = document.createElement('div');
        host.style.cssText = 'width:600px;height:300px';
        document.body.appendChild(host);
        const chart = new window.Chart(host, {
          type: 'line',
          data: Array.from({ length: 2000 }, (_, j) => [j, j]),
          aria: { dataTable: true, keyboard: true },
        });
        if (i % 2) {
          await chart.flush();
          const details = host.querySelector('details');
          await new Promise((resolve) => {
            details.addEventListener('toggle', resolve, { once: true });
            details.open = true;
          });
          if (host.querySelectorAll('tbody tr').length !== 2000) throw new Error('missing rows');
          chart.update({ theme: 'dark' });
        }
        chart.dispose();
        chart.dispose();
        host.remove();
        window.cycles.push(new WeakRef(host));
        if (i < 2) window.disposedCharts.push(chart);
        else window.cycles.push(new WeakRef(chart));
      }
    });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())),
        ),
    );
    await sample('cycles', false);
    assert.equal(
      samples.at(-1).jsEventListeners,
      samples[0].jsEventListeners,
      'leaked event listeners',
    );
    assert.equal(
      await page.evaluate(() => window.cycles.some((ref) => ref.deref())),
      false,
      'retained controller or host',
    );
    console.log(
      JSON.stringify(
        { browser: browser.version(), units: 'bytes after forced GC', samples },
        null,
        2,
      ),
    );
  } finally {
    await page.close();
  }
});
