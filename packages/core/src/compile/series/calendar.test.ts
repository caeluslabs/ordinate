import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('calendar series', () => {
  const sample = [
    ['2026-01-01', 2] as const,
    ['2026-01-05', 8] as const,
    { date: new Date(Date.UTC(2026, 2, 12)), value: null },
    ['2026-03-15', 14] as const,
  ];

  it('renders UTC week grid, month headers, weekday labels, and 5-step color ramp', () => {
    const svg = renderToSVG(
      { type: 'calendar', year: 2026, data: sample },
      { width: 640, height: 220 },
    );
    expect(svg).toContain('Mon');
    expect(svg).toContain('Jan');
    expect(svg).toContain('#ebedf0');
    expect(svg).toContain('#216e39');
    expect(svg.match(/height="10"/g)).toHaveLength(5);
  });

  it('supports custom palettes and rejects invalid inputs', () => {
    const svg = renderToSVG(
      {
        type: 'calendar',
        data: sample,
        palette: ['#fee2e2', '#dc2626'],
        legend: { position: 'top' },
      },
      { width: 480, height: 200 },
    );
    expect(svg).toContain('#dc2626');
    expect(() => normalizeOptions({ type: 'calendar', data: sample, axes: {} })).toThrow(/axes/);
    expect(() => normalizeOptions({ type: 'calendar', data: sample, palette: ['#fff'] })).toThrow(
      /two colors/,
    );
    expect(() =>
      normalizeOptions({
        type: 'calendar',
        data: [
          ['2026-01-01', 1],
          ['2026-01-01', 2],
        ],
      }),
    ).toThrow(/Duplicate/);
    expect(() => normalizeOptions({ type: 'calendar', data: [['2026-02-30', 1]] })).toThrow(
      /Invalid calendar date/,
    );
    expect(() => normalizeOptions({ type: 'calendar', data: sample, year: 2026.5 })).toThrow(
      /integer/,
    );
  });
});
