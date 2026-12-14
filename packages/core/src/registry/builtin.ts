import type { Registration, RegistryKind } from './registry.js';

export const identity = Symbol('ordinate.builtin');
export type BuiltinIdentity = { readonly key: string; readonly definition: object };

/** Mark the actual definition, not the descriptor, so equivalent descriptors stay idempotent. */
export function builtin(kind: RegistryKind, id: string, definition: object): Registration {
  Object.defineProperty(definition, identity, { value: { key: `${kind}:${id}`, definition } });
  return { kind, id, definition };
}
