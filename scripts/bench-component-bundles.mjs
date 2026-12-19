import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const coreDir = new URL('../packages/core/', import.meta.url);
const requireFromCore = createRequire(new URL('package.json', coreDir));
const esbuild = createRequire(requireFromCore.resolve('tsup/package.json'))('esbuild');
const seriesNames = Object.keys(await import('../packages/core/dist/series.js'));
const modular = (components = [], series = ['bar']) =>
  [
    "import { Chart } from '@caelushq/ordinate/core';",
    series.length ? `import { ${series.join(', ')} } from '@caelushq/ordinate/series';` : '',
    "import { canvas } from '@caelushq/ordinate/renderers';",
    components.length
      ? `import { ${components.join(', ')} } from '@caelushq/ordinate/components';`
      : '',
    `Chart.use([${[...series, 'canvas', ...components].join(', ')}]);`,
    'export { Chart };',
  ].join(' ');
const interactive = ['tooltip', 'a11y', 'axis'];
const animated = [...interactive, 'animate'];
const fixtures = {
  root: "import { Chart } from '@caelushq/ordinate'; export { Chart };",
  minimal: modular(),
  // Diagnostic source builds attribute minified bytes to individual modules.
  // Only the package-import fixtures reflect shipped chunks.
  sourceCore: "export { Chart } from './src/entries/core.ts';",
  sourceRoot: "export { Chart } from './src/index.ts';",
  // Controls measure shared code. Neither registers a drawable series.
  coreOnly: "export { Chart } from '@caelushq/ordinate/core';",
  canvasOnly: modular([], []),
  ...Object.fromEntries(seriesNames.map((name) => [`series-${name}`, modular([], [name])])),
  allSeriesCanvas: modular([], seriesNames),
  allSeriesInteractive: modular(interactive, seriesNames),
  allSeriesAnimated: modular(animated, seriesNames),
  allSeriesAnimatedZoom: modular([...animated, 'zoom'], seriesNames),
  allSeriesAnimatedZoomStream: modular([...animated, 'zoom', 'stream'], seriesNames),
  ...Object.fromEntries(
    ['axis', 'legend', 'title', 'annotations', 'tooltip', 'a11y', 'zoom', 'stream', 'animate'].map(
      (name) => [name, modular([name])],
    ),
  ),
  allComponents: modular(['axis', 'legend', 'title', 'annotations', 'tooltip', 'a11y']),
};
const results = {};
const minification = {};
for (const [name, contents] of Object.entries(fixtures)) {
  const options = {
    stdin: {
      contents,
      resolveDir: fileURLToPath(coreDir),
      sourcefile: 'consumer.mjs',
      loader: 'js',
    },
    bundle: true,
    write: false,
    format: 'esm',
    treeShaking: true,
    platform: 'browser',
    logLevel: 'error',
    metafile: true,
  };
  const raw = await esbuild.build({ ...options, minify: false });
  const min = await esbuild.build({ ...options, minify: true });
  const code = min.outputFiles[0].contents;
  if (name === 'root') {
    for (const [variant, flags] of Object.entries({
      unminified: null,
      whitespace: { minifyWhitespace: true },
      syntax: { minifyWhitespace: true, minifySyntax: true },
      identifiers: { minifyWhitespace: true, minifyIdentifiers: true },
      full: null,
    })) {
      const build = flags
        ? await esbuild.build({ ...options, ...flags })
        : variant === 'full'
          ? min
          : raw;
      const bytes = build.outputFiles[0].contents;
      minification[variant] = { raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
    }
  }
  const inputs = Object.values(min.metafile.outputs).flatMap((output) =>
    Object.entries(output.inputs)
      .filter(([, input]) => input.bytesInOutput > 0)
      .map(([file, input]) => [file, input.bytesInOutput]),
  );
  results[name] = {
    gzip: gzipSync(code, { level: 9 }).length,
    brotli: brotliCompressSync(code).length,
    raw: code.length,
    tooltipCss: raw.outputFiles[0].text.includes('box-shadow:0 8px 20px'),
    ariaCss: raw.outputFiles[0].text.includes('clip:rect(0,0,0,0)'),
    retainedInputs: Object.fromEntries(inputs),
  };
}
console.log(
  JSON.stringify(
    { node: process.version, esbuild: esbuild.version, minification, results },
    null,
    2,
  ),
);
