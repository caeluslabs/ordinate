// Reuse the playground's pinned Vite toolchain without adding a core dependency.
import assert from 'node:assert/strict';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { gzipAsync } from '@gfx/zopfli';
import { stdout } from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { brotliCompressSync, brotliDecompressSync, constants, gunzipSync } from 'node:zlib';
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
assert.deepEqual([...chunk.exports].sort(), [
  'Chart',
  'OrdinateError',
  'defineOptions',
  'linkCharts',
  'token',
]);

const dir = new URL('dist/standalone/', root);
// Omit timestamps and filenames from the precompressed HTTP asset.
const gzip = await gzipAsync(Buffer.from(chunk.code), { numiterations: 15 });
assert.equal(gunzipSync(gzip).toString(), chunk.code);
stdout.write(`Full standalone ESM: ${gzip.length} B gzip\n`);
assert.ok(gzip.length < 106240, 'Standalone gzip must stay below 106,240 bytes');
const brotli = brotliCompressSync(chunk.code, {
  params: {
    [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
    [constants.BROTLI_PARAM_QUALITY]: 11,
  },
});
assert.equal(brotliDecompressSync(brotli).toString(), chunk.code);
stdout.write(`Full standalone ESM: ${brotli.length} B Brotli\n`);
await mkdir(dir, { recursive: true });
await writeFile(new URL('ordinate.min.js', dir), chunk.code);
await writeFile(new URL('ordinate.min.js.gz', dir), gzip);
await writeFile(new URL('ordinate.min.js.br', dir), brotli);
await copyFile(new URL('LICENSE', root), new URL('LICENSE', dir));
