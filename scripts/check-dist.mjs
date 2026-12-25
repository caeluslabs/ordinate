// Built-artifact smoke test + consumer tree-shaking verification. Verifies:
// 1. Package metadata files required for npm tarballs exist (README.md, LICENSE, package.json).
// 2. All public entries (`.`, `./core`, `./series`, `./components`, `./renderers`, `./all`, `./server`, `./react`) and `./internal`
//    expose exact expected runtime exports in both ESM and CJS and match their `.d.{ts,cts}`.
// 3. Public `.d.{ts,cts}` files never leak internal types or private hashed `.d.ts` chunks.
// 4. Runtime class/error identity holds across `.`, `./core`, `./all`, and `./internal`.
// 5. Real bundler tree-shaking (`@caelushq/ordinate/core` + `bar` + `canvas`) drops unused `line`/`pie`/tooltip/a11y/svg.
import assert from 'node:assert/strict';
import ts from 'typescript';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { assertSameKeys, evaluateSize, readSizePolicy } from './size-policy.mjs';

const coreDir = new URL('../packages/core/', import.meta.url);
const requireFromCore = createRequire(new URL('package.json', coreDir));

for (const required of ['README.md', 'LICENSE', 'package.json']) {
  const target = new URL(required, coreDir);
  assert.ok(existsSync(target), `Missing required package file: packages/core/${required}`);
}

const dist = new URL('dist/', coreDir);
const files = readdirSync(dist);
for (const file of files.filter((name) => name.endsWith('.map'))) {
  const map = JSON.parse(readFileSync(new URL(file, dist), 'utf8'));
  assert.ok(!map.sourcesContent, file + ' duplicates packaged sources');
  for (const source of map.sources) {
    assert.ok(
      source.startsWith('../src/') || (source === map.file && source === file.slice(0, -4)),
      'Unexpected source ' + source,
    );
    assert.ok(existsSync(new URL(source, dist)), 'Missing source ' + source);
  }
}

const PUBLIC_ENTRIES = [
  { name: 'index', exports: ['Chart', 'OrdinateError', 'defineOptions', 'linkCharts', 'token'] },
  { name: 'core', exports: ['Chart', 'OrdinateError', 'defineOptions', 'linkCharts', 'token'] },
  {
    name: 'all',
    exports: ['Chart', 'OrdinateError', 'all', 'defineOptions', 'linkCharts', 'token'],
  },
  {
    name: 'series',
    exports: [
      'bar',
      'boxplot',
      'bullet',
      'calendar',
      'candlestick',
      'chord',
      'contour',
      'density',
      'dumbbell',
      'errorBar',
      'funnel',
      'gantt',
      'gauge',
      'heatmap',
      'hexbin',
      'histogram',
      'icicle',
      'line',
      'marimekko',
      'network',
      'ohlc',
      'pack',
      'parallel',
      'pie',
      'polarBar',
      'radar',
      'radialBar',
      'rangeArea',
      'rangeBar',
      'sankey',
      'scatter',
      'streamgraph',
      'sunburst',
      'timeline',
      'tree',
      'treemap',
      'venn',
      'violin',
      'waffle',
      'waterfall',
    ],
  },
  {
    name: 'components',
    exports: [
      'a11y',
      'animate',
      'annotations',
      'axis',
      'axisPointer',
      'brush',
      'legend',
      'stream',
      'title',
      'tooltip',
      'zoom',
    ],
  },
  { name: 'webgl', exports: ['webgl'] },
  { name: 'geo', exports: ['map'] },
  { name: 'renderers', exports: ['canvas', 'svg'] },
  {
    name: 'server',
    exports: [
      'OrdinateError',
      'compileScene',
      'createApproximateMeasurer',
      'defineOptions',
      'renderToSVG',
      'token',
    ],
  },
  {
    name: 'react',
    exports: ['OrdinateChart', 'OrdinateError', 'defineOptions', 'token', 'useChart'],
  },
];

const FORBIDDEN_INTERNAL_TYPES = [
  'ChartServices',
  'GraphicsAdapter',
  'HostEnvironment',
  'ScheduleFn',
  'AriaHostState',
  'TooltipState',
  'TooltipComponentDefinition',
  'A11yComponentDefinition',
  'SceneNode',
  'SeriesCompiler',
  'Registry',
];

const declarations = files.filter((file) => /\.d\.c?ts$/.test(file));
const program = ts.createProgram(
  declarations.map((file) => fileURLToPath(new URL(file, dist))),
  {
    noEmit: true,
    strict: true,
    exactOptionalPropertyTypes: true,
    types: [],
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
  },
);
const diagnostics = ts.getPreEmitDiagnostics(program);
assert.equal(
  diagnostics.length,
  0,
  ts.formatDiagnostics(diagnostics, {
    getCurrentDirectory: () => process.cwd(),
    getCanonicalFileName: (file) => file,
    getNewLine: () => '\n',
  }),
);
const checker = program.getTypeChecker();
// Shared declarations can re-export types and values in one statement. Resolve
// the actual symbols, including aliases, instead of treating all names as values.
function declaredValueExports(path) {
  const file = program.getSourceFile(fileURLToPath(new URL(path, coreDir)));
  const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(file));
  if (path.startsWith('dist/index.')) {
    const registry = exports.find((symbol) => symbol.name === 'SeriesTypeRegistry');
    assert.ok(registry, path + ' missing family registry');
    const type = checker.getDeclaredTypeOfSymbol(checker.getAliasedSymbol(registry));
    for (const family of ['icicle', 'map', 'pack', 'sankey', 'sunburst', 'tree', 'treemap'])
      assert.ok(type.getProperty(family), path + ' missing ' + family);
  }
  if (path.startsWith('dist/webgl.')) {
    assert.ok(
      exports.some((symbol) => symbol.name === 'Registration'),
      path + ' missing Registration type export',
    );
  }
  if (path.startsWith('dist/react.')) {
    assert.ok(
      exports.some((symbol) => symbol.name === 'DrilldownEvent'),
      path + ' missing DrilldownEvent type export',
    );
    const propsSym = exports.find((symbol) => symbol.name === 'OrdinateChartProps');
    const refSym = exports.find((symbol) => symbol.name === 'OrdinateChartRef');
    assert.ok(propsSym && refSym, path + ' missing React prop/ref types');
    const propsType = checker.getDeclaredTypeOfSymbol(propsSym);
    const refType = checker.getDeclaredTypeOfSymbol(refSym);
    assert.ok(propsType.getProperty('onDrilldown'), path + ' missing onDrilldown prop');
    assert.ok(refType.getProperty('drillTo'), path + ' missing drillTo ref method');
    assert.ok(refType.getProperty('drillUp'), path + ' missing drillUp ref method');
  }
  return exports
    .filter((symbol) => {
      if (!(symbol.flags & ts.SymbolFlags.Alias)) return symbol.flags & ts.SymbolFlags.Value;
      return (
        !checker.getTypeOnlyAliasDeclaration(symbol) &&
        checker.getAliasedSymbol(symbol).flags & ts.SymbolFlags.Value
      );
    })
    .map((symbol) => symbol.name)
    .sort();
}

function declaredTypeExports(path) {
  const file = program.getSourceFile(fileURLToPath(new URL(path, coreDir)));
  return checker
    .getExportsOfModule(checker.getSymbolAtLocation(file))
    .filter((symbol) => {
      if (!(symbol.flags & ts.SymbolFlags.Alias)) return symbol.flags & ts.SymbolFlags.Type;
      return (
        Boolean(checker.getTypeOnlyAliasDeclaration(symbol)) ||
        Boolean(checker.getAliasedSymbol(symbol).flags & ts.SymbolFlags.Type)
      );
    })
    .map((symbol) => symbol.name)
    .sort();
}

for (const ext of ['d.ts', 'd.cts']) {
  const indexTypes = declaredTypeExports(`dist/index.${ext}`);
  assert.deepEqual(
    declaredTypeExports(`dist/core.${ext}`),
    indexTypes,
    `dist/core.${ext} type exports must match dist/index.${ext}`,
  );
  assert.deepEqual(
    declaredTypeExports(`dist/all.${ext}`),
    indexTypes,
    `dist/all.${ext} type exports must match dist/index.${ext}`,
  );
}

const loadedEsm = {};
const loadedCjs = {};

for (const entry of PUBLIC_ENTRIES) {
  const esm = await import(new URL(`dist/${entry.name}.js`, coreDir).href);
  const cjs = requireFromCore(fileURLToPath(new URL(`dist/${entry.name}.cjs`, coreDir)));
  loadedEsm[entry.name] = esm;
  loadedCjs[entry.name] = cjs;

  assert.deepEqual(
    Object.keys(esm).sort(),
    entry.exports,
    `Unexpected ESM exports on dist/${entry.name}.js`,
  );
  assert.deepEqual(
    Object.keys(cjs).sort(),
    entry.exports,
    `Unexpected CJS exports on dist/${entry.name}.cjs`,
  );

  for (const ext of ['d.ts', 'd.cts']) {
    const dtsFile = `dist/${entry.name}.${ext}`;
    const dts = [dtsFile, 'dist/contract.' + ext]
      .map((path) => readFileSync(new URL(path, coreDir), 'utf8'))
      .join('\n');
    const valueExports = declaredValueExports(dtsFile);
    assert.deepEqual(
      valueExports,
      entry.exports,
      `${dtsFile} value exports must match built JS/CJS entry`,
    );
    assert.ok(
      !/from\s+['"]\.\/[^'"]*\.d-/.test(dts),
      `${dtsFile} imports private hashed DTS chunk`,
    );
    for (const leaked of FORBIDDEN_INTERNAL_TYPES) {
      assert.ok(
        !new RegExp(`\\b${leaked}\\b`).test(dts),
        `${dtsFile} leaked internal type '${leaked}'`,
      );
    }
  }
}

// Verify runtime inheritance & Error identity across `.`, `./core`, and `./all`.
assert.equal(Object.getPrototypeOf(loadedEsm.index.Chart), loadedEsm.core.Chart);
assert.equal(Object.getPrototypeOf(loadedEsm.all.Chart), loadedEsm.core.Chart);
assert.equal(loadedEsm.index.OrdinateError, loadedEsm.core.OrdinateError);
assert.equal(loadedEsm.all.OrdinateError, loadedEsm.core.OrdinateError);
assert.equal(loadedEsm.server.OrdinateError, loadedEsm.core.OrdinateError);
assert.equal(loadedEsm.react.OrdinateError, loadedEsm.core.OrdinateError);

// Verify SSR renderToSVG and React SSR renderToStaticMarkup in both ESM and CJS.
const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const ssrOpts = { type: 'bar', labels: ['A', 'B'], data: [10, 20] };
for (const [label, serverMod, reactMod] of [
  ['ESM', loadedEsm.server, loadedEsm.react],
  ['CJS', loadedCjs.server, loadedCjs.react],
]) {
  const ssrSvg = serverMod.renderToSVG(ssrOpts, { width: 400, height: 240 });
  assert.ok(
    ssrSvg.includes('<svg') && ssrSvg.includes('viewBox="0 0 400 240"'),
    `${label} server renderToSVG failed`,
  );
  const html = renderToStaticMarkup(
    createElement(reactMod.OrdinateChart, { options: ssrOpts, ssrSvg }),
  );
  assert.ok(html.includes('<div') && html.includes('<svg'), `${label} react SSR failed`);
}

// Exercise public runtime bindings in ESM & CJS for `.` (batteries-included) and `./core` (explicit).
for (const [label, mod] of [
  ['ESM', loadedEsm.index],
  ['CJS', loadedCjs.index],
]) {
  assert.equal(mod.token('accent-1', 0.5), '$accent-1/50', `${label} token() failed`);
  const sample = { type: 'bar', data: [1, 2, 3] };
  assert.equal(mod.defineOptions(sample), sample, `${label} defineOptions() failed`);
  const err = new mod.OrdinateError('invalid-option', 'bad', { path: 'axes.y.min' });
  assert.ok(err instanceof Error && err instanceof mod.OrdinateError);
  assert.equal(err.code, 'invalid-option');
  assert.equal(err.path, 'axes.y.min');
  assert.throws(
    () => new mod.Chart('#missing', sample),
    (thrown) => thrown instanceof mod.OrdinateError && thrown.code === 'unsupported',
    `${label} Chart selector in Node should throw OrdinateError('unsupported')`,
  );
}

assert.throws(
  () => new loadedEsm.core.Chart('#missing', { type: 'bar', data: [1, 2, 3] }),
  (thrown) => thrown instanceof loadedEsm.core.OrdinateError && thrown.code === 'unknown-type',
  './core Chart without registered series should throw OrdinateError("unknown-type")',
);

// Exercise shared registration semantics in both built module formats before explicit defaults.
for (const [label, mods] of [
  ['ESM', loadedEsm],
  ['CJS', loadedCjs],
]) {
  const { Chart: CoreChart, OrdinateError: ErrorType } = mods.core;
  const duplicate = (error) => error instanceof ErrorType && error.code === 'duplicate-id';
  const unsupported = (error) => error instanceof ErrorType && error.code === 'unsupported';
  const unknown = (error) => error instanceof ErrorType && error.code === 'unknown-type';
  const sample = { type: 'bar', data: [1, 2, 3] };
  const extra = { kind: 'theme', id: 'dist-test', definition: { background: '#123456' } };
  const conflict = { kind: 'series', id: 'bar', definition: {} };
  for (const mod of [mods.index, mods.core, mods.all]) {
    assert.throws(() => mod.Chart.use(conflict), duplicate, label);
    assert.throws(() => mod.Chart.use({ ...mods.renderers.canvas, definition: {} }), duplicate);
    assert.throws(() => mod.Chart.use({ ...mods.components.tooltip, definition: {} }), duplicate);
  }
  let installs = 0;
  const plugin = {
    id: 'dist-test-plugin',
    install(registry) {
      installs++;
      registry.register(extra);
      registry.use(mods.series.bar);
    },
  };
  assert.throws(() => CoreChart.use([plugin, conflict]), duplicate);
  assert.throws(() => new CoreChart('#missing', sample), unknown, label);
  for (const mod of [mods.index, mods.all]) {
    assert.throws(() => new mod.Chart('#missing', { type: 'line', data: [1, 2] }), unsupported);
  }
  CoreChart.use({ ...mods.series.bar });
  CoreChart.use(mods.renderers.canvas);
  mods.index.Chart.use(plugin);
  mods.all.Chart.use(plugin);
  assert.equal(installs, 2, label);
  for (const mod of [mods.index, mods.core, mods.all]) {
    assert.throws(() => mod.Chart.use({ ...extra, id: 'light' }), duplicate, label);
    assert.throws(
      () => new mod.Chart('#missing', { ...sample, theme: 'dist-test' }),
      unsupported,
      label,
    );
    assert.throws(
      () => new mod.Chart('#missing', { ...sample, theme: 'missing-theme' }),
      (error) => error instanceof ErrorType && error.code === 'invalid-option',
      label,
    );
  }
  assert.throws(() => new CoreChart('#missing', sample), unsupported, label);
  CoreChart.use(mods.all.all);
  CoreChart.use(mods.all.all);
  assert.throws(() => new CoreChart('#missing', { type: 'line', data: [1, 2] }), unsupported);
}

const internalEsm = await import(new URL('dist/internal.js', coreDir).href);
const internalCjs = requireFromCore(fileURLToPath(new URL('dist/internal.cjs', coreDir)));
assert.deepEqual(declaredValueExports('dist/internal.d.ts'), Object.keys(internalEsm).sort());
assert.deepEqual(declaredValueExports('dist/internal.d.cts'), Object.keys(internalCjs).sort());
for (const internal of [internalEsm, internalCjs]) {
  assert.ok(!('makeLazyArrayView' in internal));
}
for (const sym of [
  'Chart',
  'OrdinateError',
  'defineOptions',
  'token',
  'normalizeOptions',
  'prepareData',
  'layoutChart',
  'compileScene',
  'reconcileScene',
  'toSvg',
  'hitTest',
]) {
  assert.equal(typeof internalEsm[sym], 'function', `dist/internal.js missing '${sym}'`);
  assert.equal(typeof internalCjs[sym], 'function', `dist/internal.cjs missing '${sym}'`);
}

// Verify consumer bundle tree-shaking using esbuild resolved through tsup.
const esbuild = createRequire(requireFromCore.resolve('tsup/package.json'))('esbuild');
const corePath = fileURLToPath(coreDir);
const buildVirtual = async (contents, minify, external = []) => {
  const res = await esbuild.build({
    stdin: { contents, resolveDir: corePath, sourcefile: 'consumer.mjs', loader: 'js' },
    bundle: true,
    write: false,
    format: 'esm',
    minify,
    treeShaking: true,
    platform: 'browser',
    logLevel: 'error',
    metafile: true,
    external,
  });
  return res;
};

const minCoreBar = await buildVirtual(
  `
  import { Chart } from '@caelushq/ordinate/core';
  import { bar } from '@caelushq/ordinate/series';
  import { canvas } from '@caelushq/ordinate/renderers';
  Chart.use([bar, canvas]);
  new Chart('#c', { type: 'bar', data: [1, 2, 3] });
  `,
  false,
);
const minCoreBarCode = minCoreBar.outputFiles[0].text;
assert.ok(minCoreBarCode.includes('var barSeriesCompiler'), 'bar compiler should be included');
assert.ok(
  minCoreBarCode.includes('function createCanvasAdapter'),
  'canvas renderer should be included',
);
for (const excluded of [
  'var lineSeriesCompiler',
  'var boxplotSeriesCompiler',
  'var candlestickSeriesCompiler',
  'var gaugeSeriesCompiler',
  'var pieSeriesCompiler',
  'var heatmapSeriesCompiler',
  'var histogramSeriesCompiler',
  'var radarSeriesCompiler',
  'var rangeAreaSeriesCompiler',
  'var rangeBarSeriesCompiler',
  'var scatterSeriesCompiler',
  'var waterfallSeriesCompiler',
  'function bindZoom',
  'function changeView',
  'function createStreamStore',
  'function buildTooltipIndex',
  'function buildAriaModel',
  'function createTooltipOverlay',
  'function createAriaOverlay',
  'function clampTooltipPosition',
  'function toSvg',
  'function createSvgAdapter',
  'function svgNode',
  'wickWidth',
  'cellGap',
  'milestoneColor',
]) {
  assert.ok(!minCoreBarCode.includes(excluded), `tree-shaken core+bar+canvas leaked ${excluded}`);
}

const svgOnly = await buildVirtual(
  `
  import { Chart } from '@caelushq/ordinate/core';
  import { bar } from '@caelushq/ordinate/series';
  import { svg } from '@caelushq/ordinate/renderers';
  Chart.use([bar, svg]);
  new Chart('#c', { type: 'bar', data: [1, 2, 3] }, { renderer: 'svg' });
  `,
  false,
);
const svgOnlyCode = svgOnly.outputFiles[0].text;
assert.ok(svgOnlyCode.includes('function createSvgAdapter'));
assert.ok(svgOnlyCode.includes('function toSvg'));
assert.ok(!svgOnlyCode.includes('function createCanvasAdapter'));
assert.ok(!svgOnlyCode.includes('function createWebGLAdapter'));

const webglOnly = await buildVirtual(
  `
  import { Chart } from '@caelushq/ordinate/core';
  import { scatter } from '@caelushq/ordinate/series';
  import { webgl } from '@caelushq/ordinate/webgl';
  Chart.use([scatter, webgl]);
  new Chart('#c', { type: 'scatter', data: [[1, 2]] }, { renderer: 'webgl' });
  `,
  false,
);
const webglCode = webglOnly.outputFiles[0].text;
assert.ok(webglCode.includes('function createWebGLAdapter'));
assert.ok(!webglCode.includes('function createSvgAdapter'));
assert.ok(!webglCode.includes('function createCanvasAdapter'));

// Consumer fixtures retain identical Chart usage and differ only in explicit registrations.
const modular = (series, components = []) => {
  const componentImport = components.length
    ? `import { ${components.join(', ')} } from '@caelushq/ordinate/components';`
    : '';
  return [
    "import { Chart } from '@caelushq/ordinate/core';",
    `import { ${series} } from '@caelushq/ordinate/series';`,
    "import { canvas } from '@caelushq/ordinate/renderers';",
    componentImport,
    `Chart.use([${[series, 'canvas', ...components].join(', ')}]);`,
    'export { Chart };',
  ].join(' ');
};
// Check the full export matrix, including compiler leaks between related series.
const seriesNames = Object.keys(await import('../packages/core/dist/series.js'));
for (const name of seriesNames) {
  const code = (await buildVirtual(modular(name), false)).outputFiles[0].text;
  for (const other of seriesNames) {
    assert.equal(
      code.includes(`var ${other}SeriesCompiler`),
      name === other,
      `${name} consumer has unexpected compiler set for ${other}`,
    );
  }
}

// Verify 6-way family isolation so sankey/treemap/pack never pull sibling layouts.
const familyExclusions = {
  sankey: [
    'function hierarchy',
    'function resolveDrill',
    'function compilePack',
    'function compileIcicle',
  ],
  treemap: [
    'function graph',
    'function compilePack',
    'function compileIcicle',
    'function compileSankey',
  ],
  pack: ['function graph', 'function resolveDrill', 'function compileIcicle'],
};
for (const [family, excluded] of Object.entries(familyExclusions)) {
  const code = (await buildVirtual(modular(family), false)).outputFiles[0].text;
  for (const marker of excluded) {
    assert.ok(!code.includes(marker), `${family} consumer leaked ${marker}`);
  }
}

// Verify utility-only imports tree-shake away Chart and the compilation engine.
const utilityChecks = [
  {
    label: 'defineOptions (index)',
    source:
      "import { defineOptions } from '@caelushq/ordinate'; console.log(defineOptions({ type: 'bar', data: [1] }));",
    maxGzip: 512,
    excluded: ['function normalizeOptionsCore', 'class Chart'],
  },
  {
    label: 'defineOptions (core)',
    source:
      "import { defineOptions } from '@caelushq/ordinate/core'; console.log(defineOptions({ type: 'bar', data: [1] }));",
    maxGzip: 512,
    excluded: ['function normalizeOptionsCore', 'class Chart'],
  },
  {
    label: 'defineOptions (server)',
    source:
      "import { defineOptions } from '@caelushq/ordinate/server'; console.log(defineOptions({ type: 'bar', data: [1] }));",
    maxGzip: 512,
    excluded: ['function normalizeOptionsCore', 'class Chart'],
  },
  {
    label: 'defineOptions (react)',
    source:
      "import { defineOptions } from '@caelushq/ordinate/react'; console.log(defineOptions({ type: 'bar', data: [1] }));",
    external: ['react'],
    maxGzip: 512,
    excluded: ['function normalizeOptionsCore', 'class Chart'],
  },
  {
    label: 'linkCharts (core)',
    source: "import { linkCharts } from '@caelushq/ordinate/core'; console.log(linkCharts);",
    maxGzip: 2560,
    excluded: ['function compileSceneCore', 'class Chart'],
  },
  {
    label: 'token (index)',
    source: "import { token } from '@caelushq/ordinate'; console.log(token('accent-1'));",
    maxGzip: 1024,
    excluded: ['function normalizeOptionsCore'],
  },
  {
    label: 'token (react)',
    source: "import { token } from '@caelushq/ordinate/react'; console.log(token('accent-1'));",
    external: ['react'],
    maxGzip: 1024,
    excluded: ['function normalizeOptionsCore'],
  },
  {
    label: 'OrdinateError (core)',
    source: "import { OrdinateError } from '@caelushq/ordinate/core'; console.log(OrdinateError);",
    maxGzip: 512,
    excluded: [],
  },
];
for (const check of utilityChecks) {
  const unmin = (await buildVirtual(check.source, false, check.external)).outputFiles[0].text;
  for (const marker of check.excluded) {
    assert.ok(!unmin.includes(marker), `${check.label} leaked ${marker}`);
  }
  const minBytes = (await buildVirtual(check.source, true, check.external)).outputFiles[0].contents;
  const gz = gzipSync(minBytes, { level: 9 }).length;
  assert.ok(
    gz < check.maxGzip,
    `${check.label} exceeded tree-shaking budget: ${gz} B >= ${check.maxGzip} B`,
  );
}

const fixtures = {
  root: "import { Chart } from '@caelushq/ordinate'; export { Chart };",
  'bar-canvas': modular('bar'),
  'line-canvas': modular('line'),
  'bar-canvas-tooltip': modular('bar', ['tooltip']),
  'bar-canvas-a11y': modular('bar', ['a11y']),
  'bar-canvas-components': modular('bar', ['axis', 'legend', 'title', 'annotations']),
};

console.log(
  `consumer size toolchain: Node ${process.version}, esbuild ${esbuild.version}, gzip level 9`,
);
const policy = readSizePolicy();
assertSameKeys(fixtures, policy.consumers, 'Consumer fixture and budget keys must match');
const consumerSizes = {};
let consumerBudgetFailed = false;
for (const [name, source] of Object.entries(fixtures)) {
  const unminified = (await buildVirtual(source, false)).outputFiles[0].text;
  assert.equal(unminified.includes('function buildTransitionPlan'), name === 'root', name);
  assert.ok(!unminified.includes('function makeLazyArrayView'), name);
  assert.ok(!unminified.includes('function createWebGLAdapter'), name);
  assert.equal(unminified.includes('function bindInspection'), name === 'root', name);
  const result = await buildVirtual(source, true);
  const code = result.outputFiles[0].contents;
  const gzip = gzipSync(code, { level: 9 }).length;
  consumerSizes[name] = gzip;
  const inputs = Object.values(result.metafile.outputs).flatMap((output) =>
    Object.entries(output.inputs)
      .filter(([, input]) => input.bytesInOutput > 0)
      .map(([file, input]) => [file, input.bytesInOutput]),
  );
  const { baseline, ceiling } = policy.consumers[name];
  const budget = evaluateSize(gzip, baseline, ceiling, policy.consumerGrowthBytes);
  consumerBudgetFailed ||= !budget.ok;
  console.log(`consumer ${name}: ${gzip} B gzip / ${code.length} B minified raw`);
  console.log(
    `  ${budget.ok ? 'ok' : 'FAIL'} ceiling ${ceiling} B, baseline ${baseline} B, delta ${budget.delta} B, growth limit ${policy.consumerGrowthBytes} B, effective headroom ${budget.headroom} B`,
  );
  console.log(`  retained inputs: ${JSON.stringify(Object.fromEntries(inputs))}`);
}

const componentReport = {};
for (const component of [
  'axis',
  'axisPointer',
  'brush',
  'legend',
  'title',
  'annotations',
  'tooltip',
  'a11y',
  'zoom',
  'stream',
  'animate',
]) {
  const source = modular('bar', [component]);
  const bundle = await buildVirtual(source, false);
  const code = bundle.outputFiles[0].text;
  for (const [name, marker] of [
    ['animate', 'function createAnimator'],
    ['animate', 'function buildTransitionPlan'],
    ['zoom', 'function bindZoom'],
    ['zoom', 'function changeView'],
    ['stream', 'function createStreamStore'],
    ['tooltip', 'function createTooltipOverlay'],
    ['a11y', 'function createAriaOverlay'],
  ]) {
    assert.equal(code.includes(marker), component === name, `${component}: unexpected ${marker}`);
  }
  assert.equal(
    code.includes('function bindInspection'),
    component === 'brush' || component === 'axisPointer',
  );
  const minified = await buildVirtual(source, true);
  const bytes = minified.outputFiles[0].contents;
  const inputs = Object.values(minified.metafile.outputs).flatMap((output) =>
    Object.entries(output.inputs)
      .filter(([, input]) => input.bytesInOutput > 0)
      .map(([file, input]) => [file, input.bytesInOutput]),
  );
  componentReport[component] = {
    gzip: gzipSync(bytes, { level: 9 }).length,
    raw: bytes.length,
    retainedInputs: Object.fromEntries(inputs),
  };
}
console.log('individual component consumers: ' + JSON.stringify(componentReport));

assert.ok(!consumerBudgetFailed, 'Consumer bundle size policy exceeded');
const minMinifiedBytes = consumerSizes['bar-canvas'];
const fullMinifiedBytes = consumerSizes.root;
assert.ok(
  minMinifiedBytes < fullMinifiedBytes,
  `Expected minimal core+bar+canvas (${minMinifiedBytes} B) < full root (${fullMinifiedBytes} B)`,
);
assert.ok(
  consumerSizes['line-canvas'] < fullMinifiedBytes,
  'Expected minimal core+line+canvas to be smaller than root',
);

console.log(
  `ok   dist smoke check: ${PUBLIC_ENTRIES.length} public entries + internal (${Object.keys(internalEsm).length} ESM exports), tree-shaken core+bar+canvas=${minMinifiedBytes} B vs full=${fullMinifiedBytes} B minified gzip`,
);
