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

  it('assigns sequential palette colors to ungrouped nodes while keeping named group legend', () => {
    const svg = renderToSVG(
      {
        type: 'network',
        palette: ['#111111', '#222222', '#333333', '#444444', '#555555'],
        data: {
          nodes: [
            ...data.nodes,
            { id: 'n4', name: 'Extra 1', value: 6 },
            { id: 'n5', name: 'Extra 2', value: 6 },
          ],
          links: [
            ...data.links,
            { source: 'gw', target: 'n4', value: 2 },
            { source: 'api', target: 'n5', value: 2 },
          ],
        },
      },
      { width: 480, height: 320 },
    );
    expect(svg).toContain('fill="#111111"');
    expect(svg).toContain('fill="#222222"');
    expect(svg).toContain('fill="#333333"');
    expect(svg).toContain('fill="#444444"');
    expect(svg).toContain('fill="#555555"');
    expect(svg).toContain('>Edge</text>');
    expect(svg).toContain('>Core</text>');
    expect(svg).toContain('>Data</text>');
    // Legend should only include the 3 named groups, not ungrouped node names
    expect(svg.match(/width="10" height="10"/g)).toHaveLength(3);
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

  it('produces finite and distinct positions for a 60-node deterministic force graph', () => {
    const nodes = Array.from({ length: 60 }, (_, i) => ({
      id: `n${i}`,
      name: `Node ${i}`,
      group: `g${i % 4}`,
      value: 5 + (i % 10),
    }));
    const links = Array.from({ length: 120 }, (_, i) => ({
      source: `n${i % 60}`,
      target: `n${(i * 7 + 3) % 60}`,
      value: 1 + (i % 4),
    })).filter((l) => l.source !== l.target);
    const svg = renderToSVG(
      { type: 'network', data: { nodes, links }, layout: 'force' },
      { width: 640, height: 420 },
    );
    expect(svg).not.toMatch(/NaN|Infinity/);
    const circles = [...svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)];
    expect(circles).toHaveLength(60);
    const unique = new Set(
      circles.map((m) => `${Number(m[1]).toFixed(1)},${Number(m[2]).toFixed(1)}`),
    );
    expect(unique.size).toBe(60);
  });
});
