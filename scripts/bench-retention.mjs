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
    async function sample(stage) {
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
      const live = await page.evaluate(() => window.inputs.map((ref) => Boolean(ref.deref())));
      samples.push({ stage, heap: usedSize, backing: backingStorageSize, live });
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
      delete window.chart;
    });
    assert.equal(await page.evaluate(() => document.querySelector('#host').childElementCount), 0);
    await sample('disposed');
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
