import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Resolve the workspace package to its source so edits show up instantly, without a build.
export default defineConfig({
  resolve: {
    alias: {
      '@caelushq/ordinate/internal': fileURLToPath(
        new URL('../../packages/core/src/internal.ts', import.meta.url),
      ),
      '@caelushq/ordinate': fileURLToPath(
        new URL('../../packages/core/src/index.ts', import.meta.url),
      ),
    },
  },
});
