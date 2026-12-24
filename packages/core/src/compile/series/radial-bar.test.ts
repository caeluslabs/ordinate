import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('radialBar series', () => {
  it('renders concentric rounded arcs and ring labels', () => {
    const svg = renderToSVG(
      {
        type: 'radialBar',
        max: 100,
        data: [
          { name: 'Platform', value: 92 },
          { name: 'Growth', value: 78 },
        ],
      },
      { width: 420, height: 300 },
    );
    expect(svg).toContain('Platform 92');
    expect(svg).toContain('Growth 78');
    expect(svg).toContain('<path ');
  });

  it('rejects Cartesian axes, axis tooltip trigger, and invalid sweep', () => {
    expect(() =>
      normalizeOptions({ type: 'radialBar', data: [{ name: 'A', value: 50 }], axes: {} }),
    ).toThrow(/axes/);
    expect(() =>
      normalizeOptions({
        type: 'radialBar',
        data: [{ name: 'A', value: 50 }],
        tooltip: { trigger: 'axis' },
      }),
    ).toThrow(/item/);
    expect(() =>
      normalizeOptions({
        type: 'radialBar',
        data: [{ name: 'A', value: 50 }],
        startAngle: 90,
        endAngle: 60,
      }),
    ).toThrow(/sweep/);
  });
});
