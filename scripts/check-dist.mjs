// Zero-dependency built-artifact smoke test. Verifies:
// 1. Package metadata files required for npm tarballs exist (README.md, LICENSE).
// 2. Built `dist/index.d.{ts,cts}` never advertise runtime value exports absent from `dist/index.{js,cjs}`.
// 3. Built `dist/internal.{js,cjs}` load cleanly in both ESM and CJS with matching core runtime exports.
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

const indexEsm = await import(new URL('dist/index.js', coreDir).href);
const indexCjs = require(fileURLToPath(new URL('dist/index.cjs', coreDir)));
const indexEsmKeys = Object.keys(indexEsm).sort();
const indexCjsKeys = Object.keys(indexCjs).sort();
assert.deepEqual(
  indexEsmKeys,
  indexCjsKeys,
  `ESM/CJS export mismatch on index entry: ${indexEsmKeys.join(',')} vs ${indexCjsKeys.join(',')}`,
);

for (const dtsFile of ['dist/index.d.ts', 'dist/index.d.cts']) {
  const dts = readFileSync(new URL(dtsFile, coreDir), 'utf8');
  const valueExports = declaredValueExports(dts);
  for (const name of valueExports) {
    assert.ok(
      name in indexEsm && name in indexCjs,
      `${dtsFile} exports runtime value '${name}', which is missing from built JS/CJS entry`,
    );
  }
  // Ensure pre-alpha type-only contract does not leak private hashed chunk imports.
  assert.ok(
    !/from\s+['"]\.\/ordinate-api\.d-/.test(dts),
    `${dtsFile} imports private hashed chunk`,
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
  `ok   dist smoke check: index (${indexEsmKeys.length} value exports), internal (${Object.keys(internalEsm).length} ESM exports), README.md + LICENSE present`,
);
