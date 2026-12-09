import { OrdinateError } from '../diagnostics/errors.js';
import { unknownMessage } from '../diagnostics/suggest.js';
import { registerThemeDefinition } from '../theme/theme.js';

export type RegistryKind =
  | 'series'
  | 'component'
  | 'renderer'
  | 'theme'
  | 'transform'
  | 'adjustment'
  | 'coordinate'
  | 'scale'
  | 'layout'
  | 'preset';

export interface Registration<T = unknown> {
  readonly kind: RegistryKind;
  readonly id: string;
  readonly definition: T;
}

/** A bundle that registers several things. `install` receives the registry it is used on. */
export interface Plugin {
  readonly id: string;
  install(registry: Registry): void;
}

export type Usable = Registration | Plugin;

export interface Registry {
  register(registration: Registration): void;
  has(kind: RegistryKind, id: string): boolean;
  get<T = unknown>(kind: RegistryKind, id: string): T | undefined;
  /** Like `get`, but throws an `unknown-type` error that suggests the closest registered id. */
  require<T = unknown>(kind: RegistryKind, id: string): T;
  list(kind: RegistryKind): readonly string[];
  /** `Chart.use([...])`: accepts registrations and plugins, one or many. */
  use(items: Usable | readonly Usable[]): void;
}

const isPlugin = (item: Usable): item is Plugin => 'install' in item;

/**
 * Registries are instances, not module globals, so tests, SSR and multiple apps on one
 * page cannot leak registrations into each other. `Chart.use` will wrap a default instance.
 */
export function createRegistry(
  validate?: (registration: Registration) => void,
): Registry & { readonly registrations: readonly Registration[] } {
  const entries = new Map<RegistryKind, Map<string, { source: unknown; value: unknown }>>();
  const plugins = new Map<string, Plugin>();
  const registrations: Registration[] = [];
  const pluginIds: string[] = [];
  let depth = 0;
  let committed = 0;

  const bucket = (kind: RegistryKind): Map<string, { source: unknown; value: unknown }> => {
    let map = entries.get(kind);
    if (!map) {
      map = new Map();
      entries.set(kind, map);
    }
    return map;
  };

  const registry: Registry & { readonly registrations: readonly Registration[] } = {
    // Only expose the successful prefix, even during nested plugin installation.
    get registrations() {
      return registrations.slice(0, committed);
    },
    register(registration) {
      const { kind, id, definition } = registration;
      const map = bucket(kind);
      if (map.has(id)) {
        if (map.get(id)!.source === definition) return; // same definition is a no-op
        throw new OrdinateError('duplicate-id', `A ${kind} named '${id}' is already registered`);
      }
      validate?.(registration);
      const value = kind === 'theme' ? registerThemeDefinition(id, definition) : definition;
      map.set(id, { source: definition, value });
      registrations.push({ kind, id, definition: value });
      if (depth === 0) committed = registrations.length;
    },
    has: (kind, id) => bucket(kind).has(id),
    get: <T>(kind: RegistryKind, id: string) => bucket(kind).get(id)?.value as T | undefined,
    require<T>(kind: RegistryKind, id: string): T {
      const map = bucket(kind);
      if (!map.has(id)) {
        throw new OrdinateError('unknown-type', unknownMessage(kind, id, [...map.keys()].sort()));
      }
      return map.get(id)!.value as T;
    },
    list: (kind) => [...bucket(kind).keys()].sort(),
    use(items) {
      const start = registrations.length;
      const pluginStart = pluginIds.length;
      depth++;
      try {
        for (const item of Array.isArray(items) ? items : [items as Usable]) {
          if (!isPlugin(item)) {
            registry.register(item);
            continue;
          }
          const id = item.id;
          const existing = plugins.get(id);
          if (existing === item) continue;
          if (existing) {
            throw new OrdinateError('duplicate-id', `A plugin named '${id}' is already installed`);
          }
          plugins.set(id, item);
          pluginIds.push(id);
          item.install(registry);
        }
      } catch (error) {
        // Each nested use is a savepoint. Roll back only additions made in this call.
        for (const { kind, id } of registrations.splice(start)) bucket(kind).delete(id);
        for (const id of pluginIds.splice(pluginStart)) plugins.delete(id);
        throw error;
      } finally {
        if (--depth === 0) committed = registrations.length;
      }
    },
  };
  return registry;
}
