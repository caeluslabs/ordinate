import type { Format } from '../api/ordinate-api.js';
export const SCI_LOWER = 1e-4;
export const SCI_UPPER = 1e9;

const FORMAT_CACHE_LIMIT = 32;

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
  cache: Map<string, T> | undefined,
  locale: string | undefined,
  options: O | undefined,
  Constructor: new (locale?: string, options?: O) => T,
): T {
  const key = cache ? formatCacheKey(options) : undefined;
  if (!cache || key === undefined) return new Constructor(locale, options);
  let formatter = cache.get(key);
  if (formatter === undefined) {
    formatter = new Constructor(locale, options);
    if (cache.size >= FORMAT_CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    cache.set(key, formatter);
  }
  return formatter;
}

/** One formatting pass owns a bounded cache for a fixed locale. */
export function createValueFormatter(locale?: string) {
  const cache: FormatCache = { numbers: new Map(), dates: new Map() };
  return (value: unknown, format: Format | undefined): string =>
    formatValue(value, format, locale, cache);
}

/** Formats axis ticks and tooltip values with `Intl` options or a user callback. */
export function formatValue(
  value: unknown,
  format: Format | undefined,
  locale?: string,
  cache?: FormatCache,
): string {
  if (typeof format === 'function') return format(value);
  if (value instanceof Date) {
    const opts =
      format && typeof format === 'object' && 'date' in format
        ? format.date
        : ({ month: 'short', day: 'numeric' } satisfies Intl.DateTimeFormatOptions);
    return cachedFormatter(cache?.dates, locale, opts, Intl.DateTimeFormat).format(value);
  }
  if (typeof value === 'number') {
    const num = value === 0 ? 0 : value;
    let opts: Intl.NumberFormatOptions | undefined;
    if (format && typeof format === 'object' && !('date' in format)) {
      opts = format;
    } else if (Number.isFinite(num) && num !== 0) {
      const abs = Math.abs(num);
      if (abs >= SCI_UPPER || abs < SCI_LOWER) {
        opts = { notation: 'scientific', maximumSignificantDigits: 6 };
      } else if (abs < 1) {
        const maxFrac = Math.min(20, Math.max(3, -Math.floor(Math.log10(abs)) + 2));
        if (maxFrac > 3) opts = { maximumFractionDigits: maxFrac };
      }
    }
    return cachedFormatter(cache?.numbers, locale, opts, Intl.NumberFormat).format(num);
  }
  return String(value);
}
