import { describe, expect, it } from 'vitest';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import type { GroupNode, PathNode, Scene } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { compileScene } from './compile-scene.js';

const measurer = createApproximateMeasurer();
const config = { width: 400, height: 240, measurer };
const count = 5000;

function group(scene: Scene, id: string): GroupNode {
  const node = scene.root.children.find(
    (n): n is GroupNode => n.kind === 'group' && n.id === `series-${id}`,
  );
  if (!node) throw new Error(`Missing series ${id}`);
  return node;
}

function paths(scene: Scene, id: string): PathNode[] {
  return group(scene, id).children.filter((n): n is PathNode => n.kind === 'path');
}

function vertices(d: string): number[][] {
  return d
    .trim()
    .replace(/ Z$/, '')
    .split(/[ML] /)
    .filter(Boolean)
    .map((pair) => pair.trim().split(' ').map(Number));
}

describe('stacked line and area decimation (#44, #70)', () => {
  it.each(['positive', 'negative', 'mixed', 'percent'] as const)(
    'preserves the shared boundary for %s stacks',
    (mode) => {
      const data = Array.from({ length: count }, (_, i) => {
        const sign = mode === 'negative' || (mode === 'mixed' && i % 9 < 4) ? -1 : 1;
        return {
          id: `row-${i}`,
          x: i,
          a: sign * (30 + Math.sin(i * 0.19) * 20),
          b: sign * (40 + Math.cos(i * 0.31) * 30),
        };
      });
      const options = (decimation: 'auto' | 'off') =>
        normalizeOptions({
          data,
          dataKey: 'id',
          series: ['a', 'b'].map((id) => ({
            id,
            type: 'line',
            area: true,
            stack: 'total',
            stackMode: mode === 'percent' ? 'percent' : 'normal',
            decimation,
            encode: { x: 'x', y: id },
          })),
        });
      const opts = options('auto');
      const result = compileScene(opts, prepareData(opts), config);
      const off = options('off');
      const reference = compileScene(off, prepareData(off), config);
      for (const id of ['a', 'b']) {
        if (mode === 'mixed') expect(paths(result.scene, id)).toEqual(paths(reference.scene, id));
        expect(group(result.scene, id).children.filter((n) => n.kind === 'circle')).toHaveLength(0);
      }

      const lower = vertices(paths(result.scene, 'a').find((p) => p.id === 'line-0')!.d);
      const upper = vertices(paths(result.scene, 'b').find((p) => p.id === 'area-0')!.d);
      if (mode === 'mixed') expect(lower).toHaveLength(count);
      else expect(lower.length).toBeLessThan(count);
      expect(upper).toHaveLength(lower.length * 2);
      expect(upper.slice(lower.length).reverse()).toEqual(lower);
      const fullLower = vertices(paths(reference.scene, 'a').find((p) => p.id === 'line-0')!.d);
      expect(lower[0]).toEqual(fullLower[0]);
      expect(lower.at(-1)).toEqual(fullLower.at(-1));
      expect(Math.min(...lower.map((p) => p[1]!))).toBe(Math.min(...fullLower.map((p) => p[1]!)));
      expect(Math.max(...lower.map((p) => p[1]!))).toBe(Math.max(...fullLower.map((p) => p[1]!)));
      expect(result.anchors).toEqual(reference.anchors);
      expect(result.anchors.filter((a) => a.seriesId === 'a').map((a) => a.key)).toEqual(
        data.map((row) => row.id),
      );
    },
  );

  it.each([{ smooth: true }, { step: 'before' }, { step: 'middle' }, { step: 'after' }])(
    'retains full path geometry and disjoint null segments with %j',
    (curve) => {
      const a = Array.from({ length: 2000 }, (_, i) => [i, i === 900 ? null : 20 + (i % 71)]);
      const b = Array.from({ length: 2000 }, (_, i) => [i, i === 900 ? null : 40 + (i % 39)]);
      const options = normalizeOptions({
        series: [
          { id: 'a', type: 'line', stack: 's', data: a, ...curve },
          { id: 'b', type: 'line', stack: 's', data: b, area: true, ...curve },
        ],
      });
      const auto = compileScene(options, prepareData(options), config);
      const full = compileScene(options, prepareData(options), { ...config, fullResolution: true });
      for (const id of ['a', 'b']) {
        expect(paths(auto.scene, id)).toEqual(paths(full.scene, id));
        expect(paths(auto.scene, id).filter((p) => p.id?.startsWith('line-'))).toHaveLength(2);
        expect(auto.anchors.filter((p) => p.seriesId === id)).toHaveLength(1999);
        expect(auto.anchors.some((p) => p.seriesId === id && p.dataIndex === 900)).toBe(false);
      }
      expect(auto.anchors).toEqual(full.anchors);
      expect(paths(auto.scene, 'a')).toHaveLength(2);
      expect(paths(auto.scene, 'b')).toHaveLength(4);

      const hidden = new Set(['a']);
      const visible = compileScene(options, prepareData(options, hidden), { ...config, hidden });
      const visibleFull = compileScene(options, prepareData(options, hidden), {
        ...config,
        hidden,
        fullResolution: true,
      });
      expect(visible.anchors.every((p) => p.seriesId === 'b')).toBe(true);
      expect(paths(visible.scene, 'b')).toEqual(paths(visibleFull.scene, 'b'));
    },
  );

  it('retains stacked paths when decimation modes differ and still decimates unstacked lines', () => {
    const data = Array.from({ length: 2000 }, (_, i) => [i, 50 + Math.sin(i / 10) * 20]);
    const opts = normalizeOptions({
      series: [
        { id: 'a', type: 'line', stack: 's', area: true, data, decimation: 'off' },
        { id: 'b', type: 'line', stack: 's', area: true, data },
        { id: 'c', type: 'line', data },
      ],
    });
    const { scene } = compileScene(opts, prepareData(opts), config);
    for (const id of ['a', 'b']) {
      expect(vertices(paths(scene, id).find((p) => p.id === 'line-0')!.d)).toHaveLength(2000);
    }
    expect(group(scene, 'a').children.filter((n) => n.kind === 'circle')).toHaveLength(2000);
    expect(group(scene, 'b').children.filter((n) => n.kind === 'circle')).toHaveLength(0);
    expect(vertices(paths(scene, 'c').find((p) => p.id === 'line-0')!.d).length).toBeLessThan(2000);
  });

  it('keeps opposite-sign stack members on independent zero baselines', () => {
    const a = Array.from({ length: count }, (_, i) => [
      i,
      (i % 2 === 0 ? 1 : -1) * (30 + Math.sin(i * 0.19) * 20),
    ]);
    const b = a.map(([x, y]) => [x, -y! * 0.5]);
    const opts = normalizeOptions({
      axes: { y: { min: -60, max: 60 } },
      series: [
        { id: 'a', type: 'line', stack: 's', area: true, data: a },
        { id: 'b', type: 'line', stack: 's', area: true, data: b },
      ],
    });
    const data = prepareData(opts);
    const auto = compileScene(opts, data, config);
    const full = compileScene(opts, data, { ...config, fullResolution: true });
    for (const id of ['a', 'b']) {
      expect(paths(auto.scene, id)).toEqual(paths(full.scene, id));
    }
    const area = (id: string) => vertices(paths(auto.scene, id).find((p) => p.id === 'area-0')!.d);
    const lower = area('a');
    const upper = area('b');
    expect(lower).toHaveLength(count * 2);
    expect(upper).toHaveLength(count * 2);
    const baseline = lower.slice(count).reverse();
    expect(upper.slice(count).reverse()).toEqual(baseline);
    const zeroY = baseline[0]![1]!;
    expect(baseline.every((p) => p[1] === zeroY)).toBe(true);
    for (let i = 0; i < count; i++) {
      const ay = lower[i]![1]!;
      const by = upper[i]![1]!;
      expect((ay - zeroY) * (by - zeroY)).toBeLessThan(0);
      expect(lower[i]![0]).toBe(upper[i]![0]);
    }
    expect(auto.anchors).toEqual(full.anchors);
  });

  it.each(['shifted', 'duplicate', 'reordered', 'short', 'step', 'smooth'] as const)(
    'falls back for incompatible %s grids or interpolation',
    (kind) => {
      const a = Array.from({ length: count }, (_, i) => [i, 20 + Math.sin(i / 10)]);
      const b = a.map((p) => [...p]);
      if (kind === 'shifted') b[100]![0] = 100.5;
      if (kind === 'duplicate') b[100]![0] = 99;
      if (kind === 'reordered') [b[100], b[101]] = [b[101]!, b[100]!];
      if (kind === 'short') b.pop();
      const opts = normalizeOptions({
        series: [
          { id: 'a', type: 'line', stack: 's', area: true, data: a },
          {
            id: 'b',
            type: 'line',
            stack: 's',
            area: true,
            data: b,
            ...(kind === 'step' && { step: 'before' }),
            ...(kind === 'smooth' && { smooth: true }),
          },
        ],
      });
      const data = prepareData(opts);
      const auto = compileScene(opts, data, config);
      const full = compileScene(opts, data, { ...config, fullResolution: true });
      for (const id of ['a', 'b']) expect(paths(auto.scene, id)).toEqual(paths(full.scene, id));
      expect(auto.anchors).toEqual(full.anchors);
    },
  );

  it('coordinates visible members independently of another stack and hidden off members', () => {
    const a = Array.from({ length: count }, (_, i) => [i, 20 + Math.sin(i / 10)]);
    const b = a.map(([x, y]) => [x, 2 * y!]);
    const opts = normalizeOptions({
      series: [
        { id: 'a', type: 'line', stack: 's', area: true, data: a },
        { id: 'b', type: 'line', stack: 's', area: true, data: b },
        { id: 'hidden', type: 'line', stack: 's', decimation: 'off', data: b },
        { id: 'c', type: 'line', stack: 't', decimation: 'off', data: a },
        { id: 'd', type: 'line', stack: 't', area: true, data: b },
      ],
    });
    const hidden = new Set(['hidden']);
    const data = prepareData(opts, hidden);
    const auto = compileScene(opts, data, { ...config, hidden });
    const full = compileScene(opts, data, { ...config, hidden, fullResolution: true });
    const lower = vertices(paths(auto.scene, 'a').find((p) => p.id === 'line-0')!.d);
    const upper = vertices(paths(auto.scene, 'b').find((p) => p.id === 'area-0')!.d);
    expect(lower.length).toBeLessThan(count);
    expect(upper.slice(lower.length).reverse()).toEqual(lower);
    for (const id of ['c', 'd']) expect(paths(auto.scene, id)).toEqual(paths(full.scene, id));
    expect(auto.anchors).toEqual(full.anchors);
    expect(auto.anchors.every((p) => p.seriesId !== 'hidden')).toBe(true);
  });

  it('coordinates fixed opposite-sign members without joining their sign branches', () => {
    const a = Array.from({ length: count }, (_, i) => [i, 20 + Math.sin(i / 10)]);
    const b = a.map(([x, y]) => [x, -y!]);
    const opts = normalizeOptions({
      series: [
        { id: 'a', type: 'line', stack: 's', area: true, data: a },
        { id: 'b', type: 'line', stack: 's', area: true, data: b },
      ],
    });
    const data = prepareData(opts);
    const auto = compileScene(opts, data, config);
    const full = compileScene(opts, data, { ...config, fullResolution: true });
    const lower = vertices(paths(auto.scene, 'a').find((p) => p.id === 'area-0')!.d);
    const upper = vertices(paths(auto.scene, 'b').find((p) => p.id === 'area-0')!.d);
    const n = lower.length / 2;
    expect(n).toBeLessThan(count);
    expect(upper.length).toBe(lower.length);
    expect(upper.slice(n)).toEqual(lower.slice(n));
    expect(auto.anchors).toEqual(full.anchors);
  });

  it('preserves asymmetric null gaps and valid points in the other layer', () => {
    const a = Array.from({ length: 2000 }, (_, i) => [i, i === 900 ? null : 20 + (i % 71)]);
    const b = Array.from({ length: 2000 }, (_, i) => [i, i === 1100 ? null : 40 + (i % 39)]);
    const opts = normalizeOptions({
      axes: { y: { min: 0, max: 160 } },
      series: [
        { id: 'a', type: 'line', stack: 's', area: true, data: a },
        { id: 'b', type: 'line', stack: 's', area: true, data: b },
      ],
    });
    const data = prepareData(opts);
    const auto = compileScene(opts, data, config);
    const full = compileScene(opts, data, { ...config, fullResolution: true });
    for (const [id, gap] of [
      ['a', 900],
      ['b', 1100],
    ] as const) {
      expect(paths(auto.scene, id)).toEqual(paths(full.scene, id));
      const lines = paths(auto.scene, id).filter((p) => p.id?.startsWith('line-'));
      expect(lines.map((p) => vertices(p.d).length)).toEqual([gap, 1999 - gap]);
      const anchors = auto.anchors.filter((p) => p.seriesId === id);
      expect(anchors.map((p) => p.dataIndex)).toEqual(
        Array.from({ length: 2000 }, (_, i) => i).filter((i) => i !== gap),
      );
    }
    const aFirst = vertices(paths(auto.scene, 'a').find((p) => p.id === 'area-0')!.d);
    const bFirst = vertices(paths(auto.scene, 'b').find((p) => p.id === 'area-0')!.d);
    const zeroY = aFirst[900]![1];
    const bBaseline = bFirst.slice(1100).reverse();
    // The upper layer remains valid at the lower layer's gap and starts from zero there.
    expect(bBaseline[900]![1]).toBe(zeroY);
    expect(bBaseline[899]).toEqual(aFirst[899]);
    expect(auto.anchors).toEqual(full.anchors);
  });
});
