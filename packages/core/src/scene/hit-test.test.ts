import { describe, expect, it } from 'vitest';
import { hitTest } from './hit-test.js';
import type { Scene } from './types.js';

const scene = (children: Scene['root']['children']): Scene => ({
  width: 100,
  height: 100,
  root: { kind: 'group', children },
});

describe('hitTest', () => {
  it('finds a rect and reports its data reference', () => {
    const s = scene([
      { kind: 'rect', x: 10, y: 10, width: 20, height: 20, ref: { seriesId: 'rev', dataIndex: 2 } },
    ]);
    expect(hitTest(s, 15, 15)).toEqual({ ref: { seriesId: 'rev', dataIndex: 2 }, x: 15, y: 15 });
    expect(hitTest(s, 40, 15)).toBeNull();
  });

  it('prefers the topmost mark and ignores nodes without a reference', () => {
    const s = scene([
      { kind: 'rect', x: 0, y: 0, width: 50, height: 50, ref: { seriesId: 'a', dataIndex: 0 } },
      { kind: 'rect', x: 0, y: 0, width: 50, height: 50, ref: { seriesId: 'b', dataIndex: 0 } },
      { kind: 'rect', x: 0, y: 0, width: 50, height: 50 },
    ]);
    expect(hitTest(s, 5, 5)?.ref.seriesId).toBe('b');
  });

  it('hits circles and looks inside groups', () => {
    const s = scene([
      {
        kind: 'group',
        children: [{ kind: 'circle', cx: 50, cy: 50, r: 5, ref: { seriesId: 's', dataIndex: 1 } }],
      },
    ]);
    expect(hitTest(s, 52, 52)).not.toBeNull();
    expect(hitTest(s, 60, 60)).toBeNull();
  });

  it('hits arcs by angle and radius, including the donut hole and wrap-around', () => {
    const arc = (startAngle: number, endAngle: number, innerRadius = 0): Scene =>
      scene([
        {
          kind: 'arc',
          cx: 50,
          cy: 50,
          innerRadius,
          outerRadius: 40,
          startAngle,
          endAngle,
          ref: { seriesId: 'pie', dataIndex: 0 },
        },
      ]);
    const quarter = arc(0, Math.PI / 2); // 12 o'clock to 3 o'clock
    expect(hitTest(quarter, 60, 40)).not.toBeNull(); // upper right
    expect(hitTest(quarter, 40, 40)).toBeNull(); // upper left
    expect(hitTest(arc(0, Math.PI / 2, 20), 52, 48)).toBeNull(); // inside the hole
    const wrapped = arc(-Math.PI / 4, Math.PI / 4); // straddles 12 o'clock
    expect(hitTest(wrapped, 50, 20)).not.toBeNull();
    expect(hitTest(wrapped, 80, 50)).toBeNull();
  });

  it('uses spatial index above threshold and preserves topmost paint-order winner', () => {
    const nodes: Scene['root']['children'][number][] = [];
    for (let i = 0; i < 120; i++) {
      const col = i % 12;
      const row = Math.floor(i / 12);
      nodes.push({
        kind: 'rect',
        x: col * 8,
        y: row * 8,
        width: 12,
        height: 12,
        ref: { seriesId: 's', dataIndex: i },
      });
    }
    // Overlapping cluster at same spot — topmost index (121) must win over 120 and earlier rects
    nodes.push({
      kind: 'circle',
      cx: 10,
      cy: 10,
      r: 8,
      ref: { seriesId: 'under', dataIndex: 120 },
    });
    nodes.push({
      kind: 'rect',
      x: 4,
      y: 4,
      width: 12,
      height: 12,
      ref: { seriesId: 'top', dataIndex: 121 },
    });
    const s = scene(nodes);
    expect(hitTest(s, 10, 10)).toEqual({ ref: { seriesId: 'top', dataIndex: 121 }, x: 10, y: 10 });
    expect(hitTest(s, 17, 10)?.ref.seriesId).toBe('under');
    expect(hitTest(s, 200, 200)).toBeNull();
  });
});
