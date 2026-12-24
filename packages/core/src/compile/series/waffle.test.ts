import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('waffle series', () => {
  it('apportions exact tile count and renders percentage legend', () => {
    const svg = renderToSVG(
      {
        type: 'waffle',
        rows: 5,
        columns: 10,
        data: [
          { name: 'Organic', value: 60 },
          { name: 'Direct', value: 30 },
          { name: 'Social', value: 10 },
        ],
      },
      { width: 420, height: 300 },
    );
    expect(svg).toContain('Organic 60%');
    expect(svg).toContain('Direct 30%');
    expect(svg).toContain('Social 10%');
    // 50 rounded tiles + 3 legend swatches = 53 rects
    expect(svg.match(/<rect /g)?.length).toBeGreaterThanOrEqual(53);
  });

  it('rejects axes and non-integer grid dimensions', () => {
    expect(() =>
      normalizeOptions({ type: 'waffle', data: [{ name: 'A', value: 10 }], axes: {} }),
    ).toThrow(/axes/);
    expect(() =>
      normalizeOptions({ type: 'waffle', rows: 4.5, data: [{ name: 'A', value: 10 }] }),
    ).toThrow(/integer/);
  });
});
