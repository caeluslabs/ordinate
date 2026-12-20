import { describe, expect, it } from 'vitest';
import { indexAria } from '../chart/a11y.js';
import { indexAnchorRefs } from '../chart/mark-fields.js';
import { indexTooltip, resolveTooltip } from '../chart/tooltip.js';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { findNearestPointHit, indexPoints } from '../scene/point-hit.js';
import type { Scene } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { materializeAnchor, mergeAnchorChunks } from './anchors.js';
import { compileSceneCore } from './compile-scene-core.js';
import { createDefaultSeriesRegistry } from './compile-scene.js';
import type { DatumAnchor, SeriesAnchorColumns } from './series-compiler.js';

function makeChunk(
  seriesId: string,
  kindCode: 0 | 1 | 2,
  points: ReadonlyArray<readonly [number, number, number]>,
  color = '#5AA5FF',
  keys?: readonly string[],
): SeriesAnchorColumns {
  const count = points.length;
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const values = new Float64Array(count);
  const dataIndices = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    xs[i] = points[i]![0];
    ys[i] = points[i]![1];
    values[i] = points[i]![2];
    dataIndices[i] = i;
  }
  return {
    seriesId,
    color,
    kindCode,
    count,
    xs,
    ys,
    values,
    dataIndices,
    ...(keys && { keys }),
  };
}

describe('mergeAnchorChunks', () => {
  it('shares contiguous zoom columns while keeping source indices and pointer clipping', () => {
    const chunk = makeChunk('s', 1, [
      [-1, 5, 10],
      [1, 5, 20],
      [9, 5, 30],
      [11, 5, 40],
    ]);
    const clip = { x: 0, y: 0, width: 10, height: 10 };
    const cols = mergeAnchorChunks([{ ...chunk, identity: true, ordered: true }], clip);
    expect(cols.xs.buffer).toBe(chunk.xs.buffer);
    expect(cols.identity).toBeFalsy();
    expect(materializeAnchor(cols, 0)).toMatchObject({ dataIndex: 1, value: 20 });
    const index = indexPoints(cols, {
      width: 10,
      height: 10,
      root: { kind: 'group', children: [{ kind: 'group', id: 'series-s', clip, children: [] }] },
    });
    const options = normalizeOptions({
      type: 'line',
      id: 's',
      data: [10, 20, 30, 40],
      aria: { dataTable: true },
    });
    const aria = indexAria(options, prepareData(options), undefined, cols);
    expect(aria.count).toBe(2);
    expect(aria.itemAt(0)?.dataIndex).toBe(1);
    expect(aria.dataTable?.rows.map((row) => row[1])).toEqual(['20', '30']);
    expect(index.xs).toBe(cols.xs);
    expect(findNearestPointHit(index, -1, 5)).toBeNull();
    expect(findNearestPointHit(index, 9, 5)?.ref.dataIndex).toBe(2);
  });

  it.each([
    { kindCode: 0 as const, kind: 'rect' as const },
    { kindCode: 1 as const, kind: 'circle' as const },
    { kindCode: 2 as const, kind: 'arc' as const },
  ])(
    'omits seriesIndices and kinds on single-series unclipped chunks (kindCode=$kindCode)',
    ({ kindCode, kind }) => {
      const chunk = makeChunk(
        's1',
        kindCode,
        [
          [10, 20, 100],
          [50, 60, Number.NaN],
        ],
        '#112233',
        ['k0', 'k1'],
      );
      const cols = mergeAnchorChunks([chunk]);

      expect(cols.seriesIndices).toBeUndefined();
      expect(cols.kinds).toBeUndefined();
      expect(cols.kindCode).toBe(kindCode);
      expect(cols.allCircle).toBe(kindCode === 1);
      expect(cols.xs).toBe(chunk.xs);
      expect(cols.ys).toBe(chunk.ys);
      expect(cols.values).toBe(chunk.values);
      expect(cols.dataIndices).toBe(chunk.dataIndices);

      expect(materializeAnchor(cols, 0)).toEqual({
        seriesId: 's1',
        dataIndex: 0,
        key: 'k0',
        x: 10,
        y: 20,
        color: '#112233',
        kind,
        value: 100,
      });
      expect(materializeAnchor(cols, 1)).toEqual({
        seriesId: 's1',
        dataIndex: 1,
        key: 'k1',
        x: 50,
        y: 60,
        color: '#112233',
        kind,
        value: null,
      });

      const unclippedIndex = indexPoints(cols);
      expect(unclippedIndex.seriesIndices).toBeUndefined();
      if (kindCode === 1) {
        expect(unclippedIndex.count).toBe(2);
        expect(findNearestPointHit(unclippedIndex, 11, 21)?.ref).toEqual({
          seriesId: 's1',
          dataIndex: 0,
        });
      } else {
        expect(unclippedIndex.count).toBe(0);
        expect(findNearestPointHit(unclippedIndex, 11, 21)).toBeNull();
      }

      const clipScene: Scene = {
        width: 100,
        height: 100,
        background: '#ffffff',
        root: {
          kind: 'group',
          children: [
            {
              kind: 'group',
              id: 'series-s1',
              clip: { x: 0, y: 0, width: 30, height: 30 },
              children: [],
            },
          ],
        },
      };
      const clippedIndex = indexPoints(cols, clipScene);
      expect(clippedIndex.seriesIndices).toBeUndefined();
      if (kindCode === 1) {
        expect(clippedIndex.count).toBe(1);
        expect(findNearestPointHit(clippedIndex, 10, 20)?.ref).toEqual({
          seriesId: 's1',
          dataIndex: 0,
        });
        expect(findNearestPointHit(clippedIndex, 50, 60)).toBeNull();
      } else {
        expect(clippedIndex.count).toBe(0);
      }
    },
  );

  it('keeps keyboard and table order when projected x order differs from source order', () => {
    const options = normalizeOptions({
      type: 'line',
      id: 's',
      data: [10, 20, 30],
      aria: { dataTable: true },
    });
    const chunk = makeChunk('s', 1, [
      [1, 5, 30],
      [9, 5, 10],
    ]);
    const cols = mergeAnchorChunks([{ ...chunk, ordered: true, dataIndices: Int32Array.of(2, 0) }]);
    const aria = indexAria(options, prepareData(options), undefined, cols);
    expect(aria.itemAt(0)?.dataIndex).toBe(0);
    expect(aria.itemAt(1)?.dataIndex).toBe(2);
    expect(aria.dataTable?.rows.map((row) => row[1])).toEqual(['10', '30']);
  });

  it('omits seriesIndices and kinds on single-series clipped column chunks', () => {
    const chunk = makeChunk('s1', 1, [
      [10, 20, 1],
      [150, 20, 2],
      [40, 50, 3],
    ]);
    const cols = mergeAnchorChunks([chunk], { x: 0, y: 0, width: 100, height: 100 });

    expect(cols.seriesIndices).toBeUndefined();
    expect(cols.kinds).toBeUndefined();
    expect(cols.kindCode).toBe(1);
    expect(cols.count).toBe(2);
    expect(Array.from(cols.dataIndices)).toEqual([0, 2]);
    expect(materializeAnchor(cols, 1)).toEqual({
      seriesId: 's1',
      dataIndex: 2,
      key: 2,
      x: 40,
      y: 50,
      color: '#5AA5FF',
      kind: 'circle',
      value: 3,
    });

    const pts = indexPoints(cols);
    expect(pts.seriesIndices).toBeUndefined();
    expect(findNearestPointHit(pts, 41, 49)?.ref).toEqual({ seriesId: 's1', dataIndex: 2 });
  });

  it('populates seriesIndices and kinds for multi-series chunks', () => {
    const chunkA = makeChunk('s1', 1, [[10, 20, 1]], '#111111');
    const chunkB: readonly DatumAnchor[] = [
      {
        seriesId: 's2',
        dataIndex: 0,
        key: 'b0',
        x: 30,
        y: 40,
        color: '#222222',
        kind: 'rect',
        value: 5,
      },
      {
        seriesId: 's2',
        dataIndex: 1,
        key: 'b1',
        x: 60,
        y: 70,
        color: '#222222',
        kind: 'circle',
        value: 8,
      },
    ];
    const cols = mergeAnchorChunks([chunkA, chunkB]);

    expect(cols.seriesIndices).toBeInstanceOf(Uint32Array);
    expect(cols.kinds).toBeInstanceOf(Uint8Array);
    expect(Array.from(cols.seriesIndices!)).toEqual([0, 1, 1]);
    expect(Array.from(cols.kinds!)).toEqual([1, 0, 1]);
    expect(cols.allCircle).toBe(false);
    expect(materializeAnchor(cols, 1).seriesId).toBe('s2');
    expect(materializeAnchor(cols, 1).kind).toBe('rect');

    const pts = indexPoints(cols);
    expect(pts.count).toBe(2);
    expect(findNearestPointHit(pts, 10, 20)?.ref).toEqual({ seriesId: 's1', dataIndex: 0 });
    expect(findNearestPointHit(pts, 30, 40)).toBeNull();
    expect(findNearestPointHit(pts, 60, 70)?.ref).toEqual({ seriesId: 's2', dataIndex: 1 });
  });

  it('supports single-series line compileSceneCore across refs, tooltips, and a11y', () => {
    for (const trigger of ['item', 'axis'] as const) {
      const opts = normalizeOptions({
        type: 'line',
        id: 'line-1',
        labels: ['Jan', 'Feb', 'Mar'],
        data: [10, 30, 20],
        tooltip: { trigger },
      });
      const data = prepareData(opts);
      const compiled = compileSceneCore(opts, data, {
        width: 320,
        height: 240,
        measurer: createApproximateMeasurer(),
        registry: createDefaultSeriesRegistry(),
      });

      expect(compiled.anchors.seriesIndices).toBeUndefined();
      expect(compiled.anchors.kinds).toBeUndefined();

      const byRef = indexAnchorRefs(compiled.anchors, data);
      expect(Array.from(byRef.get('line-1') ?? [])).toEqual([0, 1, 2]);

      const ptIdx = indexPoints(compiled.anchors, compiled.scene);
      const tipIdx = indexTooltip(
        compiled.scene,
        opts,
        data,
        compiled.layout,
        compiled.theme,
        compiled.anchors,
        ptIdx,
        null,
        compiled.axisFormats,
      );
      const x1 = compiled.anchors.xs[1]!;
      const y1 = compiled.anchors.ys[1]!;
      const tip = resolveTooltip(tipIdx, x1, y1, null);
      expect(tip?.title).toBe('Feb');
      expect(tip?.rows?.[0]?.value).toBe('30');

      const aria = indexAria(opts, data, undefined, compiled.anchors);
      expect(aria.count).toBe(3);
      expect(aria.itemAt(1)?.seriesId).toBe('line-1');
      expect(aria.itemAt(1)?.announcement).toBe('Feb: 30');
    }
  });
});
