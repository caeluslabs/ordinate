import { invalidOption } from '../../diagnostics/errors.js';
import { checkNumber } from '../../normalize/validate.js';
import type { SeriesNormalizer } from '../series-compiler.js';

/** Shared `initChart` check for standalone series that reject axes and axis tooltips. */
export function exclusiveInitChart(
  type: string,
  label: string,
  plural = false,
): NonNullable<SeriesNormalizer['initChart']> {
  return ({ input, tooltip, types }) => {
    if (types?.every((t) => t === type)) {
      if (input['axes'] !== undefined) {
        invalidOption(`${label} ${plural ? 'do' : 'does'} not support axes`, 'axes');
      }
      if (tooltip.trigger === 'axis') {
        invalidOption(`${label} ${plural ? 'use' : 'uses'} item tooltips`, 'tooltip.trigger');
      }
    }
    return undefined;
  };
}

/** Parse a `Date`, finite epoch timestamp number, or date string into epoch milliseconds. */
export function parseTimestampMs(input: unknown, path: string): number {
  if (input instanceof Date) {
    const ms = input.getTime();
    if (!Number.isFinite(ms)) invalidOption('Invalid Date', path);
    return ms;
  }
  if (typeof input === 'number') return checkNumber(input, path);
  if (typeof input === 'string') {
    const ms = Date.parse(input);
    if (!Number.isFinite(ms)) invalidOption('Invalid date string', path);
    return ms;
  }
  invalidOption('Expected date string, timestamp, or Date', path);
}
