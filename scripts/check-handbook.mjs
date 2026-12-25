// Compile the handbook's copyable examples against the playground's public entry aliases.
// Blocks starting with an import stand alone. A subsequent fragment continues the previous example.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

const base = resolve('apps/playground');
const config = ts.readConfigFile(resolve(base, 'tsconfig.json'), ts.sys.readFile);
const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, base);
const examples = new Map();
for (const file of readdirSync('docs/handbook').filter((name) => name.endsWith('.md'))) {
  const markdown = readFileSync('docs/handbook/' + file, 'utf8');
  let current;
  for (const match of markdown.matchAll(/^```(tsx?)\n([\s\S]*?)^```/gm)) {
    const [, lang, source] = match;
    if (!current || source.startsWith('import ')) {
      const line = markdown.slice(0, match.index).split('\n').length + 1;
      current = resolve(base, file + '-line-' + line + '.' + lang);
    }
    examples.set(current, (examples.get(current) ?? '') + source);
  }
}
if (!examples.size) throw new Error('No TypeScript examples in docs/handbook');
const host = ts.createCompilerHost(options);
const read = host.readFile;
host.readFile = (file) => examples.get(file) ?? read(file);
const program = ts.createProgram([...examples.keys()], options, host);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, host));
  process.exitCode = 1;
} else {
  console.log('Type-checked ' + examples.size + ' handbook examples.');
}
