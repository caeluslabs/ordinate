import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyReport } from './performance-history.mjs';

test('compares matching stress runs, replaces reruns and bounds history', () => {
  const result = {
    points: 1_000_000,
    prepareData: { p50: 2 },
    compileScene: { p50: 20 },
    stages: { initial: { syncMs: { p50: 10 }, commitMs: { p50: 40 } } },
    heapBytes: { loaded: 1048576 },
    backingBytes: { loaded: 2048 },
  };
  const run = { results: [result], cpu: 'one', browser: '123', node: '22', platform: 'linux' };
  const first = historyReport([], run, run, 'a');
  assert.match(first.summary, /20.000 \| —/);
  const isolated = historyReport(first.history, run, { ...run, isolatedFixture: true }, 'c');
  assert.match(isolated.summary, /20.000 \| —/);
  const repeat = historyReport(isolated.history, run, { ...run, isolatedFixture: true }, 'd');
  assert.match(repeat.summary, /20.000 \| 20.000 \| 0.0%/);
  const next = historyReport(first.history, { ...run, cpu: 'two' }, run, 'b');
  assert.match(next.summary, /20.000 \| —/);
  result.compileScene.p50 = 30;
  const third = historyReport(next.history, run, run, 'b');
  assert.match(third.summary, /30.000 \| 20.000 \| 50.0%/);
  assert.equal(third.history.length, 2);
  assert.equal(historyReport(Array(105).fill(first.history[0]), run, run, 'c').history.length, 100);
  assert.throws(() => historyReport([], { results: [] }, run, 'a'));
});

test('tracks consumer gzip by toolchain independently of browser and CPU', () => {
  const run = {
    platform: 'linux',
    results: [
      {
        points: 1000000,
        prepareData: { p50: 1 },
        compileScene: { p50: 2 },
        stages: { initial: { syncMs: { p50: 3 }, commitMs: { p50: 4 } } },
        heapBytes: { loaded: 1 },
        backingBytes: { loaded: 2 },
      },
    ],
  };
  const report = (history, sha, gzip, esbuild = '1') =>
    historyReport(history, run, { ...run, browser: sha }, sha, {
      node: '22',
      esbuild,
      results: { root: { gzip }, sourceRoot: { gzip: 999 }, 'series-bar': { gzip: 123 } },
    });
  assert.deepEqual(report([], 'a', 67500).warnings, []);
  const seed = report([], 'seed', 67500);
  assert.deepEqual(report(seed.history, 'ok', 67756).warnings, []);
  assert.deepEqual(report(seed.history, 'reg', 67757).warnings, ['root grew by 257 B gzip']);
  const old = historyReport([], run, run, 'old');
  const first = report(old.history, 'a', 100);
  assert.match(first.summary, /root \| 100 \| —/);
  assert.doesNotMatch(first.summary, /sourceRoot/);
  const second = report(first.history, 'b', 110);
  assert.match(second.summary, /root \| 110 \| 100 \| \+10/);
  assert.match(report(second.history, 'c', 101).summary, /root \| 101 \| 105 \| -4/);
  assert.match(report(second.history, 'b', 99).summary, /root \| 99 \| 100 \| -1/);
  assert.match(report(second.history, 'c', 90, '2').summary, /series-bar \| 123 \| —/);
  assert.throws(() => report([], 'a', 0));
});

test('warns only on meaningful regressions against comparable main builds', () => {
  const run = {
    platform: 'linux',
    cpu: 'cpu',
    browser: '123',
    node: '22',
    results: [
      {
        points: 1000000,
        prepareData: { p50: 1 },
        compileScene: { p50: 10 },
        stages: { initial: { syncMs: { p50: 10 }, commitMs: { p50: 40 } } },
        heapBytes: { loaded: 30 * 1048576 },
        backingBytes: { loaded: 1048576 },
      },
    ],
  };
  const compare = (history, sha, ms = 5, cpu = 'cpu', gzip = 1000) =>
    historyReport(
      history,
      { ...run, cpu },
      run,
      sha,
      { node: '22', esbuild: '1', results: { root: { gzip } } },
      { marks: 20000, gc: true, reversed: { p50: ms } },
    );
  const a = compare([], 'a');
  const b = compare(a.history, 'b');
  expectNone(compare(b.history, 'c', 20));
  const c = compare(b.history, 'c');
  const line = run.results[0];
  line.compileScene.p50 = 12;
  line.prepareData.p50 = 1.99;
  line.heapBytes.loaded = 33 * 1048576;
  line.backingBytes.loaded = 3 * 1048576;
  expectNone(compare(c.history, 'pr', 6, 'cpu', 1256));
  line.compileScene.p50 = 12.1;
  line.heapBytes.loaded = 34 * 1048576;
  const pr = compare(c.history, 'pr', 7, 'cpu', 1257);
  assert.equal(pr.warnings.length, 4);
  for (const name of ['Compile line', 'Mounted JS heap', '20k reordered marks', 'root grew'])
    assert.ok(pr.warnings.some((w) => w.includes(name)));
  expectNone(compare(c.history, 'pr', 7, 'different'));
  expectNone(compare(c.history, 'c', 7));
  assert.match(pr.summary, /Performance warnings/);
  function expectNone(report) {
    assert.deepEqual(report.warnings, []);
  }
});

test('compares stream and zoom only after three matching interaction samples', () => {
  const run = {
    platform: 'linux',
    cpu: 'test',
    node: '22',
    browser: '123',
    results: [
      {
        points: 1000000,
        prepareData: { p50: 2 },
        compileScene: { p50: 3 },
        stages: { initial: { syncMs: { p50: 1 }, commitMs: { p50: 3 } } },
        heapBytes: { loaded: 100 },
        backingBytes: { loaded: 200 },
      },
    ],
  };
  const compare = (history, sha, ms, rate = 10000) =>
    historyReport(history, run, run, sha, undefined, undefined, {
      stream: {
        browser: '123',
        achievedPointsPerSec: rate,
        targetPointsPerSec: 10000,
        commitMs: { p95: ms },
        frameIntervalMs: { p95: 17 },
      },
      zoom: {
        browser: '123',
        workloads: [{ name: 'line', wheelZoom: { p95: ms }, dragPan: { p95: ms } }],
      },
    });
  const legacy = historyReport([], run, run, 'legacy');
  const a = compare(legacy.history, 'a', 2);
  const b = compare(a.history, 'b', 2);
  assert.deepEqual(compare(b.history, 'pr', 5, 7000).warnings, []);
  const c = compare(b.history, 'c', 2);
  const result = compare(c.history, 'pr', 5, 7000);
  for (const label of ['Stream 10k', 'Stream commit', 'Wheel zoom line', 'Drag pan line'])
    assert.ok(result.warnings.some((w) => w.startsWith(label)));
  assert.deepEqual(compare(c.history, 'pr', 2).warnings, []);
  assert.throws(() => compare(c.history, 'pr', 2, 0));
});
