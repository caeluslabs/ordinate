import { describe, expect, it } from 'vitest';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import type { GroupNode } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { compileScene } from './compile-scene.js';

const config = { width: 480, height: 300, measurer: createApproximateMeasurer() };

describe('inferred stack domains (#46)', () => {
  it.each([
    { a: [10, 20], b: [30, 30], domain: [0, 50] },
    { a: [-10, -20], b: [-30, -30], domain: [-50, 0] },
    { a: [10, -20], b: [-30, 40], domain: [-30, 40] },
    { a: [0, 10, null], b: [0, null, 30], domain: [0, 30] },
    { a: [0, 0], b: [0, 0], domain: [0, 0] },
  ])('contains every stack interval and projected area vertex ($domain)', ({ a, b, domain }) => {
    const opts = normalizeOptions({
      series: [
        { id: 'a', type: 'line', stack: 's', area: true, data: a },
        { id: 'b', type: 'line', stack: 's', area: true, data: b },
      ],
    });
    const data = prepareData(opts);
    expect(data.axes.get('y')?.domain).toEqual(domain);
    const [lo, hi] = domain as [number, number];
    for (const ranges of data.adjustments!.stackRanges.values()) {
      for (let i = 0; i < ranges.length; i++) {
        const value = ranges[i]!;
        if (Number.isNaN(value)) continue;
        expect(value).toBeGreaterThanOrEqual(lo);
        expect(value).toBeLessThanOrEqual(hi);
      }
    }
    const result = compileScene(opts, data, config);
    const { plot } = result.layout;
    const assertY = (y: number) => {
      expect(y).toBeGreaterThanOrEqual(plot.y - 0.001);
      expect(y).toBeLessThanOrEqual(plot.y + plot.height + 0.001);
    };
    for (const anchor of result.anchors) assertY(anchor.y);
    for (const node of result.scene.root.children) {
      if (node.kind !== 'group' || !node.id?.startsWith('series-')) continue;
      for (const child of node.children) {
        if (child.kind !== 'path') continue;
        const coords = child.d.match(/-?[\d.]+/g)!.map(Number);
        for (let i = 1; i < coords.length; i += 2) assertY(coords[i]!);
      }
    }
  });

  it('retains independent full and visible extents, including an entirely hidden axis', () => {
    const opts = normalizeOptions({
      axes: { y2: { position: 'right' } },
      series: [
        { id: 'a', type: 'line', stack: 's', data: [10, 20] },
        { id: 'b', type: 'line', stack: 's', data: [30, 30] },
        { id: 'plain', type: 'line', data: [15, 25] },
        { id: 'other', type: 'line', axis: { y: 'y2' }, data: [200, 300] },
      ],
    });
    const base = prepareData(opts);
    expect(base.axes.get('y')?.domain).toEqual([0, 50]);
    expect(base.axes.get('y2')?.domain).toEqual([200, 300]);
    const hidden = new Set(['b', 'plain']);
    const visible = prepareData(opts, hidden);
    expect(visible.axes.get('y')?.domain).toEqual([0, 20]);
    expect(visible.adjustments!.stackAxisExtents.get('y')).toMatchObject({
      fullMin: 0,
      fullMax: 50,
      visMin: 0,
      visMax: 20,
    });
    expect(visible.adjustments!.stackRanges.has('b')).toBe(false);
    const noStacks = prepareData(opts, new Set(['a', 'b']));
    expect(noStacks.axes.get('y')?.domain).toEqual([15, 25]);
    const hiddenAxis = prepareData(opts, new Set(['a', 'b', 'plain']));
    expect(hiddenAxis.axes.get('y')?.domain).toEqual([0, 50]);
    expect(hiddenAxis.axes.get('y2')?.domain).toEqual([200, 300]);
    const allHidden = prepareData(opts, new Set(['a', 'b', 'plain', 'other']));
    expect(allHidden.axes.get('y')?.domain).toEqual([0, 50]);
  });

  it.each([
    { bounds: { min: 5 }, domain: [5, 50] },
    { bounds: { max: 40 }, domain: [0, 40] },
    { bounds: { min: 5, max: 40 }, domain: [5, 40] },
  ])('respects explicit bounds ($domain) without altering intervals', ({ bounds, domain }) => {
    const opts = normalizeOptions({
      axes: { y: bounds },
      series: [
        { id: 'a', type: 'line', stack: 's', data: [10, 20] },
        { id: 'b', type: 'line', stack: 's', data: [30, 30] },
      ],
    });
    const data = prepareData(opts);
    expect(data.axes.get('y')?.domain).toEqual(domain);
    expect(data.adjustments!.stackRanges.get('a')!.slice(0, 2)).toEqual(new Float64Array([0, 10]));
    expect(data.adjustments!.stackRanges.get('b')!.slice(2, 4)).toEqual(new Float64Array([20, 50]));
  });

  it('does not zero-anchor unstacked lines or stacks with no valid values', () => {
    const opts = normalizeOptions({
      series: [
        { id: 'a', type: 'line', stack: 's', data: [null, null] },
        { id: 'b', type: 'line', data: [10, 20] },
      ],
    });
    expect(prepareData(opts).axes.get('y')?.domain).toEqual([10, 20]);
  });

  it.each(['line', 'bar'] as const)('preserves percent stack domains for %s', (type) => {
    const opts = normalizeOptions({
      series: [
        { id: 'a', type, stack: 's', stackMode: 'percent', data: [0, 10, null] },
        { id: 'b', type, stack: 's', stackMode: 'percent', data: [0, 30, 20] },
      ],
    });
    const data = prepareData(opts);
    expect(data.axes.get('y')?.domain).toEqual([0, 100]);
    expect(Number.isNaN(data.adjustments!.stackRanges.get('a')![0]!)).toBe(true);
    expect(data.adjustments!.stackRanges.get('b')!.slice(2, 4)).toEqual(
      new Float64Array([25, 100]),
    );
    const hidden = prepareData(opts, new Set(['b']));
    expect(hidden.axes.get('y')?.domain).toEqual([0, 100]);
    expect(hidden.adjustments!.stackRanges.get('a')!.slice(2, 4)).toEqual(
      new Float64Array([0, 100]),
    );
  });

  it.each(['vertical', 'horizontal'] as const)('contains %s stacked bars', (orientation) => {
    const opts = normalizeOptions({
      series: [
        { id: 'a', type: 'bar', orientation, stack: 's', data: [10, 20] },
        { id: 'b', type: 'bar', orientation, stack: 's', data: [30, 30] },
      ],
    });
    const data = prepareData(opts);
    expect(data.axes.get(orientation === 'horizontal' ? 'x' : 'y')?.domain).toEqual([0, 50]);
    const result = compileScene(opts, data, config);
    const { plot } = result.layout;
    const series = result.scene.root.children.filter(
      (n): n is GroupNode => n.kind === 'group' && n.id?.startsWith('series-') === true,
    );
    const bars = series.flatMap((g) => g.children).filter((n) => n.kind === 'rect');
    expect(bars).toHaveLength(4);
    for (const bar of bars) {
      expect(bar.x).toBeGreaterThanOrEqual(plot.x - 0.001);
      expect(bar.y).toBeGreaterThanOrEqual(plot.y - 0.001);
      expect(bar.x + bar.width).toBeLessThanOrEqual(plot.x + plot.width + 0.001);
      expect(bar.y + bar.height).toBeLessThanOrEqual(plot.y + plot.height + 0.001);
    }
  });
});
