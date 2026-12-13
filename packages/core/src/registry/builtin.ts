import { OrdinateError } from '../diagnostics/errors.js';
import type { Registration, RegistryKind } from './registry.js';

// Lightweight reservation metadata: core never imports the built-in implementations.
const reserved = new Set([
  'series:bar',
  'series:line',
  'series:pie',
  'series:radar',
  'series:scatter',
  'component:tooltip',
  'component:a11y',
  'component:legend',
  'component:axis',
  'component:title',
  'component:annotations',
  'renderer:canvas',
  'renderer:svg',
]);
const identity = Symbol('ordinate.builtin');
type BuiltinIdentity = { readonly key: string; readonly definition: object };

/** Mark the actual definition, not the descriptor, so equivalent descriptors stay idempotent. */
export function builtin(kind: RegistryKind, id: string, definition: object): Registration {
  Object.defineProperty(definition, identity, { value: { key: `${kind}:${id}`, definition } });
  return { kind, id, definition };
}

/** Only Chart.use reserves built-in IDs; standalone registries remain independent. */
export function validateBuiltinRegistration({ kind, id, definition }: Registration): void {
  const key = `${kind}:${id}`;
  if (!reserved.has(key)) return;
  const marker = (definition as { [identity]?: BuiltinIdentity } | null | undefined)?.[identity];
  if (marker?.key !== key || marker.definition !== definition) {
    throw new OrdinateError('duplicate-id', `A ${kind} named '${id}' is reserved for Ordinate`);
  }
}
