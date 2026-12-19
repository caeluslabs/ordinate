import type { Color, ThemeOptions, ThemeTokens } from '../api/ordinate-api.js';
import { parseColor } from './parse-color.js';
import { invalidOption, OrdinateError } from '../diagnostics/errors.js';
import { unknownMessage } from '../diagnostics/suggest.js';
import { isFiniteNum, normalizeThemeOptions, parseColorToken } from '../normalize/validate.js';
import type { Registry } from '../registry/registry.js';

export interface ResolvedTheme {
  readonly tokens: Readonly<Record<string, string>>;
  readonly palette: readonly string[];
  readonly background: string;
  readonly mutedText: string;
  readonly hasPalette?: boolean;
}

function builtinTheme(
  background: string,
  text: string,
  border: string,
  mutedText: string,
  palette: readonly [string, string, ...string[]],
): ResolvedTheme {
  return {
    tokens: { 'accent-1': palette[0], 'accent-2': palette[1], background, text, border },
    palette,
    background,
    mutedText,
  };
}

const BUILTIN_THEMES: Record<string, ResolvedTheme> = {
  light: /* @__PURE__ */ builtinTheme('#ffffff', '#334155', '#e2e8f0', '#64748b', [
    '#5AA5FF',
    '#F06565',
    '#FFB454',
    '#F5D76E',
    '#65C98A',
    '#45C4C4',
    '#A78BFA',
    '#F08AB5',
    '#7895B2',
    '#A3A3A3',
  ]),
  dark: /* @__PURE__ */ builtinTheme('#1e293b', '#e2e8f0', '#334155', '#94a3b8', [
    '#818cf8',
    '#2dd4bf',
    '#fbbf24',
    '#f472b6',
    '#60a5fa',
    '#a78bfa',
  ]),
};

/** Helper from the public contract: formats a typed `$token` or `$token/0..100` reference. */
export function token(name: keyof ThemeTokens, opacity?: number): Color {
  if (opacity === undefined) return `$${name}`;
  if (!isFiniteNum(opacity) || opacity < 0 || opacity > 1) {
    invalidOption(`token() opacity must be between 0 and 1, got ${opacity}`);
  }
  const pct = Number((opacity * 100).toPrecision(6));
  return `$${name}/${pct}`;
}

function applyOpacity(cssColor: string, pct: number): string {
  const alpha = Math.min(1, Math.max(0, pct / 100));
  if (alpha >= 1) return cssColor;
  const rgba = parseColor(cssColor);
  if (rgba) {
    const [r, g, b, a] = rgba;
    return `rgba(${r}, ${g}, ${b}, ${Number((a * alpha).toPrecision(4))})`;
  }
  return `color-mix(in srgb, ${cssColor} ${Number((alpha * 100).toPrecision(4))}%, transparent)`;
}

/** Resolves a CSS color or `$token[/0..100]` against `tokens`, rejecting missing tokens and cycles. */
export function resolveColor(
  color: string,
  tokens: Readonly<Record<string, string>>,
  path?: string,
  seen?: Set<string>,
): string {
  if (!color.includes('$')) return color;
  const parsed = parseColorToken(color, path);
  if (!parsed) return color;
  const visited = seen ?? new Set<string>();
  if (visited.has(parsed.name)) {
    invalidOption(`Cyclic theme token reference '$${parsed.name}'`, path);
  }
  const target = Object.hasOwn(tokens, parsed.name) ? tokens[parsed.name] : undefined;
  if (target === undefined) {
    invalidOption(unknownMessage('theme token', parsed.name, Object.keys(tokens).sort()), path);
  }
  visited.add(parsed.name);
  const base = resolveColor(target, tokens, path, visited);
  visited.delete(parsed.name);
  return parsed.opacity === undefined ? base : applyOpacity(base, parsed.opacity);
}

/** Validate and snapshot a registered theme before it becomes visible to any chart. */
export function registerThemeDefinition(id: string, definition: unknown): ThemeOptions {
  if (typeof id !== 'string' || !id.trim() || id !== id.trim()) {
    invalidOption('Expected a non-empty trimmed theme ID', 'theme');
  }
  if (Object.hasOwn(BUILTIN_THEMES, id)) {
    throw new OrdinateError('duplicate-id', `A theme named '${id}' is reserved for Ordinate`);
  }
  const options = normalizeThemeOptions(definition);
  const plain = (value: object) => [Object.prototype, null].includes(Object.getPrototypeOf(value));
  if (!plain(options) || (options.tokens && !plain(options.tokens))) {
    invalidOption('Expected plain theme and token objects', 'theme');
  }
  const snapshot: ThemeOptions = Object.freeze({
    ...(options.tokens !== undefined && { tokens: Object.freeze({ ...options.tokens }) }),
    ...(options.palette !== undefined && { palette: Object.freeze(Array.from(options.palette)) }),
    ...(options.background !== undefined && { background: options.background }),
  });
  resolveTheme(snapshot);
  return snapshot;
}

/** Resolve built-in names, registry-local named themes, or inline options extending light. */
export function resolveTheme(
  theme: string | ThemeOptions,
  paletteOverride?: readonly Color[],
  registry?: Pick<Registry, 'get' | 'list'>,
): ResolvedTheme {
  let base = BUILTIN_THEMES['light']!;
  let overrides: ThemeOptions | undefined;
  if (typeof theme === 'string') {
    if (Object.hasOwn(BUILTIN_THEMES, theme)) {
      base = BUILTIN_THEMES[theme]!;
    } else {
      overrides = registry?.get<ThemeOptions>('theme', theme);
      if (!overrides) {
        invalidOption(
          unknownMessage(
            'theme',
            theme,
            [...Object.keys(BUILTIN_THEMES), ...(registry?.list('theme') ?? [])].sort(),
          ),
          'theme',
        );
      }
    }
  } else {
    overrides = theme;
  }

  const rawTokens: Record<string, string> = Object.assign(Object.create(null), base.tokens);
  if (overrides?.tokens) {
    for (const [k, v] of Object.entries(overrides.tokens)) {
      if (v !== undefined) rawTokens[k] = v;
    }
  }
  const resolvedTokens = Object.fromEntries(
    Object.keys(rawTokens).map((key) => [
      key,
      resolveColor(rawTokens[key]!, rawTokens, `theme.tokens.${key}`),
    ]),
  );

  const explicitPalette = paletteOverride ?? overrides?.palette;
  const rawPalette = explicitPalette ?? base.palette;
  const palette = rawPalette.map((c, i) =>
    resolveColor(c, resolvedTokens, paletteOverride ? `palette[${i}]` : `theme.palette[${i}]`),
  );
  const background =
    overrides?.background !== undefined
      ? resolveColor(overrides.background, resolvedTokens, 'theme.background')
      : (resolvedTokens['background'] ?? base.background);

  return {
    tokens: resolvedTokens,
    palette,
    background,
    mutedText: base.mutedText,
    ...(explicitPalette !== undefined && { hasPalette: true }),
  };
}
