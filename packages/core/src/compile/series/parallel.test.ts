import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('parallel series', () => {
  it('renders vertical dimension spines, polylines, ticks, and group legend', () => {
    const svg = renderToSVG(
      {
        type: 'parallel',
        dimensions: ['mpg', { key: 'hp', name: 'Power', min: 50, max: 300 }, 'weight'],
        data: [
          { name: 'A', group: 'Compact', values: { mpg: 36, hp: 130, weight: 2400 } },
          { name: 'B', group: 'SUV', values: { mpg: 21, hp: 260, weight: 4200 } },
        ],
      },
      { width: 480, height: 280 },
    );
    expect(svg).toContain('Power');
    expect(svg).toContain('Compact');
    expect(svg).toContain('SUV');
    expect(svg).toContain('<path ');
  });

  it('validates dimensions, axes rejection, and missing values', () => {
    expect(() =>
      normalizeOptions({
        type: 'parallel',
        dimensions: ['onlyOne'],
        data: [{ values: { onlyOne: 1 } }],
      }),
    ).toThrow(/at least 2/);
    expect(() =>
      normalizeOptions({
        type: 'parallel',
        dimensions: ['a', 'b'],
        data: [{ values: { a: 1, b: 2 } }],
        axes: {},
      }),
    ).toThrow(/axes/);
    expect(() =>
      normalizeOptions({
        type: 'parallel',
        dimensions: ['a', 'b'],
        data: [{ values: { a: 1 } }],
      }),
    ).toThrow(/values\.b/);
  });

  it('forwards style.lineDash onto compiled polyline paths', () => {
    const svg = renderToSVG(
      {
        type: 'parallel',
        dimensions: ['a', 'b'],
        data: [{ name: 'One', values: { a: 1, b: 2 } }],
        style: { lineDash: [4, 2] },
      },
      { width: 400, height: 240 },
    );
    expect(svg).toContain('stroke-dasharray="4 2"');
  });
});
