import { describe, expect, it } from 'vitest';
import type { Composition } from './composition.js';

interface Sale {
  month: string;
  region: string;
  revenue: number;
}

describe('Composition', () => {
  it('describes a stacked column chart without a bar controller', () => {
    const stackedColumn = {
      coordinate: { type: 'cartesian' },
      adjustments: [{ type: 'stack', groupBy: 'month', mode: 'normal' }],
      marks: [{ type: 'rect', encode: { x: 'month', y: 'revenue', color: 'region' } }],
    } satisfies Composition<Sale>;

    expect(stackedColumn.marks[0].type).toBe('rect');
  });

  it('rejects channels that do not belong to a mark', () => {
    const bad = {
      coordinate: { type: 'polar' },
      // @ts-expect-error 'x' is not an arc channel; arcs need 'angle'
      marks: [{ type: 'arc', encode: { x: 'month' } }],
    } satisfies Composition<Sale>;
    expect(bad).toBeDefined();
  });
});
