import { describe, expect, it } from 'vitest';
import { Chart as InternalChart } from './chart/chart.js';
import { linkCharts as InternalLinkCharts } from './chart/link.js';
import { OrdinateError as InternalOrdinateError } from './diagnostics/errors.js';
import { Chart, OrdinateError, defineOptions, linkCharts, token, type ErrorCode } from './index.js';

// Compile-only verification that public `Chart` matches the 3-arg v0.4 contract without leaking `ChartServices`.
function _assertPublicContract(): void {
  const data = [{ month: 'Jan', rev: 100 }];
  const opts = defineOptions({
    data,
    axes: { y2: { position: 'right' } },
    series: [{ id: 'rev', type: 'bar', encode: { x: 'month', y: 'rev' }, axis: { y: 'y2' } }],
  });
  const chart: Chart<(typeof data)[number], 'y2', 'rev'> = new Chart('#c', opts, {
    renderer: 'canvas',
  });
  chart.on('click', { series: 'rev' }, (e) => {
    void e.datum;
  });
  // @ts-expect-error unknown scoped series id
  chart.on('click', { series: 'typo' }, () => {});
  // @ts-expect-error public Chart constructor does not expose internal 4th `services` parameter
  new Chart('#c', { type: 'bar', data: [1, 2] }, { renderer: 'canvas' }, {});
}
void _assertPublicContract;

describe('public entry (@caelushq/ordinate)', () => {
  it('exports runtime Chart, OrdinateError, defineOptions, and token matching internal identity', () => {
    expect(Object.getPrototypeOf(Chart)).toBe(InternalChart);
    expect(OrdinateError).toBe(InternalOrdinateError);

    expect(token('accent-1')).toBe('$accent-1');
    expect(token('accent-2', 0.5)).toBe('$accent-2/50');

    const raw = { type: 'bar' as const, data: [10, 20] };
    expect(defineOptions(raw)).toBe(raw);

    const err = new OrdinateError('invalid-option', 'Bad bound', { path: 'axes.y.min' });
    const code: ErrorCode = err.code;
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(OrdinateError);
    expect(code).toBe('invalid-option');
    expect(err.path).toBe('axes.y.min');
    expect(() => new Chart('#chart', raw)).toThrow(OrdinateError);
  });

  it('exports linkCharts matching internal identity and validating chart instances', () => {
    expect(linkCharts).toBe(InternalLinkCharts);
    expect(() => linkCharts([{} as never])).toThrow(
      expect.objectContaining({ code: 'invalid-option', path: 'charts[0]' }),
    );
    const unsub = linkCharts([]);
    expect(typeof unsub).toBe('function');
    unsub();
    unsub();
  });
});
