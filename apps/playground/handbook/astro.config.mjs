import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { alias } from '../aliases.ts';
import { prepare, inputs } from './prepare.mjs';

prepare();

export default defineConfig({
  site: 'https://ordinate-playground.pages.dev',
  base: '/docs',
  outDir: '../dist/docs/',
  publicDir: './.generated/public',
  trailingSlash: 'always',
  devToolbar: { enabled: false },
  vite: {
    resolve: { alias },
    plugins: [
      {
        name: 'handbook-sources',
        configureServer({ watcher }) {
          watcher.add(inputs);
          watcher.on('all', (_, file) => {
            if (inputs.some((input) => file.startsWith(input))) prepare();
          });
        },
      },
    ],
  },
  integrations: [
    starlight({
      title: 'Ordinate Docs',
      favicon: '/mark.svg',
      pagefind: false,
      sidebar: [],
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 2 },
      components: {
        Header: './src/components/Header.astro',
        Sidebar: './src/components/Sidebar.astro',
        PageTitle: './src/components/PageTitle.astro',
        TableOfContents: './src/components/Outline.astro',
      },
      customCss: ['./src/theme.css'],
    }),
  ],
});
