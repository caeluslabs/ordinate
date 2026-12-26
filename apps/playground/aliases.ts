import { fileURLToPath } from 'node:url';
const core = (rel: string) =>
  fileURLToPath(new URL(`../../packages/core/src/${rel}`, import.meta.url));
export const alias = {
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
};
