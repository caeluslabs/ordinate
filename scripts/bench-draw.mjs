/* global document, performance, requestAnimationFrame */
// Compare CPU submission time with the full update and observed frame interval.
// Run after building core. These timings are diagnostic and do not gate CI.
import { withBrowser } from './browser-harness.mjs';

await withBrowser(async ({ browser, newPage, url }) => {
  const page = await newPage();
  await page.goto(url);
  const results = await page.evaluate(async () => {
    const { Chart, createCanvasAdapter } = await import('/internal.js');
    const frame = () => new Promise(requestAnimationFrame);
    const out = [];
    const size = 100_000;
    const data = Array.from({ length: size }, (_, i) => [i, 50 + 35 * Math.sin(i * 0.05)]);
    const summary = (values) => {
      values.sort((a, b) => a - b);
      return [0.5, 0.95].map((q) => +values[Math.ceil(q * values.length) - 1].toFixed(2));
    };
    const { webgl } = await import('/webgl.js');
    Chart.use(webgl);
    // Control experiment for this fixed-radius, single-color scatter fixture.
    function installSprite() {
      const tile = document.createElement('canvas');
      tile.width = tile.height = 10;
      const c = tile.getContext('2d');
      c.fillStyle = '#2563eb';
      c.beginPath();
      c.arc(5, 5, 4, 0, Math.PI * 2);
      c.fill();
      const target = document.querySelector('#host canvas').getContext('2d');
      const fill = target.fill.bind(target);
      let point;
      target.arc = (x, y, r) => {
        if (r !== 4) throw new Error('Expected fixed radius');
        point = [x, y];
      };
      target.fill = (...args) => {
        if (!point) return fill(...args);
        target.drawImage(tile, point[0] - 5, point[1] - 5);
        point = undefined;
      };
    }
    let baseline;
    for (const workload of ['line', 'scatter', 'scatter-sprite', 'scatter-webgl']) {
      const type = workload === 'line' ? 'line' : 'scatter';
      const gpu = workload === 'scatter-webgl';
      const adapter = gpu ? webgl.definition.createAdapter() : createCanvasAdapter();
      let draw = 0;
      let renders = 0;
      const render = adapter.render;
      adapter.render = (scene) => {
        const start = performance.now();
        render(scene);
        draw += performance.now() - start;
        renders++;
      };
      const chart = new Chart(
        '#host',
        {
          type,
          color: '#2563eb',
          data,
          animation: false,
          zoom: true,
          axes: { x: { min: 0, max: size - 1 }, y: { min: 0, max: 100 } },
        },
        { renderer: gpu ? 'webgl' : 'canvas' },
        { adapter },
      );
      try {
        if (workload === 'scatter-sprite') installSprite();
        await chart.flush();
        const submit = [],
          update = [],
          other = [],
          interval = [];
        await frame();
        for (let i = 0; i < 35; i++) {
          const shift = i * 100;
          draw = 0;
          renders = 0;
          const start = performance.now();
          chart.setZoom({ x: [shift, shift + 95000] });
          await chart.flush();
          const elapsed = performance.now() - start;
          if (renders !== 1) throw new Error('Expected one rendered scene per update');
          const submitted = draw;
          await frame();
          if (i < 5) continue;
          interval.push(performance.now() - start);
          submit.push(submitted);
          update.push(elapsed);
          other.push(elapsed - submitted);
        }
        let mismatch;
        if (type === 'scatter') {
          const pixels = document
            .querySelector('#host canvas')
            .getContext('2d')
            .getImageData(0, 0, 800, 400).data;
          if (workload === 'scatter') baseline = pixels;
          else {
            let different = 0;
            for (let i = 0; i < pixels.length; i += 4) {
              if (
                Math.abs(pixels[i] - baseline[i]) > 32 ||
                Math.abs(pixels[i + 1] - baseline[i + 1]) > 32 ||
                Math.abs(pixels[i + 2] - baseline[i + 2]) > 32
              )
                different++;
            }
            mismatch = different / (800 * 400);
          }
        }
        out.push({
          workload,
          mismatch,
          size,
          submit: summary(submit),
          other: summary(other),
          update: summary(update),
          interval: summary(interval),
        });
      } finally {
        chart.dispose();
      }
      if (document.querySelector('#host').childElementCount)
        throw new Error('Chart was not removed');
    }
    return out;
  });
  console.log(JSON.stringify({ chromium: browser.version(), units: 'ms [p50, p95]', results }));
});
