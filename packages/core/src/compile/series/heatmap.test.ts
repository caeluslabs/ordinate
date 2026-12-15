import { buildAriaModel, buildTooltipIndex } from '../../chart/scene-indexes.js';
import { expect, it } from 'vitest';
import { resolveTooltip } from '../../chart/tooltip.js';
import { prepareData } from '../../data/engine.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import { hitTest } from '../../scene/hit-test.js';
import { toSvg } from '../../scene/to-svg.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import { compileScene } from '../compile-scene.js';

function render(raw: unknown, hidden = new Set<string>()) {
  const options = normalizeOptions(raw);
  const data = prepareData(options, hidden);
  const result = compileScene(options, data, {
    width: 480,
    height: 320,
    measurer: createApproximateMeasurer(),
    hidden,
  });
  expect(data.axes.size).toBe(0);
  return { ...result, options, data };
}

const matrix = {
  labels: ['08', '09', '10'],
  palette: ['#aabbcc', '#336699', '#001122'],
  series: [
    { type: 'heatmap', id: 'a', name: 'Mon', data: [-6, null, 0] },
    { type: 'heatmap', id: 'b', name: 'Tue', data: [6, 0, 2] },
  ],
};

it('shares a domain across rows and keeps cell positions when hiding one', () => {
  const { anchors, layout, scene } = render(matrix);
  expect(layout.legend).toBeUndefined();
  expect(anchors.map((a) => a.color)).toEqual([
    '#aabbcc',
    expect.any(String),
    '#336699',
    '#001122',
    '#336699',
    '#001122',
  ]);
  expect(anchors[1]!.color).not.toBe(anchors[2]!.color);
  expect(anchors[3]!.x).toBe(anchors[0]!.x);
  expect(anchors[3]!.y).toBeGreaterThan(anchors[0]!.y);
  expect(render(matrix, new Set(['a'])).anchors).toEqual(anchors.slice(3));
  expect(toSvg(scene)).toContain('>-6<');
  expect(toSvg(render({ ...matrix, legend: false }).scene)).not.toContain('>-6<');
});
it('exposes zero and missing cells through hit tests, tooltips and keyboard navigation', () => {
  const { anchors, scene, options, data, layout, theme } = render(matrix);
  const index = buildTooltipIndex(scene, options, data, layout, theme);
  const aria = buildAriaModel(scene, options, data, undefined, anchors);
  expect(index.mode).toBe('item');
  for (const [i, value] of [
    [1, '—'],
    [2, '0'],
  ] as const) {
    const { x, y } = anchors[i]!;
    const hit = hitTest(scene, x, y);
    expect(hit?.ref).toMatchObject({ seriesId: 'a', dataIndex: i });
    expect(resolveTooltip(index, x, y, hit)).toMatchObject({
      title: matrix.labels[i],
      rows: [{ label: 'Mon', value }],
    });
    expect(aria.items[i]!.announcement).toContain(matrix.labels[i] + ': ' + value);
  }
});
it('handles empty domains, constant values, tokens and extreme spans', () => {
  const row = {
    type: 'heatmap',
    labels: ['a', 'b'],
    theme: { tokens: { low: '#aabbcc' } },
    palette: ['$low', '#001122'],
  };
  const draw = (data: (number | null)[]) => render({ ...row, data });
  expect(toSvg(draw([null, null]).scene)).toContain('No data');
  expect(draw([0, 0]).anchors.map((a) => a.color)).toEqual(['#aabbcc', '#aabbcc']);
  expect(draw([-Number.MAX_VALUE, Number.MAX_VALUE]).anchors.map((a) => a.color)).toEqual([
    '#aabbcc',
    '#001122',
  ]);
});
