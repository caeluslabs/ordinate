import { parse, parseExpressionAt, type AnyNode } from 'acorn';
import { OrdinateError } from '@caelushq/ordinate';
import {
  compileScene,
  createApproximateMeasurer,
  normalizeOptions,
  prepareData,
  resolveTheme,
} from '@caelushq/ordinate/internal';
import type { Options } from './datasets.js';

export class CodeError extends Error {
  constructor(
    message: string,
    readonly pos: number,
  ) {
    super(message);
  }
}

function optionsNode(source: string): AnyNode {
  const config = { ecmaVersion: 'latest', sourceType: 'module' } as const;
  if (source.trimStart().startsWith('{')) {
    const obj = parseExpressionAt(source, 0, config);
    if (!/^\s*;?\s*$/.test(source.slice(obj.end)))
      throw new CodeError('Unexpected code after options', obj.end);
    return obj;
  }
  const statements = parse(source, config).body;
  const first = statements[0];
  if (first?.type === 'ImportDeclaration') {
    const spec = first.specifiers[0];
    if (
      first.source.value !== '@caelushq/ordinate' ||
      first.specifiers.length !== 1 ||
      spec?.type !== 'ImportSpecifier' ||
      spec.local.name !== 'Chart' ||
      spec.imported.type !== 'Identifier' ||
      spec.imported.name !== 'Chart'
    ) {
      throw new CodeError('Use the Chart import from @caelushq/ordinate', first.start);
    }
    statements.shift();
  }
  const statement = statements[0];
  if (statements[1])
    throw new CodeError('Only one chart per example is supported', statements[1].start);
  if (statement?.type === 'ExpressionStatement') {
    const expr = statement.expression;
    if (expr.type === 'ObjectExpression') return expr;
    if (
      expr.type === 'NewExpression' &&
      expr.callee.type === 'Identifier' &&
      expr.callee.name === 'Chart' &&
      expr.arguments.length === 2 &&
      expr.arguments[0]?.type === 'Literal' &&
      typeof expr.arguments[0].value === 'string'
    ) {
      return expr.arguments[1]!;
    }
  }
  throw new CodeError(
    'Enter a chart options object or new Chart(selector, options)',
    statement?.start ?? 0,
  );
}

// Decode the supported literal subset. Never run user-supplied statements, property
// access, getters or calls. Retain offsets for engine diagnostics such as series[1].data.
function read(node: AnyNode, positions: Map<string, number>, path = ''): unknown {
  positions.set(path, node.start);
  switch (node.type) {
    case 'Literal':
      if (
        node.value === null ||
        typeof node.value === 'boolean' ||
        typeof node.value === 'string' ||
        (typeof node.value === 'number' && Number.isFinite(node.value))
      )
        return node.value;
      break;
    case 'UnaryExpression': {
      const value = read(node.argument, positions, path);
      if (typeof value === 'number' && (node.operator === '-' || node.operator === '+'))
        return node.operator === '-' ? -value : value;
      break;
    }
    case 'ArrayExpression':
      return node.elements.map((value, i) => {
        if (!value) throw new CodeError('Use null for a missing value', node.start);
        return read(value, positions, `${path}[${i}]`);
      });
    case 'ObjectExpression': {
      const result: Record<string, unknown> = {};
      for (const prop of node.properties) {
        if (
          prop.type !== 'Property' ||
          prop.kind !== 'init' ||
          prop.computed ||
          prop.method ||
          prop.shorthand
        ) {
          throw new CodeError('Use plain option names and literal values', prop.start);
        }
        const key =
          prop.key.type === 'Identifier'
            ? prop.key.name
            : prop.key.type === 'Literal'
              ? String(prop.key.value)
              : '';
        if (!key || ['__proto__', 'prototype', 'constructor'].includes(key))
          throw new CodeError('Unsupported option name', prop.start);
        if (Object.hasOwn(result, key))
          throw new CodeError(`Duplicate option “${key}”`, prop.start);
        result[key] = read(prop.value, positions, path ? path + '.' + key : key);
      }
      return result;
    }
    case 'NewExpression':
      if (
        node.callee.type === 'Identifier' &&
        node.callee.name === 'Date' &&
        node.arguments.length === 1
      ) {
        const value = read(node.arguments[0]!, positions, path);
        if (typeof value === 'number' || typeof value === 'string') {
          const date = new Date(value);
          if (Number.isFinite(date.valueOf())) return date;
        }
        throw new CodeError('Use a valid ISO date or timestamp', node.start);
      }
  }
  throw new CodeError('Use literal chart options, arrays or new Date(value)', node.start);
}

export function applySource(
  source: string,
  host: HTMLElement,
  replace: (options: Options) => void,
) {
  const positions = new Map<string, number>();
  try {
    const node = optionsNode(source);
    const value = read(node, positions);
    const canonical = normalizeOptions(value);
    const theme = resolveTheme(canonical.theme, canonical.palette);
    theme.palette.forEach((color, i) => {
      if (!CSS.supports('color', color))
        throw new OrdinateError('invalid-option', 'Invalid palette color', {
          path: `palette[${i}]`,
        });
    });
    // Check layout-dependent errors (e.g. mixed-unit ring radii) before the live
    // instance is changed. replace() also runs the public chart's own validation.
    compileScene(canonical, prepareData(canonical), {
      width: host.clientWidth,
      height: host.clientHeight,
      measurer: createApproximateMeasurer(),
    });
    replace(value as Options);
  } catch (error) {
    if (error instanceof CodeError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof SyntaxError && 'pos' in error && typeof error.pos === 'number') {
      throw new CodeError(message.replace(/ \(\d+:\d+\)$/, ''), error.pos);
    }
    let path = error instanceof OrdinateError ? (error.path ?? '') : '';
    if (path.startsWith('series[0].') && !positions.has('series')) path = path.slice(10);
    while (path && !positions.has(path))
      path = path.slice(0, Math.max(0, path.lastIndexOf('.'), path.lastIndexOf('[')));
    throw new CodeError(message, positions.get(path) ?? 0);
  }
}
