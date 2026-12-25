/* global window, document */
// Separate input ownership from chart allocations, outside the latency benchmark.
import assert from 'node:assert/strict';
import { withBrowser } from './browser-harness.mjs';

if (process.argv.includes('--families')) {
  await withBrowser(async ({ browser, newPage, url }) => {
    const page = await newPage(1);
    try {
      await page.goto(url);
      const cdp = await page.context().newCDPSession(page);
      await page.evaluate(async () => {
        const [{ Chart }, { map }] = await Promise.all([import('/index.js'), import('/geo.js')]);
        Chart.use(map);
        window.Chart = Chart;
      });
      await cdp.send('HeapProfiler.collectGarbage');
      const beforeHeap = await cdp.send('Runtime.getHeapUsage');
      const beforeDom = await cdp.send('Memory.getDOMCounters');

      const report = await page.evaluate(async () => {
        const makeTree = (b, d, p = 'n') =>
          d === 0
            ? { name: p, value: 10 + ((p.length * 7) % 30) }
            : {
                name: p,
                children: Array.from({ length: b }, (_, i) => makeTree(b, d - 1, `${p}-${i}`)),
              };
        const makeSankey = () => ({
          nodes: [
            { id: 'a', name: 'A' },
            { id: 'b', name: 'B' },
            { id: 'c', name: 'C' },
            { id: 'd', name: 'D' },
          ],
          links: [
            { source: 'a', target: 'b', value: 10 },
            { source: 'a', target: 'c', value: 8 },
            { source: 'b', target: 'd', value: 6 },
            { source: 'c', target: 'd', value: 5 },
          ],
        });
        const makeNetwork = (n) => ({
          nodes: Array.from({ length: n }, (_, i) => ({
            id: `n${i}`,
            name: `Node ${i}`,
            group: `g${i % 3}`,
            value: 5 + (i % 8),
          })),
          links: Array.from({ length: n * 2 }, (_, i) => ({
            source: `n${i % n}`,
            target: `n${(i * 5 + 1) % n}`,
            value: 1 + (i % 3),
          })).filter((l) => l.source !== l.target),
        });
        const makeGeo = () => ({
          type: 'FeatureCollection',
          features: Array.from({ length: 12 }, (_, i) => {
            const x = (i % 4) * 10 - 20;
            const y = Math.floor(i / 4) * 10 - 15;
            return {
              type: 'Feature',
              id: `R${i}`,
              properties: { name: `Region ${i}` },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [x, y],
                    [x + 8, y],
                    [x + 8, y + 8],
                    [x, y + 8],
                    [x, y],
                  ],
                ],
              },
            };
          }),
        });
        const families = [
          ['treemap', () => ({ type: 'treemap', drilldown: true, data: makeTree(3, 3) }), true],
          ['sunburst', () => ({ type: 'sunburst', drilldown: true, data: makeTree(3, 3) }), true],
          ['sankey', () => ({ type: 'sankey', data: makeSankey() }), false],
          ['network', () => ({ type: 'network', data: makeNetwork(30) }), false],
          ['pack', () => ({ type: 'pack', data: makeTree(4, 2) }), false],
          [
            'contour',
            () => ({
              type: 'contour',
              data: Array.from({ length: 200 }, (_, i) => [
                Math.sin(i * 0.2) * 20 + 50,
                Math.cos(i * 0.3) * 20 + 50,
              ]),
            }),
            false,
          ],
          [
            'hexbin',
            () => ({
              type: 'hexbin',
              data: Array.from({ length: 300 }, (_, i) => [
                Math.sin(i * 0.2) * 20 + 50,
                Math.cos(i * 0.3) * 20 + 50,
              ]),
            }),
            false,
          ],
          [
            'violin',
            () => ({
              type: 'violin',
              labels: ['A', 'B', 'C'],
              data: Array.from({ length: 3 }, (_, g) =>
                Array.from({ length: 100 }, (_, i) => 20 + g * 10 + Math.sin(i * 0.3) * 8),
              ),
            }),
            false,
          ],
          [
            'gantt',
            () => ({
              type: 'gantt',
              data: Array.from({ length: 20 }, (_, i) => ({
                id: `t${i}`,
                name: `Task ${i}`,
                start: i * 86400000,
                end: (i + 3) * 86400000,
                progress: 0.5,
                ...(i > 0 ? { dependsOn: [`t${i - 1}`] } : {}),
              })),
            }),
            false,
          ],
          [
            'timeline',
            () => ({
              type: 'timeline',
              data: Array.from({ length: 30 }, (_, i) => ({
                date: i * 86400000,
                title: `Event ${i}`,
              })),
            }),
            false,
          ],
          [
            'streamgraph',
            () => ({
              type: 'streamgraph',
              data: {
                labels: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'],
                series: Array.from({ length: 4 }, (_, s) => ({
                  name: `S${s}`,
                  values: [10, 20 + s * 5, 15, 25, 18, 22],
                })),
              },
            }),
            false,
          ],
          [
            'parallel',
            () => ({
              type: 'parallel',
              dimensions: ['a', 'b', 'c', 'd'],
              data: Array.from({ length: 80 }, (_, i) => ({
                name: `R${i}`,
                group: `G${i % 3}`,
                values: { a: i, b: i * 2, c: 100 - i, d: (i % 10) * 5 },
              })),
            }),
            false,
          ],
          [
            'map',
            () => ({
              type: 'map',
              data: {
                geo: makeGeo(),
                values: Array.from({ length: 12 }, (_, i) => ({ id: `R${i}`, value: i * 10 })),
              },
            }),
            false,
          ],
        ];
        window.familyRefs = [];
        for (const [name, makeOpts, drillable] of families) {
          const host = document.createElement('div');
          host.style.cssText = 'width:640px;height:360px';
          document.body.appendChild(host);
          const opts1 = makeOpts();
          const opts2 = makeOpts();
          const chart = new window.Chart(host, {
            animation: false,
            aria: { dataTable: true, keyboard: true },
            ...opts1,
          });
          await chart.flush();
          if (drillable) {
            chart.drillTo(['n-0']);
            await chart.flush();
            chart.drillUp();
            await chart.flush();
          }
          chart.update(opts2);
          await chart.flush();
          window.familyRefs.push({
            name,
            host: new WeakRef(host),
            chart: new WeakRef(chart),
            input1: new WeakRef(opts1.data),
            input2: new WeakRef(opts2.data),
          });
          chart.dispose();
          host.remove();
        }
        await new Promise((resolve) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())),
        );
        return families.map(([name]) => name);
      });

      await cdp.send('HeapProfiler.collectGarbage');
      await cdp.send('HeapProfiler.collectGarbage');
      const afterHeap = await cdp.send('Runtime.getHeapUsage');
      const afterDom = await cdp.send('Memory.getDOMCounters');
      const retained = await page.evaluate(() => {
        const res = {
          inputs: [],
          controllers: [],
          hosts: [],
        };
        for (const ref of window.familyRefs) {
          if (ref.input1.deref() || ref.input2.deref()) res.inputs.push(ref.name);
          if (ref.chart.deref()) res.controllers.push(ref.name);
          if (ref.host.deref()) res.hosts.push(ref.name);
        }
        return res;
      });
      const summary = {
        browser: browser.version(),
        familiesTested: report,
        retainedInputs: retained.inputs.length,
        retainedControllers: retained.controllers.length,
        retainedHosts: retained.hosts.length,
        retainedDetails: retained,
        listenerDelta: afterDom.jsEventListeners - beforeDom.jsEventListeners,
        nodeDelta: afterDom.nodes - beforeDom.nodes,
        heapBefore: beforeHeap.usedSize,
        heapAfter: afterHeap.usedSize,
        backingBefore: beforeHeap.backingStorageSize,
        backingAfter: afterHeap.backingStorageSize,
      };
      console.log(JSON.stringify(summary, null, 2));
      assert.equal(summary.retainedInputs, 0, 'retained inputs: ' + retained.inputs.join(', '));
      assert.equal(
        summary.retainedControllers,
        0,
        'retained controllers: ' + retained.controllers.join(', '),
      );
      assert.equal(summary.retainedHosts, 0, 'retained hosts: ' + retained.hosts.join(', '));
      assert.equal(summary.listenerDelta, 0, 'leaked event listeners');
      assert.equal(summary.nodeDelta, 0, 'leaked DOM nodes');
    } finally {
      await page.close();
    }
  });
  process.exit(0);
}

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
