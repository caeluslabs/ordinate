/* global window, document, performance */
// Real Chromium CPU, retained JS heap and DOM coverage profile (#56).
// pnpm build && pnpm exec playwright install --with-deps --only-shell chromium
// node scripts/bench-optional.mjs
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { resolve, sep } from 'node:path';
import { chromium } from '@playwright/test';

const dist = resolve('packages/core/dist');
const server = createServer(async (req, res) => {
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><div id="host" style="width:800px;height:400px"></div>');
    return;
  }
  const file = resolve(dist, '.' + req.url);
  if (!file.startsWith(dist + sep)) {
    res.writeHead(404).end();
    return;
  }
  try {
    res.setHeader('Content-Type', 'text/javascript');
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const browser = await chromium.launch({ headless: true });
const results = [];
try {
  for (const points of [10_000, 100_000]) {
    for (const mode of ['off', 'tooltip', 'aria', 'both', 'table']) {
      const page = await browser.newPage();
      try {
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.evaluate(async () => {
          const { Chart } = await import('/internal.js');
          window.Chart = Chart;
        });
        const cdp = await page.context().newCDPSession(page);
        const snapshot = async () => {
          await cdp.send('HeapProfiler.collectGarbage');
          const heap = await cdp.send('Runtime.getHeapUsage');
          const dom = await cdp.send('Memory.getDOMCounters');
          const host = await page.evaluate(() => ({
            elements: document.querySelector('#host').querySelectorAll('*').length,
            tableRows: document.querySelectorAll('#host tbody tr').length,
          }));
          return { heapBytes: heap.usedSize, domNodes: dom.nodes, ...host };
        };
        const before = await snapshot();
        const initialMs = await page.evaluate(
          async ({ points, mode }) => {
            const make = (offset) =>
              Array.from({ length: points }, (_, i) => [i, Math.sin(i * 0.03) * 30 + offset]);
            window.makeData = make;
            const data = make(50);
            const start = performance.now();
            window.chart = new window.Chart('#host', {
              type: 'line',
              id: 's',
              data,
              animation: false,
              tooltip:
                mode === 'tooltip' || mode === 'both' || mode === 'table'
                  ? { trigger: 'item' }
                  : false,
              aria:
                mode === 'aria' || mode === 'both'
                  ? { keyboard: true }
                  : mode === 'table'
                    ? { keyboard: true, dataTable: true }
                    : false,
            });
            await window.chart.flush();
            return performance.now() - start;
          },
          { points, mode },
        );
        const initial = await snapshot();
        assert.equal(initial.tableRows, mode === 'table' ? points : 0);
        const replaceMs = await page.evaluate(async () => {
          const data = window.makeData(60);
          const start = performance.now();
          window.chart.update({ data });
          await window.chart.flush();
          return performance.now() - start;
        });
        const replaced = await snapshot();
        assert.equal(replaced.tableRows, initial.tableRows);
        const disposeMs = await page.evaluate(() => {
          const start = performance.now();
          window.chart.dispose();
          delete window.chart;
          delete window.makeData;
          return performance.now() - start;
        });
        const disposed = await snapshot();
        assert.equal(disposed.tableRows, 0);
        assert.equal(disposed.elements, before.elements);
        results.push({
          points,
          mode,
          initialMs,
          replaceMs,
          disposeMs,
          before,
          initial,
          replaced,
          disposed,
        });
      } finally {
        await page.close();
      }
    }
  }
  console.log(
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        node: process.version,
        platform: `${process.platform}/${process.arch}`,
        cpu: cpus()[0]?.model ?? 'unknown',
        browser: browser.version(),
        units: 'ms; CDP heap bytes after controlled GC; DOM node and host element counts',
        results,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
  server.close();
}
