import { describe, expect, it } from 'vitest';
import { prepareData } from '../../data/engine.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import { hitTest } from '../../scene/hit-test.js';
import { toSvg } from '../../scene/to-svg.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import { applyInteractionStates, compileScene, markStateKey } from '../compile-scene.js';

function render(raw: unknown, hidden = new Set<string>()) {
  const options = normalizeOptions(raw);
  return compileScene(options, prepareData(options, hidden), {
    width: 500,
    height: 300,
    measurer: createApproximateMeasurer(),
    hidden,
  });
}

describe('scatter rendering', () => {
  it('resolves encoded colors, keeps keys and uses painter order at overlapping points', () => {
    const { scene, anchors } = render({
      data: [
        { id: 'a', h: 1, w: 5, g: 'A' },
        { id: 'b', h: -2, w: 8, g: 'B' },
        { id: 'c', h: 1, w: 5, g: 'A' },
      ],
      dataKey: 'id',
      series: [{ id: 's', type: 'scatter', encode: { x: 'h', y: 'w', color: 'g' } }],
    });
    expect(anchors.map((a) => a.color)).toEqual(['#5AA5FF', '#F06565', '#5AA5FF']);
    const { x, y } = anchors[0]!;
    expect(hitTest(scene, x, y)?.ref).toEqual({ seriesId: 's', key: 'c', dataIndex: 2 });
    expect(toSvg(scene)).toContain('r="4"');
  });
  it('scales bubble area across datasets, including hidden series, and skips zeros', () => {
    const encode = { x: 'x', y: 'y', size: 'n' };
    const small = {
      type: 'scatter',
      id: 'a',
      encode,
      data: [
        { x: 0, y: 0, n: 0 },
        { x: 1, y: 1, n: 9 },
      ],
    };
    const raw = {
      series: [small, { type: 'scatter', id: 'b', encode, data: [{ x: 2, y: 2, n: 36 }] }],
    };
    for (const hidden of [new Set<string>(), new Set(['b'])]) {
      const { scene, anchors } = render(raw, hidden);
      expect(anchors.map((a) => a.dataIndex)).toEqual(hidden.size ? [1] : [1, 0]);
      const { x, y } = anchors[0]!;
      expect(hitTest(scene, x + 10, y)?.ref.dataIndex).toBe(1);
      expect(hitTest(scene, x + 11, y)).toBeNull();
      expect(toSvg(scene)).toContain('r="10"');
      if (!hidden.size) expect(toSvg(scene)).toContain('r="20"');
    }
    const empty = render({ ...small, data: [{ x: 0, y: 0, n: 0 }] });
    expect(empty.anchors).toHaveLength(0);
    expect(toSvg(empty.scene)).not.toContain('<circle');
  });
  it.each(['circle', 'square', 'diamond'])(
    'hits the actual %s outline and applies graphic states',
    (shape) => {
      const { scene, anchors, interactionMeta } = render({
        id: 's',
        type: 'scatter',
        data: [
          [1, 1],
          [2, 4],
        ],
        style: { shape, radius: 10, opacity: 0.8 },
        states: { hover: { fill: '#ff0', stroke: '#000', opacity: 1 }, selected: { fill: '#f00' } },
      });
      const { x, y } = anchors[0]!;
      expect(hitTest(scene, x + 9, y + 9) !== null).toBe(shape === 'square');
      expect(hitTest(scene, x + 6, y + 6) !== null).toBe(shape !== 'diamond');
      expect(hitTest(scene, x, y - 10)?.ref.dataIndex).toBe(0);
      expect(hitTest(scene, x, y - 11)).toBeNull();
      const hover = applyInteractionStates(scene, interactionMeta, {
        hovered: { seriesId: 's', dataIndex: 0 },
      });
      expect(toSvg(hover)).toContain('fill="#ff0" stroke="#000" opacity="1"');
      const selected = applyInteractionStates(scene, interactionMeta, {
        selected: new Set([markStateKey('s', 1)]),
      });
      expect(toSvg(selected)).toContain('fill="#f00"');
      expect(toSvg(selected)).toContain('opacity="0.36"');
      expect(toSvg(scene)).not.toContain('#ff0');
    },
  );
  it('clips out-of-domain points, omits hidden series and handles empty data', () => {
    const raw = {
      type: 'scatter',
      id: 's',
      data: [
        [-1, 4],
        [1, 2],
      ],
      axes: { x: { min: 0, max: 2 } },
    };
    const { scene, anchors } = render(raw);
    const outside = anchors[0]!;
    expect(hitTest(scene, outside.x, outside.y)).toBeNull();
    expect(toSvg(scene)).toContain('overflow="hidden"');
    expect(render(raw, new Set(['s'])).anchors).toHaveLength(0);
    expect(render({ ...raw, data: [] }).anchors).toHaveLength(0);
  });
  it('retains every target in a dense cloud, including exact overlaps in the grid index', () => {
    const data = Array.from({ length: 10000 }, (_, i) => [i % 100, Math.floor(i / 100)]);
    data.push([50, 50]);
    const { scene, anchors } = render({ type: 'scatter', data });
    expect(anchors).toHaveLength(data.length);
    const target = anchors[5050]!;
    expect(hitTest(scene, target.x, target.y)?.ref.dataIndex).toBe(10000);
  });
});
