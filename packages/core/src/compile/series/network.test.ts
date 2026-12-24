import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('network series', () => {
  const data = {
    nodes: [
      { id: 'gw', name: 'Gateway', group: 'Edge', value: 12 },
      { id: 'api', name: 'API', group: 'Core', value: 10 },
      { id: 'db', name: 'DB', group: 'Data', value: 8 },
    ],
    links: [
      { source: 'gw', target: 'api', value: 5 },
      { source: 'api', target: 'db', value: 3 },
    ],
  };

  it('renders deterministic force and circular layouts with group legend', () => {
    const f = renderToSVG({ type: 'network', data, layout: 'force' }, { width: 480, height: 320 });
    const c = renderToSVG(
      { type: 'network', data, layout: 'circular' },
      { width: 480, height: 320 },
    );
    expect(f).toContain('<circle ');
    expect(f).toContain('<path ');
    expect(f).toContain('Edge');
    expect(f).not.toBe(c);
  });

  it('validates duplicate node IDs, unknown link targets, and axes rejection', () => {
    expect(() =>
      normalizeOptions({
        type: 'network',
        data: { nodes: [{ id: 'a' }, { id: 'a' }], links: [] },
      }),
    ).toThrow(/Duplicate/);
    expect(() =>
      normalizeOptions({
        type: 'network',
        data: { nodes: [{ id: 'a' }], links: [{ source: 'a', target: 'missing' }] },
      }),
    ).toThrow(/Unknown target/);
    expect(() => normalizeOptions({ type: 'network', data, axes: {} })).toThrow(/axes/);
  });
});
