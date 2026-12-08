// Reproducible #43 overlay benchmark against built ESM. Timings are in milliseconds.
import { performance } from 'node:perf_hooks';
import { hitTest, linkHitTestScene } from '../packages/core/dist/internal.js';

function measure(setup, run, iterations = 15) {
  const samples = [];
  for (let i = -3; i < iterations; i++) {
    const input = setup();
    const start = performance.now();
    run(input);
    if (i >= 0) samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return {
    p50: Number(samples[Math.ceil(samples.length * 0.5) - 1].toFixed(4)),
    p95: Number(samples[Math.ceil(samples.length * 0.95) - 1].toFixed(4)),
  };
}

function bench(n) {
  const nodes = Array.from({ length: n }, (_, i) => ({
    kind: 'circle',
    cx: (i % 400) * 6,
    cy: Math.floor(i / 400) * 6,
    r: 2,
    ref: { seriesId: 's', dataIndex: i },
  }));
  const scene = (children) => ({
    width: 2400,
    height: Math.ceil(n / 400) * 6,
    root: { kind: 'group', children },
  });
  const source = scene(nodes);
  hitTest(source, 0, 0);
  const baseBuild = measure(
    () => scene(nodes),
    (target) => hitTest(target, 0, 0),
  );
  const styleOnly = measure(
    () => scene(nodes.map((node, i) => (i === 0 ? { ...node, style: { opacity: 0.5 } } : node))),
    (target) => linkHitTestScene(target, source),
  );
  const overlays = [1, 64, 1000, 10000].map((changed) => {
    const target = () => scene(nodes.map((node, i) => (i < changed ? { ...node, r: 3 } : node)));
    const linked = () => {
      const s = target();
      linkHitTestScene(s, source);
      return s;
    };
    const link = measure(target, (s) => linkHitTestScene(s, source));
    const firstQuery = measure(linked, (s) => hitTest(s, 2.5, 0));
    const cached = linked();
    hitTest(cached, 2.5, 0);
    const batch = measure(
      () => cached,
      (s) => {
        for (let i = 0; i < 1000; i++) hitTest(s, (i % 400) * 6 + 2.5, 0);
      },
    );
    return { changed, link, firstQuery, cached1000Queries: batch };
  });
  return { marks: n, baseBuild, styleOnly, overlays };
}

console.log(
  JSON.stringify(
    {
      node: process.version,
      platform: `${process.platform}/${process.arch}`,
      units: 'ms; cached1000Queries is a batch of 1000 lookups',
      results: [10000, 100000].map(bench),
    },
    null,
    2,
  ),
);
