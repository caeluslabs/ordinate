import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('streamgraph series', () => {
  const data = {
    labels: ['Q1', 'Q2', 'Q3', 'Q4'],
    series: [
      { name: 'Streaming', values: [24, 30, 38, 42] },
      { name: 'Podcasts', values: [12, 16, 18, 22] },
      { name: 'Radio', values: [30, 26, 22, 18] },
    ],
  };

  it('renders smooth ribbons for wiggle, silhouette, and expand offsets', () => {
    const w = renderToSVG(
      { type: 'streamgraph', offset: 'wiggle', data },
      { width: 480, height: 300 },
    );
    const s = renderToSVG(
      { type: 'streamgraph', offset: 'silhouette', data },
      { width: 480, height: 300 },
    );
    const e = renderToSVG(
      { type: 'streamgraph', offset: 'expand', data },
      { width: 480, height: 300 },
    );
    expect(w).toContain(' C ');
    expect(w).toContain('Streaming');
    expect(w).not.toBe(s);
    expect(s).not.toBe(e);
  });

  it('rejects mismatched values length, axes, and invalid offset', () => {
    expect(() =>
      normalizeOptions({
        type: 'streamgraph',
        data: { labels: ['A', 'B'], series: [{ name: 'X', values: [1] }] },
      }),
    ).toThrow(/matching labels length/);
    expect(() => normalizeOptions({ type: 'streamgraph', data, axes: {} })).toThrow(/axes/);
    expect(() =>
      normalizeOptions({ type: 'streamgraph', data, offset: 'zero' as never }),
    ).toThrow();
  });
});
