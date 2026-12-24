import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('density series', () => {
  it('renders Gaussian KDE curves with and without area fill and record encode', () => {
    const withArea = renderToSVG(
      {
        type: 'density',
        data: [12, 14, 15, 18, 20, 22, 25, 26],
        area: true,
      },
      { width: 420, height: 260 },
    );
    const lineOnly = renderToSVG(
      {
        type: 'density',
        data: [{ v: 12 }, { v: 14 }, { v: 15 }, { v: 18 }, { v: 20 }],
        encode: { value: 'v' },
        area: false,
        bandwidth: 2,
      },
      { width: 420, height: 260 },
    );
    expect(withArea).toContain(' Z"');
    expect(lineOnly).toContain('<path ');
    expect(withArea).not.toBe(lineOnly);
  });

  it('rejects fewer than 2 observations and non-positive bandwidth', () => {
    expect(() => normalizeOptions({ type: 'density', data: [5] })).toThrow(/at least 2/);
    expect(() => normalizeOptions({ type: 'density', data: [1, 2, 3], bandwidth: 0 })).toThrow(
      /bandwidth/,
    );
  });
});
