/* global document, Image, Blob, DOMParser, createImageBitmap, requestAnimationFrame, performance */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ALL_FIXTURES } from '../packages/core/test/series-fixtures.ts';
import { withBrowser } from './browser-harness.mjs';

const standalone = process.argv.includes('--standalone');
const record = process.argv.includes('--record');
const fixturePath = new URL('../e2e/fixtures/browser-pixels.json', import.meta.url);
const baseline = record ? null : JSON.parse(await readFile(fixturePath, 'utf8'));
// The standalone entry includes the built-ins. The package also supports opt-in geo.
const seriesCases = Object.fromEntries(
  ALL_FIXTURES.filter(({ type }) => !standalone || type !== 'map').map(({ type, options }) => [
    'series-' + type,
    { ...options, aria: { keyboard: true, dataTable: true } },
  ]),
);
const reports = [];
await withBrowser(async ({ newPage, url }) => {
  for (const dpr of [1, 2]) {
    const page = await newPage(dpr);
    try {
      await page.goto(url);
      const result = await page.evaluate(
        async ({ dpr, baseline, standalone, seriesCases }) => {
          const lib = await import('/internal.js');
          const { Chart } = await import('/core.js');
          const {
            bar,
            boxplot,
            candlestick,
            gauge,
            histogram,
            line,
            pie,
            rangeArea,
            rangeBar,
            waterfall,
          } = await import('/series.js');
          const { canvas, svg } = await import('/renderers.js');
          const { axis, tooltip, a11y, legend } = await import('/components.js');
          Chart.use([
            bar,
            boxplot,
            candlestick,
            gauge,
            histogram,
            line,
            pie,
            rangeArea,
            rangeBar,
            waterfall,
            svg,
            axis,
            tooltip,
            a11y,
            legend,
          ]);
          await document.fonts.ready;
          const check = (ok, message) => {
            if (!ok) throw new Error(message);
          };
          const width = 480;
          const height = 280;
          const colors = {
            W: [255, 255, 255],
            B: [37, 99, 235],
            O: [249, 115, 22],
            R: [220, 38, 38],
          };
          const common = {
            animation: false,
            locale: 'en-US',
            theme: { background: '#ffffff', palette: ['#2563eb', '#f97316', '#dc2626'] },
            legend: false,
          };
          const hierarchy = {
            name: 'Root',
            children: [
              {
                name: 'A',
                children: [
                  { name: 'a1', value: 25 },
                  { name: 'a2', value: 15 },
                ],
              },
              { name: 'B', value: 60 },
            ],
          };
          const cases = {
            treemap: { ...common, type: 'treemap', data: hierarchy },
            sunburst: { ...common, type: 'sunburst', data: hierarchy },
            sankey: {
              ...common,
              type: 'sankey',
              data: {
                nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
                links: [
                  { source: 'a', target: 'b', value: 25 },
                  { source: 'a', target: 'c', value: 75 },
                ],
              },
            },

            bars: {
              ...common,
              labels: ['A', 'B', 'C'],
              series: [
                { id: 'a', type: 'bar', data: [25, 70, 40], style: { borderRadius: 8 } },
                { id: 'b', type: 'bar', data: [55, 40, 80], style: { borderRadius: 3 } },
              ],
            },
            histogram: {
              ...common,
              type: 'histogram',
              bins: [0, 20, 40, 60, 80, 100],
              style: { borderRadius: 2 },
              data: [8, 12, 16, 22, 25, 29, 31, 35, 41, 43, 46, 48, 49, 52, 55, 57, 62, 65, 72, 84],
            },
            heatmap: {
              ...common,
              palette: common.theme.palette,
              labels: ['A', 'B', 'C'],
              series: [
                { type: 'heatmap', name: 'Mon', data: [0, 1, 2] },
                { type: 'heatmap', name: 'Tue', data: [2, null, 0] },
              ],
            },
            radar: {
              ...common,
              type: 'radar',
              labels: ['A', 'B', 'C', 'D', 'E', 'F'],
              radar: { max: 100 },
              data: [95, 80, 84, 60, 99, 64],
              area: { style: { opacity: 1 } },
            },
            bubble: {
              ...common,
              axes: { x: { min: 0, max: 10 }, y: { min: 0, max: 10 } },
              type: 'scatter',
              encode: { x: 'x', y: 'y', size: 'orders' },
              style: { radius: 30 },
              data: [1, 4, 9, 16, 25, 36, 49, 64].map((orders, i) => ({
                x: 2 + 2 * (i % 4),
                y: i < 4 ? 3 : 7,
                orders,
              })),
            },
            scatter: {
              ...common,
              axes: { x: { min: 0, max: 10 }, y: { min: 0, max: 10 } },
              series: ['circle', 'square', 'diamond'].map((shape, i) => ({
                type: 'scatter',
                id: shape,
                style: { shape, radius: 17 },
                data: [
                  [1, 2 + i * 3],
                  [3, 3 + i * 3],
                  [5, 1 + i * 3],
                  [7, 2 + i * 3],
                  [9, 3 + i * 3],
                ],
              })),
            },
            areaGap: {
              ...common,
              type: 'line',
              color: '#2563eb',
              data: Array.from({ length: 1000 }, (_, i) => [
                i,
                i >= 400 && i <= 600 ? null : 50 + 15 * Math.sin(i / 80),
              ]),
              area: { style: { fill: '#2563eb', opacity: 1 } },
            },
            donut: {
              ...common,
              type: 'pie',
              innerRadius: '50%',
              data: [
                { name: 'A', value: 50 },
                { name: 'B', value: 30 },
                { name: 'C', value: 20 },
              ],
            },
            denseStack: {
              ...common,
              series: [
                {
                  id: 'a',
                  type: 'line',
                  stack: 'total',
                  color: '#2563eb',
                  area: { style: { fill: '#2563eb', opacity: 1 } },
                  data: Array.from({ length: 2000 }, (_, i) => [i, 30 + 10 * Math.sin(i / 60)]),
                },
                {
                  id: 'b',
                  type: 'line',
                  stack: 'total',
                  color: '#f97316',
                  area: { style: { fill: '#f97316', opacity: 1 } },
                  data: Array.from({ length: 2000 }, (_, i) => [i, 25 + 10 * Math.cos(i / 90)]),
                },
              ],
            },
            rangeBar: {
              ...common,
              series: [
                {
                  id: 'a',
                  type: 'rangeBar',
                  style: { borderRadius: 4 },
                  data: [
                    ['A', 15, 55],
                    ['B', 30, 80],
                    ['C', 10, 45],
                  ],
                },
                {
                  id: 'b',
                  type: 'rangeBar',
                  style: { borderRadius: 4 },
                  data: [
                    ['A', 25, 70],
                    ['B', 40, 90],
                    ['C', 20, 65],
                  ],
                },
              ],
            },
            rangeArea: {
              ...common,
              type: 'rangeArea',
              color: '#2563eb',
              style: { opacity: 1 },
              data: [
                ['A', 20, 60],
                ['B', 35, 85],
                ['C', 25, 70],
                ['D', null, null],
                ['E', 15, 55],
                ['F', 30, 80],
                ['G', 20, 65],
              ],
            },
            candlestick: {
              ...common,
              type: 'candlestick',
              style: { risingColor: '#2563eb', fallingColor: '#dc2626', borderRadius: 2 },
              data: [
                ['A', 20, 58, 15, 50],
                ['B', 50, 62, 22, 26],
                ['C', 26, 70, 20, 64],
                ['D', 45, 55, 35, 45],
                ['E', 64, 72, 28, 32],
              ],
            },
            waterfall: {
              ...common,
              type: 'waterfall',
              style: {
                positiveColor: '#2563eb',
                negativeColor: '#dc2626',
                totalColor: '#f97316',
                borderRadius: 3,
              },
              data: [
                { name: 'Start', value: 45 },
                { name: 'Gain', value: 35 },
                { name: 'Gap', value: null },
                { name: 'Loss', value: -40 },
                { name: 'Net', total: true },
              ],
            },
            boxplot: {
              ...common,
              type: 'boxplot',
              labels: ['A', 'B', 'C', 'D'],
              color: '#2563eb',
              style: { medianColor: '#f97316', whiskerWidth: 2, outlierRadius: 4 },
              data: [
                { min: 10, q1: 25, median: 45, q3: 70, max: 85, outliers: [95] },
                { min: 15, q1: 30, median: 50, q3: 75, max: 90 },
                { min: 12, q1: 22, median: 40, q3: 68, max: 82 },
                { min: 18, q1: 35, median: 55, q3: 78, max: 92, outliers: [5] },
              ],
            },
            denseBoxes: {
              ...common,
              type: 'boxplot',
              color: '#2563eb',
              style: { medianColor: '#f97316', whiskerWidth: 2 },
              data: Array.from({ length: 800 }, (_, i) => {
                const y = 40 + 12 * Math.sin(i / 65);
                return [y - 30, y - 15, y, y + 15, y + 30];
              }),
            },
            gauge: {
              ...common,
              type: 'gauge',
              color: '#2563eb',
              innerRadius: '48%',
              outerRadius: '92%',
              style: { trackColor: '#f97316', borderRadius: 4, pointer: true, valueText: false },
              data: [{ name: 'Load', value: 72 }],
            },
          };
          const host = document.querySelector('#host');
          const waitForFrame = async (ready, message) => {
            const deadline = performance.now() + 2000;
            while (!ready() && performance.now() < deadline) {
              await new Promise(requestAnimationFrame);
            }
            check(ready(), message);
          };
          // Before registering Canvas, verify that svg alone supplies the live
          // surface, the vector serializer and the offscreen raster export.
          const modular = new Chart(host, cases.bars, { renderer: 'svg' });
          try {
            await modular.flush();
            const root = host.querySelector(':scope > svg');
            check(root?.getAttribute('viewBox') === '0 0 800 400', 'modular SVG size');
            check(!host.querySelector('canvas'), 'SVG mounted a canvas');
            const label = '<script>alert(1)</script> & "quoted"';
            modular.update({ title: label });
            await modular.flush();
            check(
              root.textContent.includes(label) && !root.querySelector('script'),
              'unsafe SVG text',
            );
            check((await modular.export('svg')).includes('&lt;script&gt;'), 'SVG text export');
            const png = await modular.export('png', { scale: 2, background: '#123456' });
            const image = await createImageBitmap(png);
            check(image.width === 1600 && image.height === 800, 'SVG raster scale');
            const pixel = document.createElement('canvas').getContext('2d');
            pixel.drawImage(image, 0, 0);
            image.close();
            check(
              pixel.getImageData(0, 0, 1, 1).data.join() === '18,52,86,255',
              'raster background',
            );
            check(host.querySelector('svg') === root, 'raster export replaced SVG');
            host.style.width = '620px';
            await waitForFrame(
              () => root.getAttribute('viewBox') === '0 0 620 400',
              'responsive SVG viewport',
            );
            check(root.getBoundingClientRect().width === 620, 'responsive SVG width');
            check(
              (await modular.export('svg')).includes('viewBox="0 0 620 400"'),
              'resized SVG export',
            );
            check(host.querySelector('svg') === root, 'resize replaced SVG');
          } finally {
            modular.dispose();
            host.style.width = '';
          }
          check(host.children.length === 0, 'modular SVG disposal');
          Chart.use(canvas);

          // Compare every live mark, clip and text node with the deterministic
          // serializer after changing chart families on the same surface.
          const full = await import(standalone ? '/ordinate.min.js' : '/index.js');
          if (!standalone) full.Chart.use((await import('/geo.js')).map);
          const renderCases = { ...cases, ...seriesCases };
          const live = new full.Chart(host, cases.bars, { renderer: 'svg', width, height });
          try {
            const root = host.querySelector(':scope > svg');
            for (const [name, options] of Object.entries(renderCases)) {
              live.replace(options);
              const xml = new DOMParser().parseFromString(
                await live.export('svg'),
                'image/svg+xml',
              );
              const expected = xml.documentElement;
              check(root === host.querySelector(':scope > svg'), name + ': replaced SVG root');
              check(
                root.getAttribute('viewBox') === expected.getAttribute('viewBox'),
                name + ': viewport',
              );
              check(
                root.childElementCount === expected.childElementCount,
                name + ': unexpected nodes',
              );
              check(
                root.firstElementChild.isEqualNode(expected.firstElementChild),
                name + ': background',
              );
              check(
                root.lastElementChild.isEqualNode(expected.lastElementChild),
                name + ': live/export mismatch',
              );
              if (name in seriesCases) {
                const rows = host.querySelectorAll('tbody tr');
                const headers = host.querySelectorAll('th[scope=col]');
                check(rows.length && headers.length >= 2, name + ': missing accessible table');
                check(
                  [...rows].every((row) => row.cells.length === headers.length),
                  name + ': table shape',
                );
                host.focus();
                const region = host.querySelector('[aria-live=polite]');
                for (const [key, index] of [
                  ['Home', 1],
                  ['End', rows.length],
                ]) {
                  host.dispatchEvent(new document.defaultView.KeyboardEvent('keydown', { key }));
                  check(
                    region?.textContent.endsWith('(' + index + ' of ' + rows.length + ')'),
                    name + ': ' + key + ' announcement disagrees with table',
                  );
                }
                host.blur();
                check(!region.textContent, name + ': stale announcement after blur');
              }
            }
          } finally {
            live.dispose();
          }
          // Long labels keep their full accessible names. A redraw can change both
          // the tab order and the displayed name of the focused series.
          const longName = 'W'.repeat(36) + 'i'.repeat(40);
          const bars = (ids) => ({
            animation: false,
            labels: ['A'],
            series: ids.map((id) => ({
              type: 'bar',
              id,
              name: id === 'a' ? longName : id,
              data: [42],
            })),
          });
          const keyed = new full.Chart(host, bars(['a', 'b', 'c']), {
            renderer: 'svg',
            width: 280,
            height: 230,
          });
          try {
            await keyed.flush();
            const buttons = () => host.querySelectorAll('button');
            const first = buttons()[0];
            check(first.getAttribute('aria-label') === longName, 'shortened accessible name');
            check(first.offsetLeft + first.offsetWidth <= 280, 'overflowing legend control');
            const text = [...host.querySelectorAll('svg text')].find((t) =>
              t.textContent.endsWith('…'),
            );
            check(
              text && text.getBBox().x + text.getBBox().width <= 280,
              'overflowing legend text',
            );
            buttons()[1].focus();
            const reordered = bars(['b', 'a', 'c']);
            reordered.series[0].name = 'Renamed';
            keyed.replace(reordered);
            await keyed.flush();
            check(document.activeElement === buttons()[0], 'lost series focus after reorder');
            document.activeElement.click();
            await keyed.flush();
            check(buttons()[0].getAttribute('aria-pressed') === 'false', 'toggled wrong series');
            buttons()[2].focus();
            keyed.replace(bars(['a', 'b']));
            await keyed.flush();
            check(document.activeElement === buttons()[1], 'lost focus after removing last item');
            keyed.replace(bars(['a']));
            await keyed.flush();
            check(
              !buttons().length && document.activeElement === host,
              'lost focus when legend disappeared',
            );
            const slices = [
              { id: 1, name: 'Numeric', value: 2 },
              { id: '1', name: 'String', value: 3 },
            ];
            keyed.replace({
              type: 'pie',
              animation: false,
              data: slices,
              dataKey: 'id',
              encode: { name: 'name', value: 'value' },
            });
            await keyed.flush();
            check(document.activeElement === host, 'new legend stole focus');
            buttons()[1].focus();
            keyed.update({ data: slices.toReversed() });
            await keyed.flush();
            check(document.activeElement === buttons()[0], 'lost keyed slice focus after update');
            check(buttons()[0].getAttribute('aria-label') === 'String', 'wrong keyed slice');
          } finally {
            keyed.dispose();
          }
          if (!standalone) {
            const { webgl } = await import('/webgl.js');
            const options = {
              ...common,
              type: 'scatter',
              data: [
                [1, 1],
                [2, 2],
                [3, 1],
              ],
              style: { radius: 10 },
              axes: { x: { min: 0, max: 4 }, y: { min: 0, max: 3 } },
            };
            let rejected = false;
            try {
              new full.Chart(host, options, { renderer: 'webgl' });
            } catch (error) {
              rejected = error.code === 'unknown-type' && error.path === 'init.renderer';
            }
            check(rejected, 'missing WebGL registration');
            full.Chart.use(webgl);
            const gpu = new full.Chart(host, options, { renderer: 'webgl' });
            try {
              await gpu.flush();
              const canvas = host.querySelector('canvas');
              const sample = () =>
                canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
              const pixels = sample();
              const blob = await createImageBitmap(await gpu.export('png', { scale: dpr }));
              const reference = document.createElement('canvas');
              reference.width = blob.width;
              reference.height = blob.height;
              const ctx = reference.getContext('2d');
              ctx.drawImage(blob, 0, 0);
              blob.close();
              const expected = ctx.getImageData(0, 0, reference.width, reference.height).data;
              let marks = 0,
                mismatches = 0;
              for (let i = 0; i < pixels.length; i += 4) {
                if (pixels[i] === 37 && pixels[i + 1] === 99 && pixels[i + 2] === 235) marks++;
                if (Math.abs(pixels[i] - expected[i]) > 32) mismatches++;
              }
              check(marks > 500 * dpr * dpr && mismatches < 200 * dpr, 'WebGL point geometry');
              gpu.update({ data: [[2, 1]] });
              await gpu.flush();
              check(
                sample().some((v, i) => v !== pixels[i]),
                'stale WebGL points',
              );
            } finally {
              gpu.dispose();
            }
            check(host.children.length === 0, 'WebGL disposal');
          }
          // The first synchronous frame is collapsed. Exports already use the target.
          const animated = new full.Chart(
            host,
            {
              ...common,
              type: 'bar',
              data: [10],
              animation: { reducedMotion: 'never', duration: 100 },
            },
            { renderer: 'svg', width, height },
          );
          try {
            await animated.flush();
            const selector = 'rect[fill="#2563eb"]';
            const mark = host.querySelector(selector);
            check(mark.getAttribute('height') === '0', 'SVG enter frame');
            const target = new DOMParser()
              .parseFromString(await animated.export('svg'), 'image/svg+xml')
              .querySelector(selector);
            check(Number(target.getAttribute('height')) > 0, 'SVG animation export');
            await waitForFrame(() => mark.isEqualNode(target), 'SVG animation completion');
            check(mark === host.querySelector(selector), 'SVG animation replaced the bar');
          } finally {
            animated.dispose();
          }
          if (standalone) {
            const bundled = await import('/ordinate.min.js');
            const reference = await import('/index.js');
            const snapshot = async (Chart, options) => {
              const chart = new Chart('#host', options, { width, height, devicePixelRatio: dpr });
              try {
                await chart.flush();
                return [
                  await chart.export('svg'),
                  document.querySelector('#host canvas').toDataURL(),
                ];
              } finally {
                chart.dispose();
              }
            };
            for (const [name, options] of Object.entries(renderCases)) {
              const [svg, canvas] = await snapshot(reference.Chart, options);
              const [actualSvg, actualCanvas] = await snapshot(bundled.Chart, options);
              check(
                svg === actualSvg && canvas === actualCanvas,
                'Standalone mismatch for ' + name,
              );
            }
          }
          // Strip text only from geometry comparisons, with deterministic approximate layout.
          // Text/font and accessibility behavior remain covered in the live playground suite.
          const stripText = (node) =>
            node.kind === 'group'
              ? { ...node, children: node.children.filter((n) => n.kind !== 'text').map(stripText) }
              : node;
          const scenes = Object.fromEntries(
            Object.entries(cases).map(([name, raw]) => {
              const options = lib.normalizeOptions(raw);
              const { scene } = lib.compileScene(options, lib.prepareData(options), {
                width,
                height,
                measurer: lib.createApproximateMeasurer(),
              });
              return [name, { ...scene, root: stripText(scene.root) }];
            }),
          );
          scenes.winding = {
            width,
            height,
            background: '#ffffff',
            root: {
              kind: 'group',
              children: [
                {
                  kind: 'path',
                  d: 'M 40 30 L 440 30 L 440 250 L 40 250 Z M 150 90 L 330 90 L 330 190 L 150 190 Z',
                  style: { fill: '#2563eb' },
                },
              ],
            },
          };
          const raster = async (scene, markup) => {
            const c = document.createElement('canvas');
            c.width = width * dpr;
            c.height = height * dpr;
            const ctx = c.getContext('2d');
            if (markup === undefined) {
              ctx.scale(dpr, dpr);
              lib.drawScene(ctx, scene);
            } else {
              const image = new Image();
              const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
              try {
                image.src = url;
                await image.decode();
                ctx.drawImage(image, 0, 0, c.width, c.height);
              } finally {
                URL.revokeObjectURL(url);
              }
            }
            return ctx.getImageData(0, 0, c.width, c.height).data;
          };
          const matches = (pixels, x, y, color) => {
            // 3x3 CSS-pixel region; ignore only tiny rounding variation in solid interiors.
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const offset =
                  (Math.floor((y + dy) * dpr) * width * dpr + Math.floor((x + dx) * dpr)) * 4;
                if (
                  pixels[offset + 3] !== 255 ||
                  color.some((v, i) => Math.abs(v - pixels[offset + i]) > 3)
                ) {
                  return false;
                }
              }
            }
            return true;
          };
          const grid = (pixels) =>
            Array.from({ length: 14 }, (_, row) =>
              Array.from({ length: 24 }, (_, col) => {
                const x = ((col + 0.5) * width) / 24;
                const y = ((row + 0.5) * height) / 14;
                return Object.keys(colors).find((key) => matches(pixels, x, y, colors[key])) ?? '.';
              }).join(''),
            );
          const mismatches = (expected, actual) =>
            expected.reduce(
              (total, row, y) =>
                total + [...row].filter((key, x) => key !== '.' && actual[y][x] !== key).length,
              0,
            );
          const fixtures = {};
          const parity = {};
          const bounded = lib.normalizeOptions({
            ...common,
            type: 'bar',
            title: 'Revenue',
            labels: ['A', 'B'],
            data: [20, 5],
            axes: { y: { min: 0, max: 10 } },
          });
          const boundedBars = lib.compileScene(bounded, lib.prepareData(bounded), {
            width,
            height,
            measurer: lib.createApproximateMeasurer(),
          });
          for (const markup of [undefined, lib.toSvg(boundedBars.scene)]) {
            const pixels = await raster(boundedBars.scene, markup);
            const x = boundedBars.anchors[0].x;
            const y = boundedBars.layout.plot.y;
            check(matches(pixels, x, y + 4, colors.B), 'bounded bar missing inside the plot');
            check(matches(pixels, x, y - 4, colors.W), 'bounded bar painted above the plot');
          }
          for (const [name, scene] of Object.entries(scenes)) {
            const markup = lib.toSvg(scene);
            const a = await raster(scene);
            const b = await raster(scene, markup);
            const aGrid = grid(a);
            const bGrid = grid(b);
            // Full geometry raster comparison tolerates only boundary antialiasing differences.
            let different = 0;
            for (let i = 0; i < a.length; i += 4) {
              if ([0, 1, 2, 3].some((channel) => Math.abs(a[i + channel] - b[i + channel]) > 32))
                different++;
            }
            const fraction = different / (a.length / 4);
            check(fraction <= 0.03, name + ': Canvas/SVG pixel delta ' + fraction);
            parity[name] = fraction;
            // Record only stable regions agreeing in both renderers. Review the committed grid diff.
            fixtures[name] = aGrid.map((row, y) =>
              [...row].map((key, x) => (key === bGrid[y][x] ? key : '.')).join(''),
            );
            check(
              fixtures[name].join('').match(/[BOR]/g)?.length > 8,
              name + ': no meaningful mark coverage',
            );
            if (baseline) {
              check(
                mismatches(baseline[name], aGrid) === 0,
                name + ': Canvas baseline differs at DPR ' + dpr,
              );
              check(
                mismatches(baseline[name], bGrid) === 0,
                name + ': SVG baseline differs at DPR ' + dpr,
              );
            }
            if (name === 'winding') {
              check(
                matches(a, 240, 140, colors.W) && matches(b, 240, 140, colors.W),
                'winding hole filled',
              );
              check(
                matches(a, 80, 60, colors.B) && matches(b, 80, 60, colors.B),
                'winding outer fill absent',
              );
              const perturbed = await raster(
                scene,
                markup.replace('fill-rule="evenodd"', 'fill-rule="nonzero"'),
              );
              check(
                mismatches(fixtures[name], grid(perturbed)) > 10,
                'winding perturbation not detected',
              );
            }
            if (name === 'bars') {
              const perturbed = await raster(scene, markup.replaceAll('#2563eb', '#dc2626'));
              check(
                mismatches(fixtures[name], grid(perturbed)) > 8,
                'bar color perturbation not detected',
              );
            }
          }
          // Exercise actual modular built entry imports, Canvas export, and keyboard events.
          const chart = new Chart('#host', {
            ...common,
            type: 'bar',
            id: 'modular',
            labels: ['A', 'B'],
            data: [10, 20],
            aria: { keyboard: true, dataTable: true },
            interaction: { selection: 'single' },
          });
          try {
            let clicked = -1;
            chart.on('click', (event) => {
              clicked = event.dataIndex;
            });
            await chart.flush();
            check(host.querySelectorAll('tbody tr').length === 2, 'modular table coverage');
            check(host.querySelector('canvas').width === 800 * dpr, 'modular DPR');
            host.focus();
            // Keyboard dispatch uses a genuine browser KeyboardEvent, not a mock host.
            const Keyboard = document.defaultView.KeyboardEvent;
            host.dispatchEvent(new Keyboard('keydown', { key: 'End', bubbles: true }));
            host.dispatchEvent(new Keyboard('keydown', { key: 'Enter', bubbles: true }));
            await chart.flush();
            check(clicked === 1, 'modular keyboard activation');
            check(
              host.querySelector('[aria-live="polite"]').textContent.includes('selected'),
              'modular selection announcement',
            );
            check((await chart.export('svg')).includes('<svg'), 'modular export');
          } finally {
            chart.dispose();
          }
          check(host.children.length === 0, 'modular disposal');
          return { fixtures, parity };
        },
        { dpr, baseline, standalone, seriesCases },
      );
      reports.push(result);
    } finally {
      await page.close();
    }
  }
});
if (record) {
  // Intersect the two DPR grids: retain regions stable at both DPRs and in both renderers.
  const [a, b] = reports.map((report) => report.fixtures);
  const fixtures = Object.fromEntries(
    Object.entries(a).map(([name, rows]) => [
      name,
      rows.map((row, y) => [...row].map((key, x) => (key === b[name][y][x] ? key : '.')).join('')),
    ]),
  );
  console.log(JSON.stringify(fixtures, null, 2));
} else {
  for (const [i, report] of reports.entries()) {
    console.log('DPR ' + (i + 1) + ' geometry pixel parity: ' + JSON.stringify(report.parity));
  }
  assert.equal(reports.length, 2);
  console.log(
    Object.keys(seriesCases).length +
      ' series passed live SVG, keyboard and table checks at both pixel densities.',
  );
  if (standalone)
    console.log('Standalone and package Canvas and SVG output matched at both pixel densities.');
  console.log('Pixel baselines, perturbation checks and modular accessibility passed.');
}
