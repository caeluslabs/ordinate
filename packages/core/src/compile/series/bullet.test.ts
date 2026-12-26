import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('bullet series', () => {
  const sample = [
    { name: 'Revenue', value: 270, target: 250, ranges: [150, 225, 300] as const },
    { name: 'Profit', value: 22, target: 25, ranges: [15, 20, 30] as const },
  ];

  it('renders horizontal and vertical qualitative ranges, actual bars, and targets', () => {
    const h = renderToSVG(
      { type: 'bullet', data: sample, orientation: 'horizontal' },
      { width: 480, height: 220 },
    );
    const v = renderToSVG(
      {
        type: 'bullet',
        data: sample,
        orientation: 'vertical',
        style: { rangeColors: ['#fecaca', '#fde68a', '#bbf7d0'], targetColor: '#111827' },
      },
      { width: 480, height: 260 },
    );
    expect(h).toContain('Revenue');
    expect(h).toContain('Profit');
    expect(h).not.toBe(v);
    expect(v).toContain('#fecaca');
    expect(v).toContain('#111827');
  });

  it('validates invalid options and bullet items', () => {
    expect(() => normalizeOptions({ type: 'bullet', data: sample, axes: {} })).toThrow(/axes/);
    expect(() =>
      normalizeOptions({ type: 'bullet', data: sample, tooltip: { trigger: 'axis' } }),
    ).toThrow(/item tooltips/);
    expect(() => normalizeOptions({ type: 'bullet', data: [] })).toThrow(/at least one/);
    expect(() =>
      normalizeOptions({ type: 'bullet', data: [{ name: 'A', value: -1, ranges: [10] }] }),
    ).toThrow();
    expect(() =>
      normalizeOptions({ type: 'bullet', data: [{ name: 'A', value: 5, ranges: [] }] }),
    ).toThrow(/non-empty/);
    expect(() =>
      normalizeOptions({
        type: 'bullet',
        data: [
          { name: 'A', value: 5, ranges: [10] },
          { name: 'A', value: 8, ranges: [10] },
        ],
      }),
    ).toThrow(expect.objectContaining({ path: 'data[1].name' }));
  });
});
