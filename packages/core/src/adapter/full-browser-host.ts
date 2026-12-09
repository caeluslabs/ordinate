import { createBrowserHost as createHost, type HostEnvironment } from './dom-host.js';
import { a11y, tooltip } from '../entries/components.js';
import { createRegistry, type Usable } from '../registry/registry.js';

/** Compatibility helper for the unstable /internal entry, with both DOM overlays. */
export function createBrowserHost(container: string | HTMLElement): HostEnvironment {
  const registry = createRegistry();
  registry.use([tooltip, a11y] as unknown as Usable[]);
  return createHost(container, registry);
}
