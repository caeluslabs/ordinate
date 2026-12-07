import { describe, expect, it } from 'vitest';
import { OrdinateError } from '../diagnostics/errors.js';
import { createRegistry, type Plugin } from './registry.js';

const bar = { kind: 'series', id: 'bar', definition: { marks: ['rect'] } } as const;
const line = { kind: 'series', id: 'line', definition: { marks: ['line'] } } as const;

describe('registry', () => {
  it('registers, reads and lists by kind, sorted', () => {
    const registry = createRegistry();
    registry.use([line, bar]);
    expect(registry.list('series')).toEqual(['bar', 'line']);
    expect(registry.has('series', 'bar')).toBe(true);
    expect(registry.get('series', 'bar')).toBe(bar.definition);
    expect(registry.list('renderer')).toEqual([]);
  });

  it('keeps instances isolated', () => {
    const a = createRegistry();
    const b = createRegistry();
    a.use(bar);
    expect(b.has('series', 'bar')).toBe(false);
  });

  it('allows re-registering the same definition but rejects a conflicting one', () => {
    const registry = createRegistry();
    registry.use(bar);
    expect(() => registry.use(bar)).not.toThrow();
    const clash = { ...bar, definition: { marks: ['point'] } };
    expect(() => registry.use(clash)).toThrow(OrdinateError);
    expect(() => registry.use(clash)).toThrow("A series named 'bar' is already registered");
  });

  it('suggests the closest id when a type is unknown', () => {
    const registry = createRegistry();
    registry.use([bar, line]);
    expect(() => registry.require('series', 'baar')).toThrow(
      "Unknown series 'baar'. Did you mean 'bar'? Available: bar, line.",
    );
  });

  it('installs plugins once and rejects a second plugin with the same id', () => {
    const registry = createRegistry();
    let installs = 0;
    const plugin: Plugin = {
      id: 'basics',
      install(r) {
        installs++;
        r.use([bar, line]);
      },
    };
    registry.use(plugin);
    registry.use(plugin);
    expect(installs).toBe(1);
    expect(registry.list('series')).toEqual(['bar', 'line']);
    expect(() => registry.use({ id: 'basics', install() {} })).toThrow(OrdinateError);
  });
});
