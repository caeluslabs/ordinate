import type { Category, Color, GraphicStyle, ThemeOptions } from '../api/ordinate-api.js';
import { invalidOption, fail, type ErrorCode } from '../diagnostics/errors.js';
import { unknownMessage } from '../diagnostics/suggest.js';
import { isPlainObject } from './option-object.js';
import type { AnyRow, ParsedColorToken } from './types.js';

export type Words<S extends string> = S extends `${infer Head} ${infer Tail}`
  ? Head | Words<Tail>
  : S;
export const words = <const S extends string>(value: S): readonly Words<S>[] =>
  value.split(' ') as unknown as readonly Words<S>[];

export const joinPath = (base: string, key: string): string => (base ? `${base}.${key}` : key);

export function defined<T extends object>(value: T): T {
  for (const key of Object.keys(value) as (keyof T)[]) {
    if (value[key] === undefined) delete value[key];
  }
  return value;
}

export { fail };

export function checkEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  what: string,
  path: string,
  code: ErrorCode = 'invalid-option',
): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    fail(code, unknownMessage(what, String(value), allowed), path);
  }
  return value as T;
}

export function checkNumber(value: unknown, path: string, min?: number, max?: number): number {
  if (!isFiniteNum(value)) {
    invalidOption('Expected a finite number', path);
  }
  if (min !== undefined && value < min) {
    invalidOption(`Value must be >= ${min}, got ${value}`, path);
  }
  if (max !== undefined && value > max) {
    invalidOption(`Value must be <= ${max}, got ${value}`, path);
  }
  return value;
}

export function checkPositive(value: unknown, path: string): number {
  const n = checkNumber(value, path);
  if (n <= 0) invalidOption(`Value must be > 0, got ${n}`, path);
  return n;
}

export function checkArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) invalidOption('Expected an array', path);
  return value;
}

export function checkBool(value: unknown, fallback: boolean, path: string): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') invalidOption('Expected a boolean', path);
  return value;
}

const TOKEN_RE = /^\$([A-Za-z][A-Za-z0-9_-]*)(?:\/(\d+(?:\.\d+)?))?$/;

/**
 * Parses `$token` or `$token/0..100` theme color references.
 * Returns `null` for literal CSS colors; throws `OrdinateError` on malformed `$` tokens.
 */
export function parseColorToken(color: unknown, path?: string): ParsedColorToken | null {
  if (typeof color !== 'string' || color.length === 0) {
    invalidOption('Expected a non-empty color string', path);
  }
  if (!color.startsWith('$')) return null;
  const match = TOKEN_RE.exec(color);
  if (!match?.[1]) invalidOption(`Invalid theme token '${color}'`, path);
  if (match[2] === undefined) return { name: match[1] };
  const opacity = checkNumber(Number(match[2]), path ?? '', 0, 100);
  return { name: match[1], opacity };
}

export function checkColor(value: unknown, path: string): Color {
  parseColorToken(value, path);
  return value as Color;
}

export function checkPalette(value: unknown, path: string): readonly Color[] {
  if (!Array.isArray(value) || value.length === 0) {
    invalidOption('Expected a non-empty array of colors', path);
  }
  return Array.from(value, (c, i) => checkColor(c, `${path}[${i}]`));
}

export function checkUnknownKeys(
  obj: AnyRow,
  allowed: readonly string[],
  what: string,
  path: string,
): void {
  for (const key of Object.keys(obj)) {
    if (obj[key] !== undefined && !allowed.includes(key)) {
      invalidOption(unknownMessage(what, key, allowed), joinPath(path, key));
    }
  }
}

export function checkObj(
  value: unknown,
  allowed: readonly string[],
  what: string,
  path: string,
  msg = 'Expected an object',
): AnyRow {
  if (!isPlainObject(value)) invalidOption(msg, path);
  checkUnknownKeys(value, allowed, what, path);
  return value;
}

export type Validator<T = unknown> = (value: unknown, path: string, out: AnyRow) => T;
export type ObjectSchema = Readonly<Record<string, Validator>>;

export function checkSchema(
  raw: unknown,
  schema: ObjectSchema,
  what: string,
  path: string,
  msg?: string,
  required?: readonly string[],
): AnyRow {
  const keys = Object.keys(schema);
  const obj = checkObj(raw, keys, what, path, msg);
  const out: AnyRow = {};
  for (const key of keys) {
    const value = obj[key];
    if (value !== undefined || required?.includes(key)) {
      out[key] = schema[key]!(value, joinPath(path, key), out);
    }
  }
  return out;
}

export const vBool: Validator<boolean> = (v, p) => checkBool(v, false, p);

export const vNum0: Validator<number> = (v, p) => checkNumber(v, p, 0);

export const vEnum =
  <T extends string>(allowed: readonly T[], what: string, code?: ErrorCode): Validator<T> =>
  (v, p) =>
    checkEnum(v, allowed, what, p, code);

export const BASE_STYLE_SCHEMA: ObjectSchema = {
  stroke: checkColor,
  strokeWidth: vNum0,
  opacity: (v, p) => checkNumber(v, p, 0, 1),
  lineDash: (v, p) => checkArray(v, p).map((n, i) => checkNumber(n, `${p}[${i}]`, 0)),
};

export const GRAPHIC_STYLE_SCHEMA: ObjectSchema = /* @__PURE__ */ Object.assign(
  { fill: checkColor },
  BASE_STYLE_SCHEMA,
);

export function styleValidator<T = GraphicStyle>(schema: ObjectSchema) {
  return (value: unknown, path: string) => checkSchema(value, schema, 'style property', path) as T;
}

export const graphicStyleValidator = <T = GraphicStyle>(extra: ObjectSchema) =>
  styleValidator<T>({ ...GRAPHIC_STYLE_SCHEMA, ...extra });

export const checkGraphicStyle = /* @__PURE__ */ styleValidator(GRAPHIC_STYLE_SCHEMA);

export function checkStyleOption(
  value: unknown,
  what: string,
  path: string,
): boolean | { readonly style?: GraphicStyle } {
  return typeof value === 'boolean'
    ? value
    : (checkSchema(
        value,
        { style: checkGraphicStyle },
        `${what} option`,
        path,
        'Expected boolean or { style? }',
      ) as { readonly style?: GraphicStyle });
}

const THEME_SCHEMA: ObjectSchema = {
  tokens: (v, p) => {
    if (!isPlainObject(v)) invalidOption('Expected an object', p);
    for (const [k, c] of Object.entries(v)) {
      if (c !== undefined) checkColor(c, `${p}.${k}`);
    }
    return v;
  },
  palette: checkPalette,
  background: checkColor,
};

/** Shared validation for inline and registered theme options. */
export function normalizeThemeOptions(rawTheme: unknown): ThemeOptions {
  checkSchema(rawTheme, THEME_SCHEMA, 'theme option', 'theme', 'Expected a theme name or object');
  return rawTheme as ThemeOptions;
}

export const isFiniteNum = (v: unknown): v is number => Number.isFinite(v);

export const isValidDate = (v: unknown): v is Date =>
  v instanceof Date && Number.isFinite(v.getTime());

export function checkCategory(value: unknown, path: string): Category {
  if (typeof value === 'string' || isFiniteNum(value) || isValidDate(value)) {
    return value;
  }
  invalidOption('Expected a string, finite number, or valid Date', path);
}

export function checkString(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value) invalidOption('Expected a non-empty string', path);
  return value;
}

export function checkLabelCount(labels: readonly Category[] | undefined, count: number) {
  if (labels && labels.length !== count)
    invalidOption(`labels length (${labels.length}) must match data length (${count})`, 'labels');
}
