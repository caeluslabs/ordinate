import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('hexbin series', () => {
  it('bins 2D points onto pointy-top hexagons with color ramp', () => {
    const svg = renderToSVG(
      {
        type: 'hexbin',
        radius: 14,
        data: [
          [1, 2],
          [1.1, 2.05],
          [1.05, 1.98],
          [8, 9],
          [8.2, 8.9],
        ],
        style: { colorRange: ['#dbeafe', '#1d4ed8'] },
      },
      { width: 420, height: 260 },
    );
    expect(svg).toContain('#dbeafe');
    expect(svg).toContain('#1d4ed8');
    expect(svg).toContain(' Z"');
  });

  it('validates radius and colorRange', () => {
    expect(() => normalizeOptions({ type: 'hexbin', data: [[1, 2]], radius: -5 })).toThrow(
      /radius/,
    );
    expect(() =>
      normalizeOptions({
        type: 'hexbin',
        data: [[1, 2]],
        style: { colorRange: ['#fff'] },
      }),
    ).toThrow(/at least 2/);
  });
});
