import { describe, expect, it } from 'vitest';
import { compileSceneCore } from '../compile/compile-scene-core.js';
import { createDefaultSeriesRegistry } from '../compile/compile-scene.js';
import { prepareData } from '../data/engine.js';
import { pieLegendId } from '../layout/legend.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { exportData } from './data-export.js';

function files(input: unknown, hidden = new Set<string>()) {
  const options = normalizeOptions(input);
  const data = prepareData(options, hidden);
  const { layout, anchors } = compileSceneCore(options, data, {
    width: 480,
    height: 320,
    measurer: createApproximateMeasurer(),
    registry: createDefaultSeriesRegistry(),
    hidden,
  });
  const json = exportData('json', options, data, anchors, layout.plot);
  return {
    json,
    rows: JSON.parse(json) as Record<string, unknown>[],
    csv: exportData('csv', options, data, anchors, layout.plot),
  };
}

describe('visible data serialization', () => {
  it('omits hidden series and their extra channels', () => {
    const { rows, csv } = files(
      {
        series: [
          {
            type: 'line',
            id: 'visible',
            data: [
              [1, 2],
              [2, null],
              [3, 4],
            ],
          },
          {
            type: 'scatter',
            id: 'secret',
            data: [{ x: 1, y: 3, weight: 100 }],
            encode: { x: 'x', y: 'y', size: 'weight' },
          },
        ],
      },
      new Set(['secret']),
    );
    expect(rows).toMatchObject([
      { dataIndex: 0, value: 2 },
      { dataIndex: 2, value: 4 },
    ]);
    expect(csv).not.toMatch(/secret|size|100/);
  });
  it('omits hidden pie slices and zero-area marks', () => {
    const { rows, csv } = files(
      {
        type: 'pie',
        id: 'p',
        data: [
          { name: 'hidden', value: 42 },
          { name: 'public', value: 8 },
          { name: 'zero', value: 0 },
        ],
      },
      new Set([pieLegendId('p', 0)]),
    );
    expect(rows).toEqual([
      { seriesId: 'p', seriesName: '', dataIndex: 1, key: 1, label: 'public', value: 8 },
    ]);
    expect(csv).toBe('seriesId,seriesName,dataIndex,key,value,label\r\np,,1,1,8,public');
  });
  it('preserves dates and stable keys, excludes metadata and clipped anchors', () => {
    const data = [0, 1, 2].map((i) => ({
      id: 'item' + i,
      when: new Date(Date.UTC(2020, 0, i + 1)),
      value: i,
      secret: 'private',
    }));
    const { rows, csv } = files({
      type: 'line',
      data,
      dataKey: 'id',
      encode: { x: 'when', y: 'value' },
      axes: { y: { min: 1, max: 2 } },
    });
    expect(rows).toMatchObject([
      { key: 'item1', x: '2020-01-02T00:00:00.000Z', value: 1 },
      { key: 'item2', value: 2 },
    ]);
    expect(csv).toContain('2020-01-03T00:00:00.000Z');
    expect(csv).not.toMatch(/item0|private|secret/);
  });
  it('exports every line sample before visual decimation', () => {
    const data = Array.from({ length: 5000 }, (_, i) => [i, 2 + Math.sin(i)]);
    const { rows } = files({ type: 'line', data });
    expect(rows).toHaveLength(data.length);
    expect(rows.at(-1)).toMatchObject({ key: data.length - 1, x: data.length - 1 });
  });
  it('encodes horizontal bar channels and protects spreadsheet strings', () => {
    const { rows, csv } = files({
      type: 'bar',
      id: 's',
      name: ' +1',
      labels: ['=1', 'a,b', 'a"b', '@x', '\ttest'],
      orientation: 'horizontal',
      data: [-1, 2, 3, 4, 5],
    });
    expect(rows[0]).toMatchObject({ x: -1, y: '=1', value: -1, seriesName: ' +1' });
    expect(csv).toContain("s,' +1,0,0,-1,-1,'=1");
    expect(csv).toContain('"a,b"');
    expect(csv).toContain('"a""b"');
    expect(csv).toContain("'@x");
    expect(csv).toContain("'\ttest");
  });
  it('serializes empty views without phantom rows', () => {
    const { rows, csv } = files({ type: 'pie', data: [0] });
    expect(rows).toEqual([]);
    expect(csv).toBe('seriesId,seriesName,dataIndex,key,value');
  });
  it('uses visible hierarchy and graph marks', () => {
    const tree = {
      name: 'root',
      children: [
        { name: 'branch', children: [{ name: 'A', value: 2 }] },
        { name: 'B', value: 3 },
      ],
    };
    expect(files({ type: 'treemap', data: tree }).rows).toMatchObject([
      { x: 'A', value: 2 },
      { x: 'B', value: 3 },
    ]);
    expect(files({ type: 'sunburst', data: tree }).rows).toMatchObject([
      { x: 'branch', value: 2 },
      { x: 'A', value: 2 },
      { x: 'B', value: 3 },
    ]);
    const flow = {
      nodes: [{ id: 'a' }, { id: 'b' }],
      links: [{ source: 'a', target: 'b', value: 5 }],
    };
    expect(files({ type: 'sankey', data: flow }).rows).toMatchObject([
      { x: 'a', value: 5 },
      { x: 'b', value: 5 },
    ]);
  });
  it('omits raw input point fields from aggregated hexbin and contour exports', () => {
    const pts = [
      [10, 20],
      [12, 22],
      [80, 90],
      [82, 88],
      [50, 50],
      [51, 49],
    ];
    const hex = files({ type: 'hexbin', id: 'hx', data: pts, radius: 14 });
    expect(hex.rows.length).toBeGreaterThan(0);
    for (const row of hex.rows) {
      expect(row).not.toHaveProperty('x');
      expect(row).not.toHaveProperty('y');
      expect(row).toHaveProperty('key');
      expect(row).toHaveProperty('value');
    }
    expect(hex.csv.split('\r\n')[0]).toBe('seriesId,seriesName,dataIndex,key,value');

    const contour = files({ type: 'contour', id: 'ct', data: pts, levels: 4 });
    expect(contour.rows.length).toBeGreaterThan(0);
    for (const row of contour.rows) {
      expect(row).not.toHaveProperty('x');
      expect(row).not.toHaveProperty('y');
      expect(row).toHaveProperty('key');
      expect(row).toHaveProperty('value');
    }
    expect(contour.csv.split('\r\n')[0]).toBe('seriesId,seriesName,dataIndex,key,value');
  });
});
