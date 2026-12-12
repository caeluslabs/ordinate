import { describe, expect, it } from 'vitest';
import { arcCorner } from './arc-corner.js';
import { hitTest } from './hit-test.js';
import { arcPath } from './to-svg.js';
import type { ArcNode, Scene } from './types.js';

const arc: ArcNode = {
  kind: 'arc',
  cx: 100,
  cy: 100,
  innerRadius: 40,
  outerRadius: 80,
  startAngle: 0,
  endAngle: Math.PI / 2,
  cornerRadius: 10,
  ref: { seriesId: 'devices', dataIndex: 0 },
};
const scene = (slice: ArcNode): Scene => ({
  width: 200,
  height: 200,
  root: { kind: 'group', children: [slice] },
});

describe('rounded pie and donut sectors', () => {
  it('uses circular corners on both rims and leaves the pie center sharp', () => {
    expect(arcPath(arc).match(/A 10 10/g)).toHaveLength(4);
    const pie = { ...arc, innerRadius: 0 };
    expect(arcPath(pie).match(/A 10 10/g)).toHaveLength(2);
    expect(arcPath(pie)).toMatch(/L 100 100 Z$/);
    expect(hitTest(scene(pie), 101, 99)).not.toBeNull();
    expect(arcPath({ ...arc, cornerRadius: 0 }).match(/A /g)).toHaveLength(2);
  });

  it('excludes the cutouts at both ends and respects sweep direction', () => {
    for (const slice of [arc, { ...arc, startAngle: arc.endAngle, endAngle: 0 }]) {
      const s = scene(slice);
      for (const [x, y] of [
        [101, 21],
        [101, 59],
        [179, 99],
        [141, 99],
      ] as const) {
        expect(hitTest(s, x, y)).toBeNull();
      }
      for (const [x, y] of [
        [101, 40],
        [160, 99],
        [110, 22],
        [110, 59],
      ] as const) {
        expect(hitTest(s, x, y)?.ref).toEqual(arc.ref);
      }
    }
  });

  it('clamps corners independently by thickness and angular space, including tiny slices', () => {
    const large = { ...arc, cornerRadius: 1000 };
    expect(arcCorner(large, true).radius).toBe(20);
    expect(arcCorner(large, false).radius).toBe(20);
    for (const endAngle of [0, 1e-8, 0.25, -0.25, Math.PI, Math.PI * 1.5]) {
      const slice = { ...large, endAngle };
      expect(arcPath(slice)).not.toMatch(/NaN|Infinity/);
      for (const outer of [true, false]) {
        const { radius, offset } = arcCorner(slice, outer);
        expect(radius).toBeLessThanOrEqual(20);
        expect(offset).toBeLessThanOrEqual(Math.abs(endAngle) / 2 + 1e-10);
      }
    }
  });

  it('leaves full rings seamless when only one visible slice remains', () => {
    const ring = { ...arc, endAngle: Math.PI * 2 };
    expect(arcPath(ring)).toEqual(arcPath({ ...ring, cornerRadius: 0 }));
    expect(hitTest(scene(ring), 101, 21)).not.toBeNull();
    expect(hitTest(scene(ring), 100, 100)).toBeNull();
  });
});
