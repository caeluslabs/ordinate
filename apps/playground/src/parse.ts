import { parse, parseExpressionAt, type AnyNode } from 'acorn';
import { OrdinateError } from '@caelushq/ordinate';
import { map } from '@caelushq/ordinate/geo';
import {
  compileScene as serverCompileScene,
  createApproximateMeasurer,
} from '@caelushq/ordinate/server';
import { resolveTheme } from '@caelushq/ordinate/internal';
import type { Options } from './datasets.js';

export class CodeError extends Error {
  constructor(
    message: string,
    readonly pos: number,
  ) {
    super(message);
  }
}

export type ResolveElided = (
  path: string,
  head: readonly unknown[],
  tail: readonly unknown[],
  omitted: number,
) => readonly unknown[] | undefined;

interface OmittedComment {
  readonly start: number;
  readonly end: number;
  readonly count: number;
}

const omittedPattern = /^\s*(?:\.{3}|…)\s*([\d,]+)\s+more\s+(?:points|items)\s*$/;

function optionsNode(source: string, comments: OmittedComment[]): AnyNode {
  const config = {
    ecmaVersion: 'latest',
    sourceType: 'module',
    onComment(isBlock: boolean, text: string, start: number, end: number) {
      if (isBlock) return;
      const match = omittedPattern.exec(text);
      if (!match) return;
      const count = Number(match[1]!.replaceAll(',', ''));
      if (Number.isInteger(count) && count > 0) comments.push({ start, end, count });
    },
  } as const;
  const leading = /^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/.exec(source)![0].length;
  if (source[leading] === '{') {
    const obj = parseExpressionAt(source, leading, config);
    if (
      !/^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*;?(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*$/.test(
        source.slice(obj.end),
      )
    )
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
  const second = statements[0];
  if (second?.type === 'ImportDeclaration') {
    const spec = second.specifiers[0];
    if (
      second.source.value !== '@caelushq/ordinate/geo' ||
      second.specifiers.length !== 1 ||
      spec?.type !== 'ImportSpecifier' ||
      spec.local.name !== 'map' ||
      spec.imported.type !== 'Identifier' ||
      spec.imported.name !== 'map'
    ) {
      throw new CodeError('Use the map import from @caelushq/ordinate/geo', second.start);
    }
    statements.shift();
  }
  const maybeUse = statements[0];
  if (
    maybeUse?.type === 'ExpressionStatement' &&
    maybeUse.expression.type === 'CallExpression' &&
    maybeUse.expression.callee.type === 'MemberExpression' &&
    maybeUse.expression.callee.object.type === 'Identifier' &&
    maybeUse.expression.callee.object.name === 'Chart' &&
    maybeUse.expression.callee.property.type === 'Identifier' &&
    maybeUse.expression.callee.property.name === 'use' &&
    maybeUse.expression.arguments.length === 1 &&
    maybeUse.expression.arguments[0]?.type === 'Identifier' &&
    maybeUse.expression.arguments[0].name === 'map'
  ) {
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
function read(
  node: AnyNode,
  positions: Map<string, number>,
  path = '',
  comments: readonly OmittedComment[] = [],
  resolveElided?: ResolveElided,
): unknown {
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
      const value = read(node.argument, positions, path, comments, resolveElided);
      if (typeof value === 'number' && (node.operator === '-' || node.operator === '+'))
        return node.operator === '-' ? -value : value;
      break;
    }
    case 'ArrayExpression': {
      const direct = comments.filter(
        (c) =>
          c.start >= node.start &&
          c.end <= node.end &&
          !node.elements.some((el) => el && c.start >= el.start && c.end <= el.end),
      );
      if (direct.length > 1) {
        throw new CodeError(
          'Only one omitted-points placeholder is supported per array',
          direct[1]!.start,
        );
      }
      if (direct.length === 1) {
        const placeholder = direct[0]!;
        const found = node.elements.findIndex((el) => el && el.start > placeholder.start);
        const split = found < 0 ? node.elements.length : found;
        const parseSlice = (slice: typeof node.elements, offset: number) =>
          slice.map((value, i) => {
            if (!value) throw new CodeError('Use null for a missing value', node.start);
            return read(value, positions, `${path}[${offset + i}]`, comments, resolveElided);
          });
        const head = parseSlice(node.elements.slice(0, split), 0);
        const tail = parseSlice(node.elements.slice(split), split + placeholder.count);
        const middle = resolveElided?.(path, head, tail, placeholder.count);
        if (!middle || middle.length !== placeholder.count) {
          throw new CodeError(
            'Replace the omitted-points comment with data or revert',
            placeholder.start,
          );
        }
        return [...head, ...middle, ...tail];
      }
      return node.elements.map((value, i) => {
        if (!value) throw new CodeError('Use null for a missing value', node.start);
        return read(value, positions, `${path}[${i}]`, comments, resolveElided);
      });
    }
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
        result[key] = read(
          prop.value,
          positions,
          path ? path + '.' + key : key,
          comments,
          resolveElided,
        );
      }
      return result;
    }
    case 'NewExpression':
      if (
        node.callee.type === 'Identifier' &&
        node.callee.name === 'Date' &&
        node.arguments.length === 1
      ) {
        const value = read(node.arguments[0]!, positions, path, comments, resolveElided);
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
  resolveElided?: ResolveElided,
) {
  const positions = new Map<string, number>();
  const comments: OmittedComment[] = [];
  try {
    const node = optionsNode(source, comments);
    const value = read(node, positions, '', comments, resolveElided) as Options;
    // Validate and check layout-dependent errors (including @caelushq/ordinate/geo)
    // before the live instance is changed. replace() also runs the chart's own validation.
    serverCompileScene(value as never, {
      width: Math.max(1, host.clientWidth),
      height: Math.max(1, host.clientHeight),
      measurer: createApproximateMeasurer(),
      use: [map],
    });
    const theme = resolveTheme(value.theme ?? 'light', value.palette);
    theme.palette.forEach((color, i) => {
      if (!CSS.supports('color', color))
        throw new OrdinateError('invalid-option', 'Invalid palette color', {
          path: `palette[${i}]`,
        });
    });
    replace(value);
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
