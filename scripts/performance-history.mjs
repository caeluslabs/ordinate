import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

export function historyReport(history, node, browser, sha) {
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
    const values = comparable
      .map((r) => r.metrics[key])
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    const mid = values.length >> 1;
    const baseline = values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
    const delta = baseline > 0 ? ((value / baseline - 1) * 100).toFixed(1) + '%' : '—';
    summary.push(
      `| ${key} | ${value.toFixed(3)} | ${values.length ? baseline.toFixed(3) : '—'} | ${delta} |`,
    );
  }
  return {
    history: [...prior, { sha, environment, timestamp: browser.timestamp, metrics }].slice(-100),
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
  );
  writeFileSync('history.json', JSON.stringify(report.history, null, 2) + '\n');
  console.log(report.summary);
}
