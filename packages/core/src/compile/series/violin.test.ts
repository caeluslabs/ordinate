import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('violin series', () => {
  it('renders vertical and horizontal KDE violins with inner box and median dot', () => {
    const v = renderToSVG(
      {
        type: 'violin',
        labels: ['A', 'B'],
        data: [
          [10, 12, 13, 14, 15, 22, 24],
          [5, 8, 9, 9, 10, 11, 15],
        ],
        style: { medianColor: '#ffffff', showBox: true },
      },
      { width: 420, height: 260 },
    );
    const h = renderToSVG(
      {
        type: 'violin',
        labels: ['A', 'B'],
        orientation: 'horizontal',
        bandwidth: 2,
        data: [
          [10, 12, 13, 14, 15, 22, 24],
          [5, 8, 9, 9, 10, 11, 15],
        ],
        style: { showBox: false },
      },
      { width: 420, height: 260 },
    );
    expect(v).toContain(' Z"');
    expect(v).toContain('<rect ');
    expect(v).toContain('<circle ');
    expect(h).not.toBe(v);
  });

  it('rejects empty data, invalid bandwidth, and category value axes', () => {
    expect(() => normalizeOptions({ type: 'violin', data: [] })).toThrow(/non-empty/);
    expect(() => normalizeOptions({ type: 'violin', data: [[]] })).toThrow(/non-empty/);
    expect(() => normalizeOptions({ type: 'violin', data: [[1, 2, 3]], bandwidth: -1 })).toThrow(
      /bandwidth/,
    );
    expect(() =>
      normalizeOptions({
        type: 'violin',
        data: [[1, 2, 3]],
        axes: { y: { type: 'category' } },
      }),
    ).toThrow(/linear or log/);
  });
});
