import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('contour series', () => {
  const pts = [
    [1, 1],
    [1.2, 1.3],
    [1.5, 0.9],
    [5, 5],
    [5.2, 4.8],
    [4.9, 5.3],
  ] as const;

  it('renders filled Marching Squares bands and isolines clipped to plot', () => {
    const svg = renderToSVG(
      { type: 'contour', levels: 6, data: pts, style: { showPoints: true } },
      { width: 460, height: 300 },
    );
    expect(svg).toContain('<path ');
    expect(svg).toContain('<circle ');
    expect(svg).toContain('overflow="hidden"');
  });

  it('rejects out-of-range or non-integer levels', () => {
    expect(() => normalizeOptions({ type: 'contour', levels: 1, data: pts })).toThrow();
    expect(() => normalizeOptions({ type: 'contour', levels: 5.5, data: pts })).toThrow(/integer/);
  });
});
