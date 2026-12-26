import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default [
  {
    // src/api is the normative contract (declarations + compile-only checks): keep it verbatim.
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      'apps/playground/handbook/.astro/**',
      'apps/playground/handbook/.generated/**',
      'packages/core/src/api/**',
      'test-results/**',
      'playwright-report/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: { URL: 'readonly', console: 'readonly', process: 'readonly' },
    },
  },
];
