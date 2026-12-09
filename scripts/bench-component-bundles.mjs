import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const coreDir = new URL('../packages/core/', import.meta.url);
const requireFromCore = createRequire(new URL('package.json', coreDir));
const esbuild = createRequire(requireFromCore.resolve('tsup/package.json'))('esbuild');
const modular = (components = []) =>
  [
    "import { Chart } from '@caelushq/ordinate/core';",
    "import { bar } from '@caelushq/ordinate/series';",
    "import { canvas } from '@caelushq/ordinate/renderers';",
    components.length
      ? `import { ${components.join(', ')} } from '@caelushq/ordinate/components';`
      : '',
    `Chart.use([${['bar', 'canvas', ...components].join(', ')}]);`,
    'export { Chart };',
  ].join(' ');
const fixtures = {
  root: "import { Chart } from '@caelushq/ordinate'; export { Chart };",
  minimal: modular(),
  ...Object.fromEntries(
    ['axis', 'legend', 'title', 'annotations', 'tooltip', 'a11y'].map((name) => [
      name,
      modular([name]),
    ]),
  ),
  allComponents: modular(['axis', 'legend', 'title', 'annotations', 'tooltip', 'a11y']),
};
const results = {};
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
  const inputs = Object.values(min.metafile.outputs).flatMap((output) =>
    Object.entries(output.inputs)
      .filter(([, input]) => input.bytesInOutput > 0)
      .map(([file, input]) => [file, input.bytesInOutput]),
  );
  results[name] = {
    gzip: gzipSync(code, { level: 9 }).length,
    raw: code.length,
    tooltipCss: raw.outputFiles[0].text.includes('box-shadow:0 8px 20px'),
    ariaCss: raw.outputFiles[0].text.includes('clip:rect(0,0,0,0)'),
    retainedInputs: Object.fromEntries(inputs),
  };
}
console.log(JSON.stringify({ node: process.version, esbuild: esbuild.version, results }, null, 2));
