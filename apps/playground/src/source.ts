export interface ElidedArray {
  readonly path: string;
  readonly head: readonly unknown[];
  readonly middle: readonly unknown[];
  readonly tail: readonly unknown[];
}

const ELIDE_THRESHOLD = 60;
const ELIDE_HEAD = 6;
const ELIDE_TAIL = 2;

function formatSlice(items: readonly unknown[], pad: string): string {
  const parts = items.map((item) => literal(item, pad));
  const compact = parts.join(', ');
  return !compact.includes('\n') && compact.length < 100
    ? `${pad}${compact}`
    : `${pad}${parts.join(',\n' + pad)}`;
}

// Keep short data arrays and coordinate pairs together in the copyable example.
function literal(
  value: unknown,
  indent = '',
  path = '',
  onElide?: (entry: ElidedArray) => void,
): string {
  if (value instanceof Date) return `new Date(${value.getTime()})`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);

  const pad = indent + '  ';
  const array = Array.isArray(value);
  // Only an editor retaining the omitted values can safely abbreviate a large array.
  if (array && onElide && value.length > ELIDE_THRESHOLD) {
    const head = value.slice(0, ELIDE_HEAD);
    const middle = value.slice(ELIDE_HEAD, -ELIDE_TAIL);
    const tail = value.slice(-ELIDE_TAIL);
    onElide({ path, head, middle, tail });
    const count = middle.length.toLocaleString('en-US');
    return `[\n${formatSlice(head, pad)},\n${pad}// ... ${count} more points\n${formatSlice(tail, pad)}\n${indent}]`;
  }
  const parts: string[] = array
    ? value.map((item, i) => literal(item, pad, `${path}[${i}]`, onElide))
    : Object.entries(value).map(([key, item]) => {
        const name = /^[$A-Z_][$\w]*$/i.test(key) ? key : JSON.stringify(key);
        const child = path ? `${path}.${key}` : key;
        return `${name}: ${literal(item, pad, child, onElide)}`;
      });
  const [open, close] = array ? ['[', ']'] : ['{', '}'];
  const compact = parts.join(', ');
  if (
    array &&
    parts.length <= 20 &&
    compact.length >= 46 &&
    parts.every((item) => item.length <= 6)
  ) {
    const middle = Math.ceil(parts.length / 2);
    return `[\n${pad}${parts.slice(0, middle).join(', ')},\n${pad}${parts.slice(middle).join(', ')}\n${indent}]`;
  }
  if (!compact.includes('\n') && compact.length < 60) {
    return array ? `[${compact}]` : `{ ${compact} }`;
  }
  return open + '\n' + pad + parts.join(',\n' + pad) + '\n' + indent + close;
}

function usesMap(options: object): boolean {
  const o = options as { type?: unknown; series?: readonly { type?: unknown }[] };
  return o.type === 'map' || Boolean(o.series?.some((s) => s.type === 'map'));
}

export function sourceFor(options: object, onElide?: (entry: ElidedArray) => void): string {
  const header = usesMap(options)
    ? `import { Chart } from '@caelushq/ordinate';\nimport { map } from '@caelushq/ordinate/geo';\n\nChart.use(map);\n\n`
    : `import { Chart } from '@caelushq/ordinate';\n\n`;
  return `${header}new Chart('#chart', ${literal(options, '', '', onElide)});`;
}

// The textarea owns editing, selection and accessibility. Its mirror contains only
// text nodes and fixed CSS classes so strings in a pasted example stay literal.
export function highlight(code: HTMLElement, source: string, errorLine?: number): void {
  const lines = source.split('\n');
  const fragment = document.createDocumentFragment();
  const tokens =
    /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/.*|\b(?:new|import|from|true|false|null)\b|-?\b\d+(?:\.\d+)?/g;
  lines.forEach((line, i) => {
    const row = document.createElement('span');
    row.className = errorLine === i + 1 ? 'code-line fault' : 'code-line';
    let offset = 0;
    if (source.length < 30000) {
      for (const match of line.matchAll(tokens)) {
        const token = document.createElement('span');
        token.textContent = match[0];
        token.className = /^['"]/.test(match[0])
          ? 'string'
          : match[0].startsWith('//')
            ? 'comment'
            : 'value';
        row.append(line.slice(offset, match.index), token);
        offset = match.index + match[0].length;
      }
    }
    row.append(line.slice(offset));
    if (i) fragment.append('\n');
    fragment.append(row);
  });
  code.replaceChildren(fragment);
}
