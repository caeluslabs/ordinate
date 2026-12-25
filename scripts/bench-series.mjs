/* global window, document */
// Run after pnpm build. Use --line-only for a CPU profile of the record-line compiler.
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  Chart,
  compileScene,
  createApproximateMeasurer,
  createRegistry,
  layoutChart,
  normalizeOptions,
  prepareData,
} from '../packages/core/dist/internal.js';

const config = { width: 800, height: 400, measurer: createApproximateMeasurer() };
const list = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const value = (i) => 50 + 20 * Math.sin(i * 0.05);

function* fixtures(n) {
  const labels = list(n, String);
  const data = list(n, value);
  const pairs = data.map((y, i) => [i, y]);
  const ranges = data.map((y, i) => [labels[i], y - 5, y + 5]);
  yield { type: 'line', data: pairs };
  yield { type: 'scatter', data: pairs };
  yield { type: 'bar', labels, data };
  yield { type: 'rangeBar', data: ranges };
  yield { type: 'rangeArea', data: ranges };
  yield { type: 'candlestick', data: data.map((y, i) => [labels[i], y, y + 4, y - 4, y + 2]) };
  yield { type: 'waterfall', labels, data: data.map((y) => y - 50) };
  yield { type: 'boxplot', labels, data: data.map((y) => [y, y + 1, y - 1, y + 4, y - 4]) };
  yield { type: 'heatmap', labels, data };
  yield { type: 'histogram', data, bins: 50 };
  // Use a bounded category count for polar charts.
  if (n === 1000) {
    yield { type: 'pie', labels: labels.slice(0, 50), data: data.slice(0, 50) };
    yield { type: 'radar', labels: labels.slice(0, 50), data: data.slice(0, 50) };
    yield { type: 'gauge', data: [50] };
  }
}

function stats(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const p = (x) => Number(sorted[Math.ceil(x * sorted.length) - 1].toFixed(3));
  return { p50: p(0.5), p95: p(0.95) };
}

function run(raw) {
  const input = { animation: false, legend: false, locale: 'en-US', ...raw };
  const samples = [];
  let anchors;
  for (let i = -3; i < 15; i++) {
    const start = performance.now();
    const opts = normalizeOptions(input);
    const normalized = performance.now();
    const data = prepareData(opts);
    const prepared = performance.now();
    const layout = layoutChart(opts, data, config);
    const laidOut = performance.now();
    const out = compileScene(opts, data, { ...config, layout });
    const end = performance.now();
    anchors = out.anchors.length;
    assert.equal(anchors, raw.bins ?? raw.data.length, raw.type);
    if (i >= 0)
      samples.push([
        normalized - start,
        prepared - normalized,
        laidOut - prepared,
        end - laidOut,
        end - start,
      ]);
  }
  const stages = ['normalize', 'prepare', 'layout', 'compile', 'total'];
  return {
    type: raw.type,
    inputs: raw.data.length,
    anchors,
    ...Object.fromEntries(stages.map((stage, i) => [stage, stats(samples.map((row) => row[i]))])),
  };
}

async function allFamilies() {
  const { map } = await import('../packages/core/dist/geo.js');
  const val = (i) => 50 + 20 * Math.sin(i * 0.05) + (i % 7) * 2;
  const makeTree = (branching, depth, prefix = 'n') =>
    depth === 0
      ? { name: prefix, value: 10 + ((prefix.length * 7) % 50) }
      : {
          name: prefix,
          children: list(branching, (i) => makeTree(branching, depth - 1, `${prefix}-${i}`)),
        };
  const makeNetwork = (n) => ({
    nodes: list(n, (i) => ({
      id: `n${i}`,
      name: `Node ${i}`,
      group: `g${i % 5}`,
      value: 5 + (i % 15),
    })),
    links: list(n * 2, (i) => ({
      source: `n${i % n}`,
      target: `n${(i * 7 + 3) % n}`,
      value: 1 + (i % 5),
    })).filter((l) => l.source !== l.target),
  });
  const makeSankey = (cols, perCol) => {
    const nodes = [];
    const links = [];
    for (let c = 0; c < cols; c++) {
      for (let i = 0; i < perCol; i++) nodes.push({ id: `c${c}_${i}`, name: `C${c}-${i}` });
    }
    for (let c = 0; c < cols - 1; c++) {
      for (let i = 0; i < perCol; i++) {
        links.push({ source: `c${c}_${i}`, target: `c${c + 1}_${i}`, value: 10 + i });
        links.push({
          source: `c${c}_${i}`,
          target: `c${c + 1}_${(i + 1) % perCol}`,
          value: 5 + (i % 7),
        });
      }
    }
    return { nodes, links };
  };
  const makeGeo = (n) => {
    const cols = Math.ceil(Math.sqrt(n));
    return {
      type: 'FeatureCollection',
      features: list(n, (i) => {
        const x = (i % cols) * 10 - 100;
        const y = Math.floor(i / cols) * 10 - 50;
        return {
          type: 'Feature',
          id: `R${i}`,
          properties: { name: `Region ${i}` },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [x, y],
                [x + 9, y],
                [x + 9, y + 9],
                [x, y + 9],
                [x, y],
              ],
            ],
          },
        };
      }),
    };
  };
  const cases = [
    ['treemap-5x3', { type: 'treemap', data: makeTree(5, 3) }, 156, 125],
    ['treemap-10x3', { type: 'treemap', data: makeTree(10, 3) }, 1111, 1000],
    ['sunburst-5x3', { type: 'sunburst', data: makeTree(5, 3) }, 156, 155],
    ['icicle-5x3', { type: 'icicle', data: makeTree(5, 3) }, 156, 156],
    ['tree-5x3', { type: 'tree', data: makeTree(5, 3) }, 156, 156],
    ['pack-5x3', { type: 'pack', data: makeTree(5, 3) }, 156, 156],
    [
      'pack-wide-80',
      {
        type: 'pack',
        data: {
          name: 'root',
          children: list(80, (i) => ({ name: `c${i}`, value: 10 + (i % 20) * 5 })),
        },
      },
      81,
      81,
    ],
    ['sankey-5x15', { type: 'sankey', data: makeSankey(5, 15) }, 75, 75],
    ['network-100n', { type: 'network', data: makeNetwork(100) }, 100, 100],
    ['network-300n', { type: 'network', data: makeNetwork(300) }, 300, 300],
    [
      'chord-25',
      {
        type: 'chord',
        data: {
          names: list(25, (i) => `G${i}`),
          matrix: list(25, (i) => list(25, (j) => (i === j ? 0 : ((i + j) % 7) * 5))),
        },
      },
      25,
      25,
    ],
    [
      'contour-2k',
      {
        type: 'contour',
        data: list(2000, (i) => [Math.sin(i * 0.13) * 50 + 50, Math.cos(i * 0.17) * 50 + 50]),
      },
      2000,
      7,
    ],
    [
      'contour-10k',
      {
        type: 'contour',
        data: list(10000, (i) => [Math.sin(i * 0.13) * 50 + 50, Math.cos(i * 0.17) * 50 + 50]),
      },
      10000,
      7,
    ],
    [
      'hexbin-10k',
      {
        type: 'hexbin',
        data: list(10000, (i) => [Math.sin(i * 0.13) * 50 + 50, Math.cos(i * 0.17) * 50 + 50]),
      },
      10000,
      null,
    ],
    [
      'violin-10x2k',
      {
        type: 'violin',
        labels: list(10, (i) => `G${i}`),
        data: list(10, (g) => list(2000, (i) => val(i + g * 13))),
      },
      10,
      10,
    ],
    ['density-20k', { type: 'density', data: list(20000, val) }, 20000, 25],
    [
      'parallel-2kx6',
      {
        type: 'parallel',
        dimensions: ['a', 'b', 'c', 'd', 'e', 'f'],
        data: list(2000, (i) => ({
          name: `R${i}`,
          group: `G${i % 4}`,
          values: {
            a: val(i),
            b: val(i + 1),
            c: val(i + 2),
            d: val(i + 3),
            e: val(i + 4),
            f: val(i + 5),
          },
        })),
      },
      2000,
      2000,
    ],
    [
      'streamgraph-5x2k',
      {
        type: 'streamgraph',
        data: {
          labels: list(2000, (i) => `T${i}`),
          series: list(5, (s) => ({
            name: `S${s}`,
            values: list(2000, (i) => 10 + Math.abs(Math.sin(i * 0.1 + s) * 30)),
          })),
        },
      },
      5,
      5,
    ],
    [
      'gantt-200',
      {
        type: 'gantt',
        data: list(200, (i) => ({
          id: `t${i}`,
          name: `Task ${i}`,
          start: i * 86400000,
          end: (i + 5) * 86400000,
          progress: (i % 100) / 100,
          ...(i > 0 ? { dependsOn: [`t${i - 1}`] } : {}),
        })),
      },
      200,
      200,
    ],
    [
      'timeline-500',
      {
        type: 'timeline',
        data: list(500, (i) => ({ date: i * 86400000, title: `Event ${i}` })),
      },
      500,
      500,
    ],
    [
      'calendar-365',
      {
        type: 'calendar',
        data: list(365, (i) => [
          new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
          i % 30,
        ]),
      },
      365,
      365,
    ],
    [
      'marimekko-50x5',
      {
        type: 'marimekko',
        data: list(50, (i) => ({
          name: `C${i}`,
          segments: list(5, (j) => ({ name: `S${j}`, value: 10 + ((i + j) % 20) })),
        })),
      },
      50,
      250,
    ],
    [
      'waffle-10',
      { type: 'waffle', data: list(10, (i) => ({ name: `L${i}`, value: 10 + i * 5 })) },
      10,
      10,
    ],
    [
      'funnel-50',
      { type: 'funnel', labels: list(50, (i) => `S${i}`), data: list(50, (i) => 1000 - i * 15) },
      50,
      50,
    ],
    [
      'bullet-50',
      {
        type: 'bullet',
        data: list(50, (i) => ({
          name: `K${i}`,
          value: 60 + (i % 30),
          target: 80,
          ranges: [50, 75, 100],
        })),
      },
      50,
      50,
    ],
    [
      'dumbbell-500',
      {
        type: 'dumbbell',
        data: list(500, (i) => ({ name: `D${i}`, start: 20 + (i % 20), end: 60 + (i % 30) })),
      },
      500,
      500,
    ],
    [
      'errorBar-1k',
      {
        type: 'errorBar',
        data: list(1000, (i) => ({ x: `E${i}`, value: val(i), low: val(i) - 5, high: val(i) + 5 })),
      },
      1000,
      1000,
    ],
    [
      'polarBar-50',
      { type: 'polarBar', labels: list(50, (i) => `P${i}`), data: list(50, val) },
      50,
      50,
    ],
    [
      'radialBar-30',
      { type: 'radialBar', labels: list(30, (i) => `R${i}`), data: list(30, val) },
      30,
      30,
    ],
    [
      'ohlc-10k',
      {
        type: 'ohlc',
        data: list(10000, (i) => [String(i), val(i), val(i) + 4, val(i) - 4, val(i) + 2]),
      },
      10000,
      10000,
    ],
    [
      'venn-3sets',
      {
        type: 'venn',
        data: [
          { sets: ['A'], value: 100 },
          { sets: ['B'], value: 80 },
          { sets: ['C'], value: 60 },
          { sets: ['A', 'B'], value: 30 },
          { sets: ['A', 'C'], value: 20 },
          { sets: ['B', 'C'], value: 15 },
          { sets: ['A', 'B', 'C'], value: 8 },
        ],
      },
      7,
      7,
    ],
    [
      'map-200',
      {
        type: 'map',
        data: {
          geo: makeGeo(200),
          values: list(200, (i) => ({ id: `R${i}`, value: i })),
        },
      },
      200,
      200,
    ],
  ];
  const stages = ['normalize', 'prepare', 'layout', 'compile', 'total'];
  const out = [];
  for (const [label, raw, inputs, expectedAnchors] of cases) {
    const input = { animation: false, legend: false, locale: 'en-US', ...raw };
    if (raw.type === 'map') {
      const totals = [];
      let anchors = 0;
      const registry = createRegistry();
      registry.use([map]);
      for (let i = -2; i < 9; i++) {
        let flushTask = null;
        const host = {
          element: {},
          devicePixelRatio: 1,
          measure: () => ({ width: 800, height: 400 }),
          observeResize: () => () => {},
          setTooltip() {},
          bindPointer: () => () => {},
        };
        const adapter = {
          measurer: config.measurer,
          mount() {},
          render(scene) {
            let count = 0;
            const walk = (n) => {
              if (n.ref) count++;
              if (n.children) for (const c of n.children) walk(c);
            };
            if (scene.root) walk(scene.root);
            anchors = count;
          },
          resize() {},
          hitTest: () => null,
          toBlob: async () => ({}),
          dispose() {},
        };
        const start = performance.now();
        const chart = new Chart('#bench', input, undefined, {
          adapter,
          host,
          registry,
          schedule: (fn) => {
            flushTask = fn;
            return () => {
              flushTask = null;
            };
          },
        });
        if (flushTask) flushTask();
        const end = performance.now();
        chart.dispose();
        if (i >= 0) totals.push(end - start);
      }
      out.push({
        label,
        type: raw.type,
        inputs,
        anchors,
        total: stats(totals),
      });
      continue;
    }
    const samples = [];
    let anchors = 0;
    for (let i = -2; i < 9; i++) {
      const start = performance.now();
      const opts = normalizeOptions(input);
      const normalized = performance.now();
      const data = prepareData(opts);
      const prepared = performance.now();
      const layout = layoutChart(opts, data, config);
      const laidOut = performance.now();
      const compiled = compileScene(opts, data, { ...config, layout });
      const end = performance.now();
      anchors = compiled.anchors.length;
      if (expectedAnchors !== null) assert.equal(anchors, expectedAnchors, label);
      if (i >= 0) {
        samples.push([
          normalized - start,
          prepared - normalized,
          laidOut - prepared,
          end - laidOut,
          end - start,
        ]);
      }
    }
    out.push({
      label,
      type: raw.type,
      inputs,
      anchors,
      ...Object.fromEntries(stages.map((stage, i) => [stage, stats(samples.map((row) => row[i]))])),
    });
  }
  return out;
}

function lineOnly() {
  const n = 1_000_000;
  const opts = normalizeOptions({
    animation: false,
    data: list(n, (i) => ({ x: i, y: Math.sin(i * 0.05) * 50 + 50 })),
    series: [{ id: 's', type: 'line', encode: { x: 'x', y: 'y' } }],
  });
  const data = prepareData(opts);
  const options = { ...config, layout: layoutChart(opts, data, config) };
  const samples = [];
  for (let i = -5; i < 50; i++) {
    const start = performance.now();
    const out = compileScene(opts, data, options);
    const elapsed = performance.now() - start;
    assert.equal(out.anchors.length, n);
    if (i >= 0) samples.push(elapsed);
  }
  return { points: n, compile: stats(samples), samples };
}

async function browserSeries() {
  const { withBrowser } = await import('./browser-harness.mjs');
  const results = [];
  await withBrowser(async ({ browser, newPage, url }) => {
    const page = await newPage(2);
    try {
      await page.goto(url);
      await page.evaluate(async () => {
        window.Chart = (await import('/index.js')).Chart;
        await document.fonts.ready;
      });
      for (const n of [1000, 10000]) {
        for (const raw of fixtures(n)) {
          const samples = await page.evaluate(async (raw) => {
            const times = [];
            const host = document.querySelector('#host');
            for (let i = -2; i < 7; i++) {
              const start = performance.now();
              const chart = new window.Chart('#host', {
                animation: false,
                legend: false,
                locale: 'en-US',
                ...raw,
              });
              try {
                await chart.flush();
                const committed = performance.now();
                const canvas = host.querySelector('canvas');
                const pixels = canvas
                  .getContext('2d')
                  .getImageData(0, 0, canvas.width, canvas.height).data;
                const end = performance.now();
                if (!pixels.some((v, j) => j % 4 === 0 && v < 200))
                  throw new Error('empty ' + raw.type);
                if (i >= 0) times.push({ commit: committed - start, withReadback: end - start });
              } finally {
                chart.dispose();
              }
              if (host.childElementCount) throw new Error('leaked DOM for ' + raw.type);
            }
            return times;
          }, raw);
          results.push({
            type: raw.type,
            inputs: raw.data.length,
            commit: stats(samples.map((r) => r.commit)),
            withReadback: stats(samples.map((r) => r.withReadback)),
          });
        }
      }
      console.log(
        JSON.stringify(
          { browser: browser.version(), cpu: cpus()[0]?.model, units: 'ms', results },
          null,
          2,
        ),
      );
    } finally {
      await page.close();
    }
  });
}

if (process.argv.includes('--browser')) {
  await browserSeries();
} else if (process.argv.includes('--all-families')) {
  console.log(
    JSON.stringify(
      { node: process.version, cpu: cpus()[0]?.model, units: 'ms', results: await allFamilies() },
      null,
      2,
    ),
  );
} else {
  const results = process.argv.includes('--line-only')
    ? lineOnly()
    : [
        ...[1000, 10000].flatMap((n) => Array.from(fixtures(n), run)),
        run({ type: 'histogram', data: list(1_000_000, value), bins: 50 }),
      ];
  console.log(
    JSON.stringify({ node: process.version, cpu: cpus()[0]?.model, units: 'ms', results }, null, 2),
  );
}
