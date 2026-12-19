import type { Format } from '../api/ordinate-api.js';
export const SCI_LOWER = 1e-4;
export const SCI_UPPER = 1e9;

const FORMAT_CACHE_LIMIT = 32;
const sharedNumbers = /* @__PURE__ */ new Map<string, Intl.NumberFormat>();
const sharedDates = /* @__PURE__ */ new Map<string, Intl.DateTimeFormat>();

interface FormatCache {
  readonly numbers: Map<string, Intl.NumberFormat>;
  readonly dates: Map<string, Intl.DateTimeFormat>;
}

// Only cache ordinary data options. Accessors, inherited/custom objects and values
// requiring coercion use native Intl directly so their observable semantics stay intact.
function formatCacheKey(options: object | undefined): string | undefined {
  if (options === undefined) return '{}';
  const proto = Object.getPrototypeOf(options);
  if (proto && proto !== Object.prototype) return undefined;
  const keys = Object.getOwnPropertyNames(options).sort();
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(options, key)!;
    const value: unknown = descriptor.value;
    if (
      !('value' in descriptor) ||
      (value != null &&
        typeof value !== 'string' &&
        typeof value !== 'boolean' &&
        !Number.isFinite(value))
    ) {
      return undefined;
    }
  }
  return JSON.stringify(options, keys);
}

function cachedFormatter<O extends object, T>(
  cache: Map<string, T>,
  locale: string | undefined,
  options: O | undefined,
  Constructor: new (locale?: string, options?: O) => T,
): T {
  const optKey = formatCacheKey(options);
  if (optKey === undefined) return new Constructor(locale, options);
  const key = `${locale ?? ''}\0${optKey}`;
  let formatter = cache.get(key);
  if (formatter === undefined) {
    formatter = new Constructor(locale, options);
    if (cache.size >= FORMAT_CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    cache.set(key, formatter);
  }
  return formatter;
}

const SHARED_CACHE: FormatCache = { numbers: sharedNumbers, dates: sharedDates };

/** One formatting pass shares a bounded Intl cache for a fixed locale. */
export function createValueFormatter(locale?: string) {
  return (value: unknown, format: Format | undefined): string =>
    formatValue(value, format, locale, SHARED_CACHE);
}

/** Formats axis ticks and tooltip values with `Intl` options or a user callback. */
export function formatValue(
  value: unknown,
  format: Format | undefined,
  locale?: string,
  cache: FormatCache = SHARED_CACHE,
): string {
  if (typeof format === 'function') return format(value);
  if (value instanceof Date) {
    const opts =
      format && typeof format === 'object' && 'date' in format
        ? format.date
        : ({ month: 'short', day: 'numeric' } satisfies Intl.DateTimeFormatOptions);
    return cachedFormatter(cache.dates, locale, opts, Intl.DateTimeFormat).format(value);
  }
  if (typeof value === 'number') {
    const num = value === 0 ? 0 : value;
    let opts: Intl.NumberFormatOptions | undefined;
    if (format && typeof format === 'object' && !('date' in format)) {
      opts = format;
    } else if (Number.isFinite(num) && num !== 0) {
      opts = numericPrecision(Math.abs(num));
    }
    return cachedFormatter(cache.numbers, locale, opts, Intl.NumberFormat).format(num);
  }
  return String(value);
}

// Use one precision policy for individual values and entire numeric axes.
export function numericPrecision(
  magnitude: number,
  step = magnitude,
): Intl.NumberFormatOptions | undefined {
  if (magnitude >= SCI_UPPER || magnitude < SCI_LOWER) {
    return {
      notation: 'scientific',
      maximumSignificantDigits:
        step < magnitude
          ? Math.min(15, Math.max(6, Math.ceil(Math.log10(magnitude / step)) + 2))
          : 6,
    };
  }
  if (step < 1) {
    const maximumFractionDigits = Math.min(20, -Math.floor(Math.log10(step)) + 2);
    if (maximumFractionDigits > 3) return { maximumFractionDigits };
  }
}
