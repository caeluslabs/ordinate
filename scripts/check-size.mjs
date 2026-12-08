// Zero-dependency bundle budget. Measures gzip size of each built ESM entry including all
// transitively imported local code-split chunks (`./chunk-*.js`) so split entries are budgeted honestly.
// Raise a budget deliberately, in the same PR that justifies it.
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const budgets = JSON.parse(
  readFileSync(new URL('../packages/core/size-budget.json', import.meta.url), 'utf8'),
);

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
  return { raw: Buffer.concat(parts), chunkCount: seen.size };
}

let failed = false;
for (const [file, limitBytes] of Object.entries(budgets)) {
  const entryUrl = new URL(`../packages/core/${file}`, import.meta.url);
  const { raw, chunkCount } = collectReachableBuffers(entryUrl);
  const size = gzipSync(raw, { level: 9 }).length;
  const headroom = limitBytes - size;
  const ok = size <= limitBytes;
  failed ||= !ok;
  const delta = headroom >= 0 ? `${headroom} B headroom` : `${-headroom} B over`;
  const chunkNote = chunkCount > 1 ? ` (${chunkCount} files)` : '';
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${file}: ${size} B gzip / ${raw.length} B raw${chunkNote} (budget ${limitBytes} B, ${delta})`,
  );
}
process.exit(failed ? 1 : 0);
