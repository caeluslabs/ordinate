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
