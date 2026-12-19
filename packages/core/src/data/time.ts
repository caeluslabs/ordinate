import { invalidOption } from '../diagnostics/errors.js';
import { isFiniteNum } from '../normalize/validate.js';

const ISO_DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function parseIsoDate(value: string): number {
  const m = ISO_DATE_RE.exec(value);
  if (!m) return Number.NaN;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return Number.NaN;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return Number.NaN;
  }
  if (m[4] !== undefined) {
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = m[6] === undefined ? 0 : Number(m[6]);
    if (hour > 23 || minute > 59 || second > 59) return Number.NaN;
  }
  return Date.parse(value);
}

export function toTimestamp(value: unknown, allowIsoString: boolean, path: string): number {
  if (value instanceof Date) {
    const ms = value.getTime();
    if (isFiniteNum(ms)) return ms;
    invalidOption('Invalid Date value', path);
  }
  if (isFiniteNum(value)) return value;
  if (allowIsoString && typeof value === 'string') {
    const ms = parseIsoDate(value);
    if (isFiniteNum(ms)) return ms;
  }
  invalidOption(`Expected a valid time value, got '${String(value)}'`, path);
}
