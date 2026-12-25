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

  it('produces finite level paths for a 200-point bimodal dataset with separable KDE', () => {
    const bimodal = Array.from({ length: 200 }, (_, i) => {
      const c = i < 100 ? 2 : 8;
      return [c + Math.sin(i * 1.7) * 0.8, c + Math.cos(i * 2.3) * 0.8] as const;
    });
    const svg = renderToSVG(
      { type: 'contour', levels: 5, data: bimodal },
      { width: 460, height: 300 },
    );
    expect(svg).not.toMatch(/NaN|Infinity/);
    expect(svg.match(/<path [^>]*opacity="0\.88"/g)?.length).toBeGreaterThanOrEqual(4);
    expect(svg.match(/<path [^>]*opacity="0\.72"/g)?.length).toBeGreaterThanOrEqual(4);
  });
});
