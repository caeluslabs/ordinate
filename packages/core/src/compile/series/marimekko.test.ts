import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('marimekko series', () => {
  const data = [
    {
      name: 'NA',
      segments: [
        { name: 'Pro', value: 50 },
        { name: 'Std', value: 30 },
      ],
    },
    {
      name: 'EU',
      segments: [
        { name: 'Pro', value: 25 },
        { name: 'Std', value: 15 },
      ],
    },
  ];

  it('renders variable-width columns, percentage Y ticks, headers, and legend', () => {
    const svg = renderToSVG({ type: 'marimekko', data }, { width: 480, height: 300 });
    expect(svg).toContain('NA');
    expect(svg).toContain('EU');
    expect(svg).toContain('100%');
    expect(svg).toContain('Pro');
    expect(svg).toContain('Std');
  });

  it('rejects empty columns, zero-total columns, and axes', () => {
    expect(() => normalizeOptions({ type: 'marimekko', data: [] })).toThrow(/at least one column/);
    expect(() =>
      normalizeOptions({
        type: 'marimekko',
        data: [{ name: 'Empty', segments: [{ name: 'A', value: 0 }] }],
      }),
    ).toThrow(/total must be > 0/);
    expect(() => normalizeOptions({ type: 'marimekko', data, axes: {} })).toThrow(/axes/);
  });
});
