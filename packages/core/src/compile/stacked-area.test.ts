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

describe('stacked line and area decimation (#44)', () => {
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
        expect(paths(result.scene, id)).toEqual(paths(reference.scene, id));
        expect(group(result.scene, id).children.filter((n) => n.kind === 'circle')).toHaveLength(0);
      }

      const lower = vertices(paths(result.scene, 'a').find((p) => p.id === 'line-0')!.d);
      const upper = vertices(paths(result.scene, 'b').find((p) => p.id === 'area-0')!.d);
      expect(lower).toHaveLength(count);
      expect(upper).toHaveLength(count * 2);
      expect(upper.slice(count).reverse()).toEqual(lower);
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
});
