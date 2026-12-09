import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export function readSizePolicy() {
  return JSON.parse(
    readFileSync(new URL('../packages/core/size-policy.json', import.meta.url), 'utf8'),
  );
}

// Missing or extra entries must not silently disable a check.
export function assertSameKeys(actual, expected, label) {
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), label);
}

export function evaluateSize(actual, baseline, ceiling, growthBytes) {
  for (const [name, value] of Object.entries({ actual, baseline, ceiling, growthBytes })) {
    assert.ok(Number.isSafeInteger(value) && value >= 0, `Invalid ${name}: ${value}`);
  }
  assert.ok(baseline <= ceiling, 'Baseline cannot exceed absolute ceiling');
  const delta = actual - baseline;
  const ceilingRoom = ceiling - actual;
  const growthRoom = growthBytes - delta;
  return {
    ok: ceilingRoom >= 0 && growthRoom >= 0,
    delta,
    ceilingRoom,
    growthRoom,
    headroom: Math.min(ceilingRoom, growthRoom),
  };
}
