import { defineConfig } from 'tsup';

const shared = {
  format: ['esm', 'cjs'] as ('esm' | 'cjs')[],
  dts: true,
  sourcemap: true,
  clean: false,
  target: 'es2022' as const,
};

// Separate entries keep `dist/index.d.{ts,cts}` and `dist/internal.d.{ts,cts}` standalone
// without private hashed `.d.ts` chunks or ESM chunk indirection; `package.json` cleans `dist/`.
export default defineConfig([
  { ...shared, entry: { index: 'src/index.ts' } },
  { ...shared, entry: { internal: 'src/internal.ts' } },
]);
