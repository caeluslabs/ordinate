import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { alias } from './aliases.js';

// Serve Starlight's static output on the gallery origin. Use dev:docs for live Markdown editing.
export default defineConfig(({ command, isPreview }) => ({
  publicDir: command === 'serve' && !isPreview ? 'handbook/.generated/dev' : false,
  plugins: [
    {
      name: 'ordinate-handbook',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url && /^\/docs(?:[/?]|$)/.test(req.url)) {
            const url = new URL(req.url, 'http://localhost');
            if (!url.pathname.split('/').at(-1)?.includes('.')) {
              req.url = url.pathname.replace(/\/?$/, '/index.html') + url.search;
            }
          }
          next();
        });
      },
    },
  ],
  resolve: { alias },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        docs: fileURLToPath(new URL('./docs.html', import.meta.url)),
        react: fileURLToPath(new URL('./react.html', import.meta.url)),
      },
    },
  },
}));
