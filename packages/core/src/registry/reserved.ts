import { OrdinateError } from '../diagnostics/errors.js';
import type { Registration } from './registry.js';

import { identity, type BuiltinIdentity } from './builtin.js';

// Lightweight reservation metadata: core never imports the built-in implementations.
const reserved = new Set([
  'series:bar',
  'series:candlestick',
  'series:line',
  'series:pie',
  'series:heatmap',
  'series:histogram',
  'series:radar',
  'series:rangeArea',
  'series:rangeBar',
  'series:scatter',
  'series:waterfall',
  'component:animate',
  'component:zoom',
  'component:tooltip',
  'component:a11y',
  'component:legend',
  'component:axis',
  'component:title',
  'component:annotations',
  'renderer:canvas',
  'renderer:svg',
]);

/** Only Chart.use reserves built-in IDs; standalone registries remain independent. */
export function validateBuiltinRegistration({ kind, id, definition }: Registration): void {
  const key = `${kind}:${id}`;
  if (!reserved.has(key)) return;
  const marker = (definition as { [identity]?: BuiltinIdentity } | null | undefined)?.[identity];
  if (marker?.key !== key || marker.definition !== definition) {
    throw new OrdinateError('duplicate-id', `A ${kind} named '${id}' is reserved for Ordinate`);
  }
}
