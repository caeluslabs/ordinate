import { describe, expect, it } from 'vitest';
import { createPointHitIndex } from '../chart/scene-indexes.js';
import { compileScene } from '../compile/compile-scene.js';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { findNearestPointHit } from './point-hit.js';

const config = { width: 320, height: 180, measurer: createApproximateMeasurer() };
function compile(data: unknown[]) {
  const options = normalizeOptions({ type: 'line', id: 's', encode: { x: 'x', y: 'y' }, data });
  return compileScene(options, prepareData(options), config);
}

describe('full-resolution line hit testing', () => {
  it.each([1, -1])(
    'matches exhaustive search for duplicate coordinates and direction %i',
    (direction) => {
      const rows = Array.from({ length: 2048 }, (_, i) => ({
        x: direction * Math.floor(i / 4),
        y: Math.floor(i / 2) % 7,
      }));
      const { anchors, scene } = compile(rows);
      const reference = compile(rows.map((r) => ({ ...r, extra: 'force row storage' })));
      expect(scene).toEqual(reference.scene);
      expect([...anchors]).toEqual([...reference.anchors]);
      const index = createPointHitIndex(anchors);
      expect(index.ordered).toBe(true);
      for (const i of [0, 100, 700, 2046]) {
        const { x, y } = anchors[i]!;
        expect(findNearestPointHit(index, x, y, 0)?.ref.dataIndex).toBe(i + 1);
        for (const [dx, dy, r] of [
          [3, 4, 5],
          [0, 0, 0],
          [-6, 3, 10],
          [0, 0.1, 0],
          [400, 40, 20],
        ] as const) {
          let best = -1,
            distance: number = r;
          for (let j = 0; j < anchors.length; j++) {
            const a = anchors[j]!;
            const d = Math.hypot(x + dx - a.x, y + dy - a.y);
            if (d <= distance) {
              best = j;
              distance = d;
            }
          }
          expect(findNearestPointHit(index, x + dx, y + dy, r)?.ref.dataIndex ?? -1).toBe(best);
        }
      }
    },
  );

  it('keeps the grid for backtracking, vertical, clipped and interrupted paths', () => {
    const rows = Array.from({ length: 1024 }, (_, i) => ({ x: i, y: i % 5 }));
    for (const data of [
      rows.map((r) => ({ ...r, x: 1 })),
      rows.map((r, i) => (i === 500 ? { x: 1, y: 2 } : r)),
      rows.map((r, i) => (i === 500 ? { x: i, y: null } : r)),
    ]) {
      const { anchors } = compile(data);
      const index = createPointHitIndex(anchors);
      expect(index.ordered).toBeFalsy();
      const a = anchors.at(-1)!;
      expect(findNearestPointHit(index, a.x, a.y, 0)?.ref.dataIndex).toBe(1023);
    }
    const { anchors } = compile(rows);
    const { x, y } = anchors[0]!;
    const index = createPointHitIndex(anchors, {
      width: 320,
      height: 180,
      root: {
        kind: 'group',
        children: [
          {
            kind: 'group',
            id: 'series-s',
            clip: { x: x - 1, y: y - 1, width: 2, height: 2 },
            children: [],
          },
        ],
      },
    });
    expect(index.ordered).toBe(true);
    expect(findNearestPointHit(index, x + 2, y)).toBeNull();
    expect(findNearestPointHit(index, x, y, 0)?.ref.dataIndex).toBe(0);
  });
});
