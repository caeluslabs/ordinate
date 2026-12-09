import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertSameKeys, evaluateSize } from './size-policy.mjs';

test('allows exact budget boundaries and reductions', () => {
  assert.deepEqual(evaluateSize(110, 100, 120, 10), {
    ok: true,
    delta: 10,
    ceilingRoom: 10,
    growthRoom: 0,
    headroom: 0,
  });
  assert.equal(evaluateSize(120, 100, 120, 30).ok, true);
  assert.equal(evaluateSize(90, 100, 120, 0).ok, true);
});

test('rejects cumulative growth even below the absolute ceiling', () => {
  const result = evaluateSize(111, 100, 120, 10);
  assert.equal(result.ok, false);
  assert.equal(result.headroom, -1);
  assert.equal(result.ceilingRoom, 9);
});

test('rejects absolute ceiling overflow even within the growth allowance', () => {
  const result = evaluateSize(121, 100, 120, 30);
  assert.equal(result.ok, false);
  assert.equal(result.ceilingRoom, -1);
  assert.equal(result.growthRoom, 9);
});

test('rejects invalid sizes and baseline configuration', () => {
  for (const value of [-1, 1.5, NaN, Infinity, '100', undefined]) {
    assert.throws(() => evaluateSize(100, 100, 120, value));
  }
  assert.throws(() => evaluateSize(100, 121, 120, 10));
});

test('requires exact fixture coverage irrespective of key order', () => {
  assert.doesNotThrow(() => assertSameKeys({ b: 1, a: 2 }, { a: 0, b: 0 }, 'fixtures'));
  assert.throws(() => assertSameKeys({ a: 1 }, { a: 0, b: 0 }, 'fixtures'));
  assert.throws(() => assertSameKeys({ a: 1, c: 2 }, { a: 0 }, 'fixtures'));
});
