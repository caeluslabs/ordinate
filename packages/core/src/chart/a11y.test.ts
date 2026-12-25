import { buildAriaModel, buildTooltipIndex } from './scene-indexes.js';
import { describe, expect, it, vi } from 'vitest';
import { compileScene } from '../compile/compile-scene.js';
import { prepareData } from '../data/engine.js';
import { layoutChart, pieLegendId } from '../layout/layout.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { toAriaHostState } from './a11y.js';
import { resolveTooltip } from './tooltip.js';

const measurer = createApproximateMeasurer();

describe('buildAriaModel & toAriaHostState', () => {
  it('enumerates and serializes the internal array views in data order', () => {
    const opts = normalizeOptions({ type: 'line', data: [3, null, 5] });
    const data = prepareData(opts);
    const { scene, anchors } = compileScene(opts, data, { width: 320, height: 200, measurer });
    const { items } = buildAriaModel(scene, opts, data, undefined, anchors);
    for (const view of [anchors, items]) {
      expect(Object.keys(view)).toEqual(['0', '1']);
      expect(Object.getOwnPropertyDescriptor(view, 'length')?.value).toBe(2);
      expect(JSON.parse(JSON.stringify(view))).toMatchObject([{ dataIndex: 0 }, { dataIndex: 2 }]);
    }
  });

  it('shares one ordered table snapshot with the host on large markerless lines', () => {
    const opts = normalizeOptions({
      type: 'line',
      data: Array.from({ length: 1001 }, (_, i) => [i, i + 1]),
      aria: { dataTable: true },
      locale: 'en-US',
    });
    const data = prepareData(opts);
    const { scene, anchors } = compileScene(opts, data, { width: 320, height: 200, measurer });
    const model = buildAriaModel(scene, opts, data, undefined, anchors);
    const table = model.dataTable!;
    expect(table.rowCount).toBe(1001);
    expect(table.rowAt?.(0)).toEqual(['0', '1']);
    expect(table.rowAt?.(1000)).toEqual(['1,000', '1,001']);
    expect(table.rows[1000]).toEqual(['1,000', '1,001']);
    expect(table.rows).toBe(table.rows);
    expect(model.items[1000]!.dataIndex).toBe(1000);
  });

  it.each(['en-US', 'de-DE'])(
    'preserves Intl grouping and rounding in large tables (%s)',
    (locale) => {
      const cases = [
        -12.0678, 0, 0.99999, 1, 1.0005, 1.2345, 999.9996, 1000, 9999.9998, 10000.0004, 99999.9995,
        100000, 999999.99949, 999999.9995, 1000000,
      ];
      const values = Array.from({ length: 1001 }, (_, i) => cases[i] ?? i * 981.11117);
      const opts = normalizeOptions({
        type: 'line',
        data: values.map((v, i) => [i, v]),
        aria: { dataTable: true },
        locale,
      });
      const data = prepareData(opts);
      const { scene, anchors } = compileScene(opts, data, { width: 320, height: 200, measurer });
      const table = buildAriaModel(scene, opts, data, undefined, anchors).dataTable!;
      const intl = new Intl.NumberFormat(locale);
      expect(table.rows.map((r) => r[1])).toEqual(values.map(intl.format));
    },
  );

  it('keeps a single snapshot of formatted rows for repeated disclosures', () => {
    const format = vi.fn(String);
    const opts = normalizeOptions({
      type: 'line',
      data: Array.from({ length: 1001 }, (_, i) => [i, i + 1]),
      aria: { dataTable: true },
      axes: { y: { format } },
    });
    const data = prepareData(opts);
    const { scene, anchors, axisFormats } = compileScene(opts, data, {
      width: 320,
      height: 200,
      measurer,
    });
    const table = buildAriaModel(
      scene,
      opts,
      data,
      undefined,
      anchors,
      undefined,
      axisFormats,
    ).dataTable!;
    expect(table.rowAt).toBeUndefined();
    format.mockClear();
    expect(table.rows[1000]?.[1]).toBe('1001');
    expect(table.rows[0]?.[1]).toBe('1');
    expect(format).toHaveBeenCalledTimes(1001);
  });

  it('announces bubble size and excludes zero-area marks from keyboard navigation', () => {
    const opts = normalizeOptions({
      type: 'scatter',
      locale: 'en-US',
      data: [
        { x: 1, y: 2, orders: 0 },
        { x: 3, y: 4, orders: 1234 },
      ],
      encode: { x: 'x', y: 'y', size: 'orders' },
    });
    const data = prepareData(opts);
    const { scene, anchors } = compileScene(opts, data, { width: 400, height: 240, measurer });
    const model = buildAriaModel(scene, opts, data, undefined, anchors);
    expect(model.items.map((i) => i.announcement)).toEqual(['3: 4 · orders 1,234']);
  });

  it('formats deferred announcements with the original locale and retains full data coverage (#56)', () => {
    const opts = normalizeOptions({
      type: 'line',
      id: 's',
      locale: 'de-DE',
      data: Array.from({ length: 1000 }, (_, i) => [i, 1234.5 + i]),
    });
    const data = prepareData(opts);
    const compiled = compileScene(opts, data, { width: 320, height: 200, measurer });
    const model = buildAriaModel(compiled.scene, opts, data, undefined, compiled.anchors);
    expect(model.items).toHaveLength(1000);
    expect(model.description).toContain('… and 992 more.');
    expect(toAriaHostState(model, 999, () => true)?.announcement).toBe(
      '999: 2.233,5, selected (1000 of 1000)',
    );
  });

  it('generates label, summary description, focusable datum items, and live announcements', () => {
    const opts = normalizeOptions({
      title: 'Monthly sales',
      subtitle: 'Q1',
      type: 'bar',
      id: 'sales',
      labels: ['Jan', 'Feb', 'Mar'],
      data: [100, null, 250],
    });
    const data = prepareData(opts);
    const { scene } = compileScene(opts, data, { width: 400, height: 240, measurer });
    const model = buildAriaModel(scene, opts, data);

    expect(model.enabled).toBe(true);
    expect(model.keyboard).toBe(true);
    expect(model.label).toBe('Monthly sales — Q1');
    expect(model.description).toContain('Bar chart with 1 series and 2 data points');
    expect(model.description).toContain('Jan: 100; Mar: 250.');
    expect(model.items).toHaveLength(2);
    expect(model.items.map((i) => i.dataIndex)).toEqual([0, 2]);
    expect(model.dataTable).toBeUndefined();

    const idle = toAriaHostState(model, null, () => false);
    expect(idle).toMatchObject({
      role: 'group',
      roleDescription: 'chart',
      focusable: true,
      announcement: '',
    });

    expect(toAriaHostState({ ...model, keyboard: false }, null, () => false)).toMatchObject({
      role: 'img',
      focusable: false,
    });
    const focused = toAriaHostState(model, 1, (sid, key) => sid === 'sales' && key === 2);
    expect(focused?.announcement).toBe('Mar: 250, selected (2 of 2)');
  });

  it('switches role to region with semantic dataTable when aria.dataTable is enabled', () => {
    const opts = normalizeOptions({
      title: 'Traffic',
      type: 'pie',
      id: 'dev',
      data: [
        { name: 'Desktop', value: 60 },
        { name: 'Mobile', value: 30 },
        { name: 'Tablet', value: 10 },
      ],
      aria: { description: 'Device breakdown', dataTable: true, keyboard: false },
    });
    const hidden = new Set([pieLegendId('dev', 2)]);
    const data = prepareData(opts, hidden);
    const { scene } = compileScene(opts, data, { width: 320, height: 240, measurer, hidden });
    const model = buildAriaModel(scene, opts, data, hidden);

    expect(model.description).toBe('Device breakdown');
    expect(model.items).toHaveLength(2);
    // Visible total is 90 (Desktop 66.7%, Mobile 33.3%)
    expect(model.dataTable).toEqual({
      caption: 'Traffic',
      headers: ['Category', 'Value', 'Share'],
      rows: [
        ['Desktop', '60', '66.7%'],
        ['Mobile', '30', '33.3%'],
      ],
    });
    // Mid-slice anchor on first slice (0..240° clockwise from 12 o'clock) lies right/below center.
    expect(model.items[0]!.x).toBeGreaterThan(scene.width / 2);

    const hostState = toAriaHostState(model, null, () => false);
    expect(hostState?.role).toBe('region');
    expect(hostState?.focusable).toBe(false);
    expect(hostState?.dataTable).toBe(model.dataTable);
  });

  it('returns disabled model and null host state when aria is false, and caps long previews', () => {
    const offOpts = normalizeOptions({ type: 'line', data: [1, 2], aria: false });
    const offData = prepareData(offOpts);
    const offScene = compileScene(offOpts, offData, { width: 300, height: 200, measurer }).scene;
    const offModel = buildAriaModel(offScene, offOpts, offData);
    expect(offModel.enabled).toBe(false);
    expect(toAriaHostState(offModel, 0, () => false)).toBeNull();

    const longOpts = normalizeOptions({
      type: 'line',
      data: Array.from({ length: 12 }, (_, i) => i + 1),
    });
    const longData = prepareData(longOpts);
    const longScene = compileScene(longOpts, longData, { width: 400, height: 200, measurer }).scene;
    const longModel = buildAriaModel(longScene, longOpts, longData);
    expect(longModel.description).toContain('… and 4 more.');
  });

  it('preserves full-resolution ARIA items, coordinates, and dataTable via DatumAnchors without markers (#35)', () => {
    const opts = normalizeOptions({
      type: 'line',
      id: 's',
      labels: ['Jan', 'Feb', 'Mar'],
      data: [10, 40, 25],
      aria: { keyboard: true, dataTable: true },
    });
    const data = prepareData(opts);
    const compiled = compileScene(opts, data, { width: 400, height: 240, measurer });
    const markerlessScene = {
      ...compiled.scene,
      root: {
        ...compiled.scene.root,
        children: compiled.scene.root.children.map((n) =>
          n.kind === 'group' && n.id === 'series-s'
            ? { ...n, children: n.children.filter((c) => c.kind !== 'circle') }
            : n,
        ),
      },
    };
    const model = buildAriaModel(markerlessScene, opts, data, undefined, compiled.anchors);
    expect(model.items.map((i) => ({ idx: i.dataIndex, ann: i.announcement }))).toEqual([
      { idx: 0, ann: 'Jan: 10' },
      { idx: 1, ann: 'Feb: 40' },
      { idx: 2, ann: 'Mar: 25' },
    ]);
    expect(model.dataTable?.rows).toHaveLength(3);
  });

  it('uses aggregated bin/level labels and compiled values for hexbin and contour ARIA & tooltips', () => {
    const hexOpts = normalizeOptions({
      type: 'hexbin',
      radius: 14,
      data: [
        [1, 1],
        [1.02, 1.01],
        [1.01, 0.99],
        [10, 10],
        [10.02, 10.01],
      ],
      aria: { keyboard: true, dataTable: true },
    });
    const hexData = prepareData(hexOpts);
    const hexLayout = layoutChart(hexOpts, hexData, { width: 400, height: 300, measurer });
    const hexCompiled = compileScene(hexOpts, hexData, {
      width: 400,
      height: 300,
      measurer,
      layout: hexLayout,
    });
    const hexAria = buildAriaModel(
      hexCompiled.scene,
      hexOpts,
      hexData,
      undefined,
      hexCompiled.anchors,
    );
    expect(hexAria.dataTable?.headers).toEqual(['Bin', 'Count']);
    expect(hexAria.dataTable?.rows).toEqual([
      ['Bin 1', '3'],
      ['Bin 2', '2'],
    ]);
    expect(toAriaHostState(hexAria, 0, () => false)?.announcement).toBe('Bin 1: 3 (1 of 2)');
    const hexTipIdx = buildTooltipIndex(
      hexCompiled.scene,
      hexOpts,
      hexData,
      hexLayout,
      hexCompiled.theme,
      hexCompiled.anchors,
    );
    const hexTip = resolveTooltip(hexTipIdx, hexAria.items[0]!.x, hexAria.items[0]!.y, {
      ref: { seriesId: hexOpts.series[0]!.id, dataIndex: 0 },
      x: hexAria.items[0]!.x,
      y: hexAria.items[0]!.y,
    });
    expect(hexTip?.title).toBe('Bin 1');

    const contourOpts = normalizeOptions({
      type: 'contour',
      levels: 6,
      data: [
        [1, 1],
        [1.3, 1.2],
        [5, 5],
        [5.2, 4.9],
      ],
      aria: { keyboard: true, dataTable: true },
    });
    const cData = prepareData(contourOpts);
    const cLayout = layoutChart(contourOpts, cData, { width: 400, height: 300, measurer });
    const cCompiled = compileScene(contourOpts, cData, {
      width: 400,
      height: 300,
      measurer,
      layout: cLayout,
    });
    const cAria = buildAriaModel(cCompiled.scene, contourOpts, cData, undefined, cCompiled.anchors);
    expect(cAria.dataTable?.headers).toEqual(['Level', 'Density']);
    expect(cAria.dataTable?.rows).toHaveLength(6);
    expect(cAria.dataTable?.rows.map((r) => r[0])).toEqual([
      'Level 1',
      'Level 2',
      'Level 3',
      'Level 4',
      'Level 5',
      'Level 6',
    ]);
    expect(toAriaHostState(cAria, 0, () => false)?.announcement).toMatch(
      /^Level 1: .+ \(1 of 6\)$/,
    );
    const cTipIdx = buildTooltipIndex(
      cCompiled.scene,
      contourOpts,
      cData,
      cLayout,
      cCompiled.theme,
      cCompiled.anchors,
    );
    const cTip = resolveTooltip(cTipIdx, cAria.items[0]!.x, cAria.items[0]!.y, {
      ref: { seriesId: contourOpts.series[0]!.id, dataIndex: 0 },
      x: cAria.items[0]!.x,
      y: cAria.items[0]!.y,
    });
    expect(cTip?.title).toBe('Level 1');
  });
});
