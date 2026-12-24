import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('venn series', () => {
  const data = [
    { sets: ['Design'], value: 40 },
    { sets: ['Eng'], value: 55 },
    { sets: ['Product'], value: 30 },
    { sets: ['Design', 'Eng'], value: 14 },
    { sets: ['Eng', 'Product'], value: 12 },
    { sets: ['Design', 'Product'], value: 8 },
    { sets: ['Design', 'Eng', 'Product'], value: 5 },
  ];

  it('renders proportional overlapping circles and labels', () => {
    const svg = renderToSVG({ type: 'venn', data }, { width: 480, height: 320 });
    expect(svg).toContain('Design');
    expect(svg).toContain('Eng');
    expect(svg).toContain('Product');
    expect(svg.match(/<circle /g)?.length).toBe(6);
  });

  it('rejects > 3 base sets, duplicate tuples, and axes', () => {
    expect(() =>
      normalizeOptions({
        type: 'venn',
        data: [
          { sets: ['A'], value: 10 },
          { sets: ['B'], value: 10 },
          { sets: ['C'], value: 10 },
          { sets: ['D'], value: 10 },
        ],
      }),
    ).toThrow(/at most 3/);
    expect(() =>
      normalizeOptions({
        type: 'venn',
        data: [
          { sets: ['A', 'B'], value: 5 },
          { sets: ['B', 'A'], value: 6 },
        ],
      }),
    ).toThrow(/Duplicate/);
    expect(() => normalizeOptions({ type: 'venn', data, axes: {} })).toThrow(/axes/);
  });
});
