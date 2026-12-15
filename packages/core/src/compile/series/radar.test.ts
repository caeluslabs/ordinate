import { buildAriaModel, buildTooltipIndex } from '../../chart/scene-indexes.js';
import { expect, it } from 'vitest';
import { resolveTooltip } from '../../chart/tooltip.js';
import { prepareData } from '../../data/engine.js';
import { normalizeOptions } from '../../normalize/normalize.js';
import { hitTest } from '../../scene/hit-test.js';
import { toSvg } from '../../scene/to-svg.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import { compileScene } from '../compile-scene.js';

const labels = ['North', 'East', 'South', 'West'];
const first = { id: 'a', type: 'radar', area: true, data: [100, 40, 80, 60] };
const second = { id: 'b', type: 'radar', data: [50, 50, 50, 50] };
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
it('keeps one grid and a stable clockwise scale across legend toggles', () => {
  const raw = { labels, series: [first, second] };
  const {
    anchors,
    layout: { plot },
    scene,
  } = render(raw);
  const cx = plot.x + plot.width / 2,
    cy = plot.y + plot.height / 2;
  expect(anchors[0]!.x).toBeCloseTo(cx);
  expect(anchors[0]!.y).toBeLessThan(cy);
  expect(anchors[1]!.x).toBeGreaterThan(cx);
  expect(anchors[1]!.y).toBeCloseTo(cy);
  expect(anchors[4]!.y).toBeCloseTo((cy + anchors[0]!.y) / 2);
  const hidden = render(raw, new Set(['a']));
  expect(hidden.anchors).toEqual(anchors.slice(4));
  for (const svg of [toSvg(scene), toSvg(hidden.scene)])
    expect(svg.match(/>North</g)).toHaveLength(1);
});
it('targets a vertex with its own value, label and keyboard announcement', () => {
  const { anchors, scene, options, data, layout, theme } = render({
    labels,
    series: [first, second],
  });
  const { x, y } = anchors[2]!;
  const hit = hitTest(scene, x, y);
  expect(hit?.ref).toMatchObject({ seriesId: 'a', dataIndex: 2 });
  const index = buildTooltipIndex(scene, options, data, layout, theme);
  expect(index.mode).toBe('item');
  expect(resolveTooltip(index, x, y, hit)).toMatchObject({
    title: 'South',
    rows: [{ label: 'a', value: '80' }],
  });
  expect(buildAriaModel(scene, options, data, undefined, anchors).items[2]?.announcement).toContain(
    'South: 80',
  );
});
it('uses the center for zero scores and respects grid and area toggles', () => {
  const { anchors, scene } = render({
    ...first,
    area: false,
    labels,
    radar: { grid: false },
    data: [0, 0, 0, 0],
  });
  expect(new Set(anchors.map((a) => a.x + ',' + a.y)).size).toBe(1);
  expect(toSvg(scene).match(/<path /g)).toHaveLength(1);
  expect(toSvg(scene)).not.toMatch(/NaN|Infinity/);
});
