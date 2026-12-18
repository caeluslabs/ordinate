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
const tableOnly = process.argv.includes('--tables-only');
const modes = ['table', 'table-open'];
if (!tableOnly) modes.unshift('off', 'tooltip', 'aria', 'both');
try {
  for (const points of [10_000, 100_000]) {
    for (const mode of modes) {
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
        const { initialMs, openMs } = await page.evaluate(
          async ({ points, mode }) => {
            const make = (offset) =>
              Array.from({ length: points }, (_, i) => [i, Math.sin(i * 0.03) * 30 + offset]);
            window.makeData = make;
            const data = make(50);
            const table = mode.startsWith('table');
            const tooltip = mode === 'tooltip' || mode === 'both' || table;
            const keyboard = mode === 'aria' || mode === 'both' || table;
            const start = performance.now();
            window.chart = new window.Chart('#host', {
              type: 'line',
              id: 's',
              data,
              animation: false,
              tooltip: tooltip ? { trigger: 'item' } : false,
              aria: keyboard ? { keyboard: true, dataTable: table } : false,
            });
            await window.chart.flush();
            const ready = performance.now();
            if (mode === 'table-open') {
              const details = document.querySelector('#host details');
              if (details) {
                await new Promise((done) => {
                  details.addEventListener('toggle', done, { once: true });
                  details.open = true;
                });
              }
            }
            const end = performance.now();
            return {
              initialMs: end - start,
              openMs: mode === 'table-open' ? end - ready : undefined,
            };
          },
          { points, mode },
        );
        const initial = await snapshot();
        assert.equal(initial.tableRows, mode === 'table-open' ? points : 0);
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
        if (mode === 'table' && points === 10_000) {
          await page.evaluate(async () => {
            const data = Array.from({ length: 1001 }, (_, i) => [i, 1234.5 + i]);
            window.chart = new window.Chart('#host', {
              type: 'line',
              id: 's',
              data,
              animation: false,
              locale: 'de-DE',
              aria: { keyboard: true, dataTable: true },
              interaction: { selection: 'single' },
              axes: { x: { title: 'Index' }, y: { title: 'Value' } },
            });
            await window.chart.flush();
            window.clicked = 0;
            window.chart.on('click', () => window.clicked++);
          });
          const host = page.locator('#host');
          const summary = host.locator('summary');
          await host.focus();
          await page.keyboard.press('End');
          await page.keyboard.press('Enter');
          const announcement = await host.locator('[aria-live]').textContent();
          assert.match(announcement, /selected \(1001 of 1001\)/);
          await page.keyboard.press('Tab');
          assert.equal(await summary.evaluate((el) => el === document.activeElement), true);
          const ax = await cdp.send('Accessibility.getFullAXTree');
          const disclosure = ax.nodes.find((node) => node.name?.value === 'Data table (1001 rows)');
          assert.ok(disclosure, 'native disclosure is exposed in the accessibility tree');
          await page.keyboard.press('Enter');
          const countRows = () => document.querySelectorAll('#host tbody tr').length === 1001;
          await page.waitForFunction(countRows);
          assert.equal(await page.evaluate(() => window.clicked), 1);
          assert.deepEqual(await host.locator('th').allTextContents(), ['Index', 'Value']);
          const rows = host.locator('tbody tr');
          const first = rows.first().locator('td');
          const last = rows.last().locator('td');
          assert.deepEqual(await first.allTextContents(), ['0', '1.234,5']);
          assert.deepEqual(await last.allTextContents(), ['1.000', '2.234,5']);
          assert.equal(await host.locator('th[scope="col"]').count(), 2);
          const opened = await cdp.send('Accessibility.getFullAXTree');
          assert.ok(opened.nodes.some((node) => node.role?.value === 'table' && !node.ignored));
          const retained = await page.evaluate(async () => {
            const before = document.querySelector('#host tbody tr');
            document.querySelector('#host').style.width = '600px';
            window.chart.resize();
            await window.chart.flush();
            window.chart.update({ locale: 'en-US' });
            await window.chart.flush();
            return before === document.querySelector('#host tbody tr');
          });
          assert.ok(retained, 'same-shape updates should preserve native table rows');
          assert.equal(await summary.evaluate((el) => el === document.activeElement), true);
          assert.equal(await last.last().textContent(), '2,234.5');
          await page.keyboard.press('Space');
          await page.waitForFunction(() => !document.querySelector('#host table'));
          assert.equal(await summary.evaluate((el) => el === document.activeElement), true);
          await page.keyboard.press('Enter');
          await page.waitForFunction(countRows);
          assert.deepEqual(await last.allTextContents(), ['1,000', '2,234.5']);
          await page.keyboard.press('Space');
          await page.waitForFunction(() => !document.querySelector('#host table'));
          await page.evaluate(async () => {
            window.chart.update({
              data: [
                [0, 10],
                [1, 20],
              ],
            });
            await window.chart.flush();
          });
          assert.equal(await summary.count(), 0);
          assert.equal(await host.locator('tbody tr').count(), 2);
          assert.equal(await host.evaluate((el) => el === document.activeElement), true);
          await page.evaluate(async () => {
            window.chart.update({ aria: false });
            await window.chart.flush();
            window.chart.dispose();
            delete window.chart;
            delete window.clicked;
          });
          assert.equal(await host.locator('*').count(), 0);
        }
        results.push({
          points,
          mode,
          initialMs,
          openMs,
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
