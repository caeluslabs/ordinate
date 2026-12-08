// Zero-dependency built-artifact smoke test. Verifies:
// 1. Package metadata files required for npm tarballs exist (README.md, LICENSE).
// 2. Built `dist/index.{js,cjs}` expose the exact expected public runtime surface and match `.d.{ts,cts}`.
// 3. Built `dist/index.d.{ts,cts}` do not leak internal-only types or private hashed chunk imports.
// 4. Built `dist/internal.{js,cjs}` load cleanly in both ESM and CJS with core runtime exports.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const coreDir = new URL('../packages/core/', import.meta.url);
const require = createRequire(import.meta.url);

for (const required of ['README.md', 'LICENSE', 'package.json']) {
  const target = new URL(required, coreDir);
  assert.ok(existsSync(target), `Missing required package file: packages/core/${required}`);
}

/** Extracts non-type value export identifiers from a bundled `.d.ts` / `.d.cts` file. */
function declaredValueExports(dts) {
  const names = new Set();
  const braceRe = /^export\s+\{([^}]+)\}(?:\s*from\s*['"][^'"]+['"])?;?$/gm;
  let m;
  while ((m = braceRe.exec(dts)) !== null) {
    for (const part of m[1].split(',')) {
      const trimmed = part.trim();
      if (!trimmed || trimmed.startsWith('type ')) continue;
      const asParts = trimmed.split(/\s+as\s+/);
      names.add((asParts[1] ?? asParts[0]).trim());
    }
  }
  const declRe = /^export\s+(?:declare\s+)?(?:class|function|const|let|var|enum)\s+(\w+)/gm;
  while ((m = declRe.exec(dts)) !== null) {
    names.add(m[1]);
  }
  return [...names].sort();
}

const EXPECTED_PUBLIC_EXPORTS = ['Chart', 'OrdinateError', 'defineOptions', 'token'];
const FORBIDDEN_INTERNAL_TYPES = [
  'ChartServices',
  'GraphicsAdapter',
  'HostEnvironment',
  'ScheduleFn',
  'AriaHostState',
  'TooltipState',
  'SceneNode',
];

const indexEsm = await import(new URL('dist/index.js', coreDir).href);
const indexCjs = require(fileURLToPath(new URL('dist/index.cjs', coreDir)));
const indexEsmKeys = Object.keys(indexEsm).sort();
const indexCjsKeys = Object.keys(indexCjs).sort();
assert.deepEqual(indexEsmKeys, EXPECTED_PUBLIC_EXPORTS, 'Unexpected ESM exports on dist/index.js');
assert.deepEqual(indexCjsKeys, EXPECTED_PUBLIC_EXPORTS, 'Unexpected CJS exports on dist/index.cjs');

for (const dtsFile of ['dist/index.d.ts', 'dist/index.d.cts']) {
  const dts = readFileSync(new URL(dtsFile, coreDir), 'utf8');
  const valueExports = declaredValueExports(dts);
  assert.deepEqual(
    valueExports,
    EXPECTED_PUBLIC_EXPORTS,
    `${dtsFile} value exports must match built JS/CJS entry`,
  );
  assert.ok(
    !/from\s+['"]\.\/ordinate-api\.d-/.test(dts),
    `${dtsFile} imports private hashed chunk`,
  );
  for (const leaked of FORBIDDEN_INTERNAL_TYPES) {
    assert.ok(
      !new RegExp(`\\b${leaked}\\b`).test(dts),
      `${dtsFile} leaked internal type '${leaked}'`,
    );
  }
}

// Exercise public runtime bindings in both ESM and CJS builds.
for (const [label, mod] of [
  ['ESM', indexEsm],
  ['CJS', indexCjs],
]) {
  assert.equal(mod.token('accent-1', 0.5), '$accent-1/50', `${label} token() failed`);
  const sample = { type: 'bar', data: [1, 2, 3] };
  assert.equal(mod.defineOptions(sample), sample, `${label} defineOptions() failed`);
  const err = new mod.OrdinateError('invalid-option', 'bad', { path: 'axes.y.min' });
  assert.ok(err instanceof Error && err instanceof mod.OrdinateError);
  assert.equal(err.code, 'invalid-option');
  assert.equal(err.path, 'axes.y.min');
  assert.throws(
    () => new mod.Chart('#missing', sample),
    (thrown) => thrown instanceof mod.OrdinateError && thrown.code === 'unsupported',
    `${label} Chart selector in Node should throw OrdinateError('unsupported')`,
  );
}

const internalEsm = await import(new URL('dist/internal.js', coreDir).href);
const internalCjs = require(fileURLToPath(new URL('dist/internal.cjs', coreDir)));
for (const sym of [
  'Chart',
  'OrdinateError',
  'defineOptions',
  'token',
  'normalizeOptions',
  'prepareData',
  'layoutChart',
  'compileScene',
  'reconcileScene',
  'toSvg',
  'hitTest',
]) {
  assert.equal(typeof internalEsm[sym], 'function', `dist/internal.js missing '${sym}'`);
  assert.equal(typeof internalCjs[sym], 'function', `dist/internal.cjs missing '${sym}'`);
}

console.log(
  `ok   dist smoke check: index (${indexEsmKeys.join(', ')}), internal (${Object.keys(internalEsm).length} ESM exports), README.md + LICENSE present`,
);
