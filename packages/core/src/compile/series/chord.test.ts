import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('chord series', () => {
  const data = {
    names: ['Americas', 'Europe', 'APAC'],
    matrix: [
      [0, 12, 8],
      [10, 0, 6],
      [7, 5, 0],
    ],
  };

  it('renders proportional outer arcs, Bezier ribbons, and rim labels', () => {
    const svg = renderToSVG({ type: 'chord', data }, { width: 480, height: 360 });
    expect(svg).toContain('Americas');
    expect(svg).toContain('Europe');
    expect(svg).toContain(' Q ');
  });

  it('rejects non-square matrix, negative flow, zero flow, and axes', () => {
    expect(() =>
      normalizeOptions({ type: 'chord', data: { names: ['A', 'B'], matrix: [[0, 1]] } }),
    ).toThrow(/row count/);
    expect(() =>
      normalizeOptions({
        type: 'chord',
        data: {
          names: ['A', 'B'],
          matrix: [
            [0, -1],
            [1, 0],
          ],
        },
      }),
    ).toThrow();
    expect(() =>
      normalizeOptions({
        type: 'chord',
        data: {
          names: ['A', 'B'],
          matrix: [
            [0, 0],
            [0, 0],
          ],
        },
      }),
    ).toThrow(/positive flow/);
    expect(() => normalizeOptions({ type: 'chord', data, axes: {} })).toThrow(/axes/);
  });
});
