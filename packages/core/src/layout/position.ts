import type { LayoutAxisInput } from './types.js';

export const horizontalAxis = (side: LayoutAxisInput['position']) =>
  side === 'bottom' || side === 'top';
