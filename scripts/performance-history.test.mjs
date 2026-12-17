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
