import { readFile, readdir, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { defineConfig } from 'tsup';

const entries = {
  index: 'src/index.ts',
  core: 'src/entries/core.ts',
  series: 'src/entries/series.ts',
  components: 'src/entries/components.ts',
  webgl: 'src/entries/webgl.ts',
  geo: 'src/entries/geo.ts',
  renderers: 'src/entries/renderers.ts',
  all: 'src/entries/all.ts',
  server: 'src/entries/server.ts',
  react: 'src/entries/react.ts',
  internal: 'src/internal.ts',
} as const;

const base = {
  format: ['esm', 'cjs'] as ('esm' | 'cjs')[],
  clean: false,
  target: 'es2022' as const,
  external: ['react'],
};

// Share runtime classes across subpaths. Give the declaration bundler a stable,
// private entry for the common contract so ESM and CJS can each reuse it.
export default defineConfig([
  {
    ...base,
    minifySyntax: true,
    splitting: true,
    dts: false,
    sourcemap: true,
    // ESM and CJS maps resolve the same packaged TypeScript files.
    esbuildOptions(options) {
      options.sourcesContent = false;
    },
    entry: { ...entries },
    // tsup's CJS splitter embeds the absolute build path for its generated wrapper.
    async onSuccess() {
      for (const name of await readdir('dist')) {
        if (!name.endsWith('.cjs.map')) continue;
        const path = 'dist/' + name;
        const map = JSON.parse(await readFile(path, 'utf8')) as { file: string; sources: string[] };
        const file = basename(map.file);
        map.sources = map.sources.map((source) => (source === map.file ? file : source));
        map.file = file;
        await writeFile(path, JSON.stringify(map));
      }
    },
  },
  {
    ...base,
    dts: { only: true },
    entry: { ...entries, contract: 'src/api/ordinate-api.d.ts' },
  },
]);
