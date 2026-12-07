import { OrdinateError } from '../diagnostics/errors.js';
import { unknownMessage } from '../diagnostics/suggest.js';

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
export function createRegistry(): Registry {
  const entries = new Map<RegistryKind, Map<string, unknown>>();
  const plugins = new Map<string, Plugin>();

  const bucket = (kind: RegistryKind): Map<string, unknown> => {
    let map = entries.get(kind);
    if (!map) {
      map = new Map();
      entries.set(kind, map);
    }
    return map;
  };

  const registry: Registry = {
    register({ kind, id, definition }) {
      const map = bucket(kind);
      if (map.has(id)) {
        if (map.get(id) === definition) return; // re-registering the same thing is a no-op
        throw new OrdinateError('duplicate-id', `A ${kind} named '${id}' is already registered`);
      }
      map.set(id, definition);
    },
    has: (kind, id) => bucket(kind).has(id),
    get: <T>(kind: RegistryKind, id: string) => bucket(kind).get(id) as T | undefined,
    require<T>(kind: RegistryKind, id: string): T {
      const map = bucket(kind);
      if (!map.has(id)) {
        throw new OrdinateError('unknown-type', unknownMessage(kind, id, [...map.keys()].sort()));
      }
      return map.get(id) as T;
    },
    list: (kind) => [...bucket(kind).keys()].sort(),
    use(items) {
      for (const item of Array.isArray(items) ? items : [items as Usable]) {
        if (!isPlugin(item)) {
          registry.register(item);
          continue;
        }
        const existing = plugins.get(item.id);
        if (existing === item) continue;
        if (existing) {
          throw new OrdinateError(
            'duplicate-id',
            `A plugin named '${item.id}' is already installed`,
          );
        }
        plugins.set(item.id, item);
        item.install(registry);
      }
    },
  };
  return registry;
}
