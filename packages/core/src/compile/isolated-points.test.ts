import { describe, expect, it } from 'vitest';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import type { CircleNode, GroupNode, PathNode, Scene } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { applyInteractionStates, compileScene } from './compile-scene.js';

const config = { width: 320, height: 240, measurer: createApproximateMeasurer() };

function group(scene: Scene): GroupNode {
  const node = scene.root.children.find(
    (n): n is GroupNode => n.kind === 'group' && n.id === 'series-s',
  );
  if (!node) throw new Error('Missing series');
  return node;
}

function circles(scene: Scene): CircleNode[] {
  return group(scene).children.filter((n): n is CircleNode => n.kind === 'circle');
}

describe('isolated line points (#45)', () => {
  it.each([false, true])('retains alternating valid points with area=%s', (area) => {
    const data = Array.from({ length: 1000 }, (_, i) => [i, i % 2 === 0 ? 10 : null]);
    const opts = normalizeOptions({ type: 'line', id: 's', data, area });
    const result = compileScene(opts, prepareData(opts), config);
    const markers = circles(result.scene);
    expect(markers).toHaveLength(500);
    expect(group(result.scene).children.every((n) => n.kind === 'circle')).toBe(true);
    const expectedIndices = Array.from({ length: 500 }, (_, i) => i * 2);
    expect(markers.map((n) => n.ref?.dataIndex)).toEqual(expectedIndices);
    expect(markers.every((n) => n.r === 4)).toBe(true);
    expect(result.anchors).toHaveLength(500);
    expect(result.interactionMeta.series.get('s')?.markerlessAnchors?.size).toBe(0);
    const hovered = applyInteractionStates(result.scene, result.interactionMeta, {
      hovered: { seriesId: 's', dataIndex: 0 },
    });
    expect(circles(hovered)).toHaveLength(500);
  });

  it.each([false, true])('retains singleton markers in dense mixed segments (area=%s)', (area) => {
    const data = Array.from({ length: 2000 }, (_, i) => ({
      id: `row-${i}`,
      x: i,
      y: i === 1 || i === 998 || i === 1000 || i === 1998 ? null : 20 + Math.sin(i / 10) * 10,
    }));
    const opts = normalizeOptions({
      data,
      dataKey: 'id',
      series: [{ id: 's', type: 'line', area, encode: { x: 'x', y: 'y' } }],
    });
    const prepared = prepareData(opts);
    const auto = compileScene(opts, prepared, config);
    const full = compileScene(opts, prepared, { ...config, fullResolution: true });
    const isolated = [0, 999, 1999];
    expect(circles(auto.scene).map((n) => n.ref?.dataIndex)).toEqual(isolated);
    expect(circles(auto.scene).map((n) => n.ref?.key)).toEqual(isolated.map((i) => `row-${i}`));
    const paths = group(auto.scene).children.filter(
      (n): n is PathNode => n.kind === 'path' && n.id?.startsWith('line-') === true,
    );
    expect(paths).toHaveLength(2);
    expect(paths.every((n) => n.d.split(' L ').length < 996)).toBe(true);
    expect(group(auto.scene).children.filter((n) => n.kind === 'path')).toHaveLength(area ? 4 : 2);
    expect(auto.anchors).toEqual(full.anchors);
    expect(circles(full.scene)).toHaveLength(1996);
    const markerless = auto.interactionMeta.series.get('s')?.markerlessAnchors;
    expect(markerless?.size).toBe(1993);
    expect(isolated.every((i) => !markerless?.has(i))).toBe(true);
    const hovered = applyInteractionStates(auto.scene, auto.interactionMeta, {
      hovered: { seriesId: 's', dataIndex: 999 },
    });
    expect(circles(hovered)).toHaveLength(3);
    const active = applyInteractionStates(auto.scene, auto.interactionMeta, {
      hovered: { seriesId: 's', dataIndex: 500 },
    });
    expect(circles(active).map((n) => n.ref?.dataIndex)).toEqual([...isolated, 500]);
  });

  it.each([{ data: [10] }, { data: [null, 10, null] }, { data: [10, null, 20, 30, null, 40] }])(
    'retains sparse markers without inventing connections (%j)',
    ({ data }) => {
      const opts = normalizeOptions({ type: 'line', id: 's', data });
      const result = compileScene(opts, prepareData(opts), config);
      expect(circles(result.scene)).toHaveLength(data.filter((v) => v !== null).length);
      expect(group(result.scene).children.filter((n) => n.kind === 'path')).toHaveLength(
        data.length === 6 ? 1 : 0,
      );
    },
  );
});
