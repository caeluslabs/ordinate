/* global document, performance */
import { cpus } from 'node:os';
import { withBrowser } from './browser-harness.mjs';

await withBrowser(async ({ browser, newPage, url }) => {
  const results = [];
  const page = await newPage(2);
  try {
    await page.goto(url);
    for (const points of [10000, 100000]) {
      results.push(
        await page.evaluate(async (n) => {
          const lib = await import('/internal.js');
          const options = lib.normalizeOptions({
            animation: false,
            locale: 'en-US',
            legend: false,
            series: [
              {
                id: 'a',
                type: 'line',
                stack: 'total',
                area: true,
                color: '#2563eb',
                data: Array.from({ length: n }, (_, i) => [i, 30 + 10 * Math.sin(i / 60)]),
              },
              {
                id: 'b',
                type: 'line',
                stack: 'total',
                area: true,
                color: '#f97316',
                data: Array.from({ length: n }, (_, i) => [i, 25 + 10 * Math.cos(i / 90)]),
              },
            ],
          });
          const data = lib.prepareData(options);
          const config = { width: 800, height: 400, measurer: lib.createApproximateMeasurer() };
          const layout = lib.layoutChart(options, data, config);
          const canvas = document.createElement('canvas');
          canvas.width = 1600;
          canvas.height = 800;
          document.body.appendChild(canvas);
          const ctx = canvas.getContext('2d');
          ctx.scale(2, 2);
          const samples = [];
          let vertices = 0;
          for (let i = -2; i < 7; i++) {
            const start = performance.now();
            const compiled = lib.compileScene(options, data, { ...config, layout });
            const compileMs = performance.now() - start;
            const drawStart = performance.now();
            lib.drawScene(ctx, compiled.scene);
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            const renderMs = performance.now() - drawStart;
            const group = (id) => compiled.scene.root.children.find((node) => node.id === id);
            const line = group('series-a').children.find((node) => node.id === 'line-0').d;
            const area = group('series-b').children.find((node) => node.id === 'area-0').d;
            const coords = (d) =>
              d
                .replace(/ Z$/, '')
                .split(/[ML] /)
                .filter(Boolean)
                .map((p) => p.trim());
            const a = coords(line);
            const b = coords(area);
            if (
              b.length !== a.length * 2 ||
              b
                .slice(a.length)
                .reverse()
                .some((p, j) => p !== a[j])
            ) {
              throw new Error('shared boundary mismatch');
            }
            if (
              compiled.anchors.length !== n * 2 ||
              !pixels.some((v, j) => j % 4 === 0 && v < 200)
            ) {
              throw new Error('missing anchors or pixels');
            }
            vertices = a.length;
            if (i >= 0) samples.push({ compileMs, renderMs });
          }
          canvas.remove();
          const stats = (key) => {
            const values = samples.map((s) => s[key]).sort((a, b) => a - b);
            return { p50: values[3], p95: values[6] };
          };
          return {
            points: n,
            verticesPerBoundary: vertices,
            compile: stats('compileMs'),
            render: stats('renderMs'),
          };
        }, points),
      );
    }
    console.log(
      JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          node: process.version,
          cpu: cpus()[0]?.model,
          browser: browser.version(),
          platform: process.platform + '/' + process.arch,
          warmup: 2,
          samples: 7,
          results,
        },
        null,
        2,
      ),
    );
  } finally {
    await page.close();
  }
});
