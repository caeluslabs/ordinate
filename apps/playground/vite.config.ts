import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Resolve the workspace package to its source so edits show up instantly, without a build.
export default defineConfig({
  resolve: {
    alias: {
      '@caeluslabs/ordinate/internal': fileURLToPath(
        new URL('../../packages/core/src/internal.ts', import.meta.url),
      ),
      '@caeluslabs/ordinate': fileURLToPath(
        new URL('../../packages/core/src/index.ts', import.meta.url),
      ),
    },
  },
});
