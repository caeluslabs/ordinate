import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('dumbbell series', () => {
  it('renders horizontal and vertical connected start/end dot plots', () => {
    const h = renderToSVG(
      {
        type: 'dumbbell',
        data: [['Design', 40, 72], { name: 'Eng', start: 55, end: 81 }],
        style: { startColor: '#94a3b8', endColor: '#2563eb', lineColor: '#cbd5e1' },
      },
      { width: 420, height: 260 },
    );
    const v = renderToSVG(
      {
        type: 'dumbbell',
        orientation: 'vertical',
        data: [
          ['Q1', 20, 40],
          ['Q2', 30, 55],
        ],
      },
      { width: 420, height: 260 },
    );
    expect(h).toContain('#94a3b8');
    expect(h).toContain('#2563eb');
    expect(h).toContain('<circle ');
    expect(v).not.toBe(h);
  });

  it('rejects empty data and category value axes', () => {
    expect(() => normalizeOptions({ type: 'dumbbell', data: [] })).toThrow(/non-empty/);
    expect(() =>
      normalizeOptions({
        type: 'dumbbell',
        data: [['A', 1, 2]],
        axes: { x: { type: 'category' } },
      }),
    ).toThrow(/linear or log/);
  });
});
