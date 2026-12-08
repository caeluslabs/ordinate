// Zero-dependency bundle budget. Gzips each built ESM entry and fails CI when over budget.
// Raise a budget deliberately, in the same PR that justifies it.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const budgets = JSON.parse(
  readFileSync(new URL('../packages/core/size-budget.json', import.meta.url), 'utf8'),
);
let failed = false;
for (const [file, limitBytes] of Object.entries(budgets)) {
  const path = new URL(`../packages/core/${file}`, import.meta.url);
  const raw = readFileSync(path);
  const size = gzipSync(raw, { level: 9 }).length;
  const headroom = limitBytes - size;
  const ok = size <= limitBytes;
  failed ||= !ok;
  const delta = headroom >= 0 ? `${headroom} B headroom` : `${-headroom} B over`;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${file}: ${size} B gzip / ${raw.length} B raw (budget ${limitBytes} B, ${delta})`,
  );
}
process.exit(failed ? 1 : 0);
