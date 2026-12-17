import type { StepPosition } from '../api/ordinate-api.js';
import { invalidOption } from '../diagnostics/errors.js';
import type { Curve } from './composition.js';

const STEP_CURVES: Record<StepPosition, Curve> = {
  middle: 'step',
  before: 'stepBefore',
  after: 'stepAfter',
};

/**
 * Public `smooth` / `step` options -> composition curve.
 *   smooth: true            monotone cubic (never overshoots the data)
 *   smooth: 0..1            bezier smoothing factor (0 is straight lines)
 *   step: before|middle|after   d3 step semantics: 'after' changes y after the x value
 */
export function resolveCurve(options: {
  smooth?: boolean | number | undefined;
  step?: StepPosition | undefined;
}): Curve {
  return resolveCurveAt(options);
}

/** Retain the original option path when validating an input series. */
export function resolveCurveAt(options: Parameters<typeof resolveCurve>[0], path?: string): Curve {
  const { smooth, step } = options;
  if (step !== undefined && smooth !== undefined && smooth !== false) {
    invalidOption("'smooth' and 'step' cannot be combined", path);
  }
  if (step !== undefined) return STEP_CURVES[step];
  if (typeof smooth === 'number') {
    if (!Number.isFinite(smooth) || smooth < 0 || smooth > 1) {
      invalidOption(`'smooth' must be between 0 and 1, got ${smooth}`, path);
    }
    return smooth === 0 ? 'linear' : { type: 'bezier', smoothing: smooth };
  }
  return smooth === true ? 'monotone' : 'linear';
}
