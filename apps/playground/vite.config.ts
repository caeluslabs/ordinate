import { fileURLToPath } from 'node:url';
import { marked } from 'marked';
import { defineConfig } from 'vite';

const core = (rel: string) =>
  fileURLToPath(new URL(`../../packages/core/src/${rel}`, import.meta.url));
const docs = fileURLToPath(new URL('../../docs/', import.meta.url));
const changelog = fileURLToPath(new URL('../../packages/core/CHANGELOG.md', import.meta.url));

// Resolve the workspace package to its source so edits show up instantly, without a build.
export default defineConfig({
  plugins: [
    {
      name: 'ordinate-handbook',
      transform(source, id) {
        if (id === changelog) {
          const entries = source.split(/^## (\d+\.\d+\.\d+)\s*$/gm);
          const notes: Record<string, string> = {};
          for (let i = 1; i < entries.length; i += 2) {
            notes[entries[i]!] = marked.parse(entries[i + 1]!, { async: false });
          }
          return `export default ${JSON.stringify(notes)}`;
        }
        if (
          (id.startsWith(docs + 'handbook/') || id.startsWith(docs + 'releases/')) &&
          id.endsWith('.md')
        ) {
          const html = marked.parse(source, { async: false });
          return `export default ${JSON.stringify(html)}`;
        }
      },
    },
  ],
  resolve: {
    alias: {
      '@caelushq/ordinate/internal': core('internal.ts'),
      '@caelushq/ordinate/react': core('entries/react.ts'),
      '@caelushq/ordinate/server': core('entries/server.ts'),
      '@caelushq/ordinate/core': core('entries/core.ts'),
      '@caelushq/ordinate/series': core('entries/series.ts'),
      '@caelushq/ordinate/components': core('entries/components.ts'),
      '@caelushq/ordinate/renderers': core('entries/renderers.ts'),
      '@caelushq/ordinate/geo': core('entries/geo.ts'),
      '@caelushq/ordinate/webgl': core('entries/webgl.ts'),
      '@caelushq/ordinate': core('index.ts'),
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        docs: fileURLToPath(new URL('./docs.html', import.meta.url)),
        react: fileURLToPath(new URL('./react.html', import.meta.url)),
      },
    },
  },
});
