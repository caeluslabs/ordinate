// Keep short data arrays and coordinate pairs together in the copyable example.
function literal(value: unknown, indent = ''): string {
  if (value instanceof Date) return `new Date(${value.getTime()})`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);

  const pad = indent + '  ';
  const array = Array.isArray(value);
  const parts: string[] = array
    ? value.map((item) => literal(item, pad))
    : Object.entries(value).map(([key, item]) => {
        const name = /^[$A-Z_][$\w]*$/i.test(key) ? key : JSON.stringify(key);
        return `${name}: ${literal(item, pad)}`;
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

export function renderSource(code: HTMLElement, options: object): void {
  const source = `import { Chart } from '@caelushq/ordinate';\n\nnew Chart('#chart', ${literal(options)});`;
  // Large point arrays stay plain text to avoid building thousands of spans.
  code.textContent = source;
  if (source.length > 10000) return;

  const tokens =
    /"(?:[^"\\]|\\.)*"|'[^']*'|\b(?:new|import|from|true|false|null)\b|-?\b\d+(?:\.\d+)?/g;
  const fragment = document.createDocumentFragment();
  let offset = 0;
  for (const match of source.matchAll(tokens)) {
    const token = document.createElement('span');
    token.textContent = match[0];
    token.className = /^['"]/.test(match[0]) ? 'string' : 'value';
    fragment.append(source.slice(offset, match.index), token);
    offset = match.index + match[0].length;
  }
  fragment.append(source.slice(offset));
  code.replaceChildren(fragment);
}
