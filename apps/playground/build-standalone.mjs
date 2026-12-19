// Reuse the playground's pinned Vite toolchain without adding a core dependency.
import assert from 'node:assert/strict';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { gzipAsync } from '@gfx/zopfli';
import { stdout } from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { build } from 'vite';

const root = new URL('../../', import.meta.url);
const result = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    write: false,
    target: 'es2022',
    minify: 'oxc',
    lib: {
      entry: fileURLToPath(new URL('packages/core/dist/index.js', root)),
      formats: ['es'],
      fileName: 'ordinate',
    },
    rolldownOptions: { output: { minify: true } },
  },
});
const [output] = [result].flat();
assert.equal(output.output.length, 1);
const [chunk] = output.output;
assert.equal(chunk.type, 'chunk');
assert.deepEqual(chunk.imports, []);
assert.deepEqual(chunk.dynamicImports, []);
assert.deepEqual([...chunk.exports].sort(), ['Chart', 'OrdinateError', 'defineOptions', 'token']);

const dir = new URL('dist/standalone/', root);
// Omit timestamps and filenames from the precompressed HTTP asset.
const gzip = await gzipAsync(Buffer.from(chunk.code), { numiterations: 15 });
assert.equal(gunzipSync(gzip).toString(), chunk.code);
stdout.write(`Full standalone ESM: ${gzip.length} B gzip\n`);
assert.ok(gzip.length < 64000, 'Standalone gzip must stay below 64,000 bytes');
await mkdir(dir, { recursive: true });
await writeFile(new URL('ordinate.min.js', dir), chunk.code);
await writeFile(new URL('ordinate.min.js.gz', dir), gzip);
await copyFile(new URL('LICENSE', root), new URL('LICENSE', dir));
