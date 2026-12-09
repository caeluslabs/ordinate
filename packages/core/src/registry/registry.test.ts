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

  it('rolls back the whole batch without removing prior registrations', () => {
    const registry = createRegistry();
    registry.use(bar);
    const clash = { ...bar, definition: {} };
    expect(() => registry.use([line, clash])).toThrow(OrdinateError);
    expect(registry.list('series')).toEqual(['bar']);
    expect(registry.registrations).toEqual([bar]);
    registry.use(line);
    expect(registry.registrations).toEqual([bar, line]);
  });

  it('rolls back nested plugin registrations and identities, allowing a retry', () => {
    const registry = createRegistry();
    registry.use(bar);
    let fail = true;
    let installs = 0;
    const child: Plugin = {
      id: 'child',
      install(r) {
        installs++;
        r.register(line);
      },
    };
    const parent: Plugin = {
      id: 'parent',
      install(r) {
        r.use(child);
        if (fail) r.register({ ...bar, definition: {} });
      },
    };
    expect(() => registry.use(parent)).toThrow(OrdinateError);
    expect(registry.list('series')).toEqual(['bar']);
    fail = false;
    registry.use(parent);
    registry.use(parent);
    registry.use(child);
    expect(installs).toBe(2);
    expect(registry.list('series')).toEqual(['bar', 'line']);
  });

  it('rolls back caught nested failures to their own savepoint', () => {
    const registry = createRegistry();
    const extra = { kind: 'theme', id: 'extra', definition: {} } as const;
    const broken: Plugin = {
      id: 'broken',
      install(r) {
        r.register(extra);
        throw new Error('install failed');
      },
    };
    registry.use({
      id: 'parent',
      install(r) {
        r.register(bar);
        expect(registry.registrations).toEqual([]);
        expect(() => r.use(broken)).toThrow('install failed');
        expect(r.has('theme', 'extra')).toBe(false);
        r.register(line);
      },
    });
    expect(registry.registrations).toEqual([bar, line]);
    expect(registry.list('theme')).toEqual([]);
    registry.use({ id: 'broken', install: (r) => r.register(extra) });
    expect(registry.has('theme', 'extra')).toBe(true);
  });

  it('rolls back earlier plugins when a later plugin ID collides', () => {
    const registry = createRegistry();
    registry.use({ id: 'existing', install() {} });
    const first: Plugin = { id: 'first', install: (r) => r.register(bar) };
    expect(() => registry.use([first, { id: 'existing', install() {} }])).toThrow(OrdinateError);
    expect(registry.registrations).toEqual([]);
    registry.use(first);
    expect(registry.registrations).toEqual([bar]);
  });
});
