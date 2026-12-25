import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('timeline series', () => {
  const data = [
    { id: 'e1', date: '2026-01-15', title: 'Kickoff', group: 'Plan' },
    { id: 'e2', date: '2026-05-01', title: 'Beta', group: 'Build' },
    { id: 'e3', date: '2026-09-20', title: 'Launch', group: 'Release' },
  ];

  it('renders chronological spine, milestone dots, staggered labels, and group legend', () => {
    const svg = renderToSVG({ type: 'timeline', data }, { width: 520, height: 280 });
    expect(svg).toContain('Kickoff');
    expect(svg).toContain('Launch');
    expect(svg).toContain('<circle ');
    expect(svg).toContain('Plan');
  });

  it('validates empty data, duplicate IDs, and axes rejection', () => {
    expect(() => normalizeOptions({ type: 'timeline', data: [] })).toThrow(/at least one/);
    expect(() =>
      normalizeOptions({
        type: 'timeline',
        data: [
          { id: 'x', date: '2026-01-01', title: 'A' },
          { id: 'x', date: '2026-01-02', title: 'B' },
        ],
      }),
    ).toThrow(/Duplicate/);
    expect(() => normalizeOptions({ type: 'timeline', data, axes: {} })).toThrow(/axes/);
  });

  it('formats UTC boundary dates cleanly as Mon D without Intl overhead', () => {
    const svg = renderToSVG(
      {
        type: 'timeline',
        data: [
          { id: 'start', date: '2026-01-01', title: 'Year Start' },
          { id: 'end', date: '2026-12-31', title: 'Year End' },
        ],
      },
      { width: 520, height: 240 },
    );
    expect(svg).toContain('>Jan 1<');
    expect(svg).toContain('>Dec 31<');
  });
});
