import { defineConfig } from 'tsup';

const entries = {
  index: 'src/index.ts',
  core: 'src/entries/core.ts',
  series: 'src/entries/series.ts',
  components: 'src/entries/components.ts',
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

// Emit JS with `splitting: true` so shared core classes (`Chart`, `OrdinateError`) keep runtime
// identity across subpaths while unregistered compilers tree-shake cleanly, and generate each `.d.{ts,cts}`
// independently so zero private hashed `.d.ts` chunks leak.
export default defineConfig([
  { ...base, splitting: true, dts: false, sourcemap: true, entry: { ...entries } },
  ...Object.entries(entries).map(([name, path]) => ({
    ...base,
    dts: { only: true },
    entry: { [name]: path },
  })),
]);
