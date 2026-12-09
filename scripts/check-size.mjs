// Zero-dependency bundle budget. Measures gzip size of each built ESM entry including all
// transitively imported local code-split chunks (`./chunk-*.js`) so split entries are budgeted honestly.
// Enforce both the absolute ceiling and cumulative growth from a reviewed baseline.
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { assertSameKeys, evaluateSize, readSizePolicy } from './size-policy.mjs';

const budgets = JSON.parse(
  readFileSync(new URL('../packages/core/size-budget.json', import.meta.url), 'utf8'),
);

const policy = readSizePolicy();
assertSameKeys(budgets, policy.entries, 'Entry budget and baseline keys must match');
const pkg = JSON.parse(
  readFileSync(new URL('../packages/core/package.json', import.meta.url), 'utf8'),
);
const publicEntries = Object.fromEntries(
  Object.values(pkg.exports)
    .map((entry) => {
      const target = entry?.import ?? entry;
      return typeof target === 'string' ? target : target?.default;
    })
    .filter((target) => typeof target === 'string' && /^\.\/.*\.(?:js|mjs)$/.test(target))
    .map((target) => [target.slice(2), true]),
);
assertSameKeys(budgets, publicEntries, 'Every exported ESM entry requires a budget');
const growthLimit = policy.entryGrowthBytes;

function collectReachableBuffers(entryUrl) {
  const seen = new Set();
  const queue = [resolve(fileURLToPath(entryUrl))];
  const parts = [];
  const importRe = /(?:import|export)\s*(?:[^'"]*from\s*)?['"](\.\/[^'"]+\.js)['"]/g;

  while (queue.length > 0) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    const raw = readFileSync(file);
    parts.push(raw);
    const code = raw.toString('utf8');
    let match;
    while ((match = importRe.exec(code)) !== null) {
      queue.push(resolve(dirname(file), match[1]));
    }
  }
  return { raw: Buffer.concat(parts), files: [...seen] };
}

let failed = false;
for (const [file, limitBytes] of Object.entries(budgets)) {
  const entryUrl = new URL(`../packages/core/${file}`, import.meta.url);
  const { raw, files } = collectReachableBuffers(entryUrl);
  const size = gzipSync(raw, { level: 9 }).length;
  const baseline = policy.entries[file];
  const { ok, delta: growth, headroom } = evaluateSize(size, baseline, limitBytes, growthLimit);
  failed ||= !ok;
  const chunkNote = files.length > 1 ? ` (${files.length} files)` : '';
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${file}: ${size} B gzip / ${raw.length} B raw${chunkNote} (ceiling ${limitBytes} B, baseline ${baseline} B, delta ${growth} B, growth limit ${growthLimit} B, effective headroom ${headroom} B)`,
  );
  console.log(`  reachable files: ${files.map((file) => basename(file)).join(', ')}`);
}
process.exit(failed ? 1 : 0);
