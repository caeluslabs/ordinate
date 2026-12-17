import { describe, expect, it } from 'vitest';
import { prepareData } from '../../data/engine.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import type { GroupNode, RectNode, Scene } from '../../scene/types.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import { applyInteractionStates, compileScene } from '../compile-scene.js';

function compile(input: object) {
  const options = normalizeOptions({ id: 's', ...input });
  return compileScene(options, prepareData(options), {
    width: 403,
    height: 237,
    measurer: createApproximateMeasurer(),
  });
}

function bodies(scene: Scene) {
  const group = scene.root.children.find(
    (n): n is GroupNode => n.kind === 'group' && n.id === 'series-s',
  )!;
  return group.children.filter((n): n is RectNode => n.kind === 'rect');
}

describe('rectangle anchors and state radii', () => {
  it.each([
    [{ type: 'bar', orientation: 'horizontal', data: [-2] }, [5, 0, 0, 5]],
    [{ type: 'waterfall', data: [-2] }, [0, 0, 5, 5]],
    [{ type: 'rangeBar', data: [['a', -1, 2]] }, [5, 5, 5, 5]],
    [{ type: 'candlestick', data: [['a', 2, 3, 1, 2]] }, [5, 5, 5, 5]],
    [{ type: 'histogram', bins: [0, 1, 2], data: [0.5] }, [5, 5, 0, 0]],
  ] as const)('applies hover radii only to the outside corners of %o', (input, expected) => {
    const { scene, interactionMeta } = compile({
      ...input,
      states: { hover: { borderRadius: 5 } },
    });
    const hover = (dataIndex: number) =>
      bodies(
        applyInteractionStates(scene, interactionMeta, { hovered: { seriesId: 's', dataIndex } }),
      )[dataIndex]!;
    expect(hover(0).radius).toEqual(expected);
    expect(bodies(scene)[0]!.radius).toBeUndefined();
    if (input.type === 'candlestick') expect(hover(0).height).toBe(1);
    if (input.type === 'histogram') expect(hover(1).radius).toBeUndefined();
  });
  it.each(['vertical', 'horizontal'])(
    'uses the keyed median for a %s box even when it lies off center',
    (orientation) => {
      const { scene, anchors } = compile({
        type: 'boxplot',
        orientation,
        dataKey: 'id',
        data: [{ id: 'key', label: 'a', a: 0, b: 1, c: 2, d: 9, e: 10 }],
        encode: { x: 'label', min: 'a', q1: 'b', median: 'c', q3: 'd', max: 'e' },
      });
      const rect = bodies(scene)[0]!;
      const anchor = anchors[0]!;
      expect(rect.ref).toEqual({ seriesId: 's', dataIndex: 0, key: 'key' });
      expect(anchor).toMatchObject({ key: 'key', value: 2, color: rect.style!.fill });
      if (orientation === 'vertical')
        expect(anchor.y).toBeCloseTo(rect.y + (rect.height * 7) / 8, 1);
      else expect(anchor.x).toBeCloseTo(rect.x + rect.width / 8, 1);
    },
  );
});
