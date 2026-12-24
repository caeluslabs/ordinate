import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('errorBar series', () => {
  it('renders standalone positional error bars (vertical & horizontal) and composed bar + errorBar', () => {
    const v = renderToSVG(
      {
        type: 'errorBar',
        labels: ['A', 'B', 'C'],
        data: [
          ['A', 40, 32, 48],
          { x: 'B', value: 58, low: 49, high: 67 },
          { x: 'C', value: 45, low: 39, high: 52 },
        ],
        style: { capWidth: 12, whiskerWidth: 2 },
      },
      { width: 420, height: 260 },
    );
    expect(v).toContain('<path ');
    expect(v).toContain('<circle ');

    const composed = renderToSVG(
      {
        data: [
          { group: 'Ctrl', mean: 38, lo: 30, hi: 46 },
          { group: 'Test', mean: 54, lo: 47, hi: 61 },
        ],
        series: [
          { type: 'bar', id: 'bars', encode: { x: 'group', y: 'mean' } },
          { type: 'errorBar', id: 'ci', encode: { x: 'group', y: 'mean', low: 'lo', high: 'hi' } },
        ],
      },
      { width: 420, height: 260 },
    );
    expect(composed).toContain('<rect ');
    expect(composed).toContain('<path ');
    expect(composed).toContain('<circle ');
  });

  it('rejects low > high and category/time value axes', () => {
    expect(() => normalizeOptions({ type: 'errorBar', data: [['A', 10, 15, 5]] })).toThrow(
      /low <= high/,
    );
    expect(() =>
      normalizeOptions({
        type: 'errorBar',
        data: [['A', 10, 8, 12]],
        axes: { y: { type: 'category' } },
      }),
    ).toThrow(/linear or log/);
  });
});
