import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

function median(values) {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

export function historyReport(history, node, browser, sha, bundles) {
  const line = node.results.find((r) => r.points === 1_000_000);
  const canvas = browser.results.find((r) => r.points === 1_000_000);
  assert.ok(line && canvas, 'Both stress reports must include one million points');
  const metrics = {
    'Prepare records (ms)': line.prepareData.p50,
    'Compile line (ms)': line.compileScene.p50,
    'Initial sync (ms)': canvas.stages.initial.syncMs.p50,
    'Mounted JS heap (MiB)': canvas.heapBytes.loaded / 1048576,
    'Mounted backing storage (MiB)': canvas.backingBytes.loaded / 1048576,
  };
  for (const [name, stage] of Object.entries(canvas.stages))
    metrics[name + ' commit (ms)'] = stage.commitMs.p50;
  const environment = [
    node.platform,
    node.cpu,
    node.node,
    browser.browser,
    ...(browser.isolatedFixture ? ['isolated fixture'] : []),
  ].join(' / ');
  const prior = history.filter((r) => r.sha !== sha);
  const comparable = prior.filter((r) => r.environment === environment).slice(-5);
  const summary = [
    '## Million-point performance',
    environment,
    '',
    'Medians compared with up to five previous main builds on matching hardware and runtime versions. Positive change means slower or larger. Timings are informational.',
    '',
    '| Metric | Current | Previous median | Change |',
    '| --- | ---: | ---: | ---: |',
  ];
  for (const [key, value] of Object.entries(metrics)) {
    assert.ok(Number.isFinite(value) && value >= 0, key);
    const values = comparable.map((r) => r.metrics[key]).filter(Number.isFinite);
    const baseline = median(values);
    const delta = baseline > 0 ? ((value / baseline - 1) * 100).toFixed(1) + '%' : '—';
    summary.push(
      `| ${key} | ${value.toFixed(3)} | ${values.length ? baseline.toFixed(3) : '—'} | ${delta} |`,
    );
  }
  const entry = { sha, environment, timestamp: browser.timestamp, metrics };
  if (bundles) {
    assert.ok(
      bundles.node && bundles.esbuild && bundles.results.root,
      'Missing bundle toolchain or root',
    );
    const toolchain = [node.platform, bundles.node, bundles.esbuild].join(' / ');
    const previous = prior.filter((r) => r.bundles?.toolchain === toolchain).slice(-5);
    const gzip = {};
    summary.push(
      '',
      '## Consumer bundle trends (gzip bytes)',
      toolchain,
      '',
      'Compared with up to five previous main builds using the same platform, Node and esbuild. Each row is a complete fixture.',
      '',
      '| Fixture | Current | Previous median | Change |',
      '| --- | ---: | ---: | ---: |',
    );
    for (const [name, result] of Object.entries(bundles.results)) {
      if (name.startsWith('source')) continue;
      const bytes = result.gzip;
      assert.ok(Number.isSafeInteger(bytes) && bytes > 0, name);
      gzip[name] = bytes;
      const baseline = median(previous.map((r) => r.bundles.gzip[name]).filter(Number.isFinite));
      const delta = bytes - baseline;
      summary.push(
        `| ${name} | ${bytes} | ${baseline || '—'} | ${baseline ? (delta > 0 ? '+' : '') + delta : '—'} |`,
      );
    }
    entry.bundles = { toolchain, gzip };
  }
  return {
    history: [...prior, entry].slice(-100),
    summary: summary.join('\n'),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const previous = 'previous/history.json';
  const report = historyReport(
    existsSync(previous) ? read(previous) : [],
    read('headless.json'),
    read('browser-performance.json'),
    process.env.GITHUB_SHA,
    read('bundles.json'),
  );
  writeFileSync('history.json', JSON.stringify(report.history, null, 2) + '\n');
  console.log(report.summary);
}
