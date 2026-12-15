import { buildTooltipIndex } from './scene-indexes.js';
import { describe, expect, it, vi } from 'vitest';
import { compileScene } from '../compile/compile-scene.js';
import { prepareData } from '../data/engine.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { hitTest } from '../scene/hit-test.js';
import type { CircleNode, RectNode, SceneNode } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { clampTooltipPosition, resolveTooltip } from './tooltip.js';

const measurer = createApproximateMeasurer();

function flatten(node: SceneNode): SceneNode[] {
  return node.kind === 'group' ? node.children.flatMap(flatten) : [node];
}

function setup(raw: unknown, width = 440, height = 280) {
  const options = normalizeOptions(raw);
  const data = prepareData(options);
  const compiled = compileScene(options, data, { width, height, measurer });
  const index = buildTooltipIndex(compiled.scene, options, data, compiled.layout, compiled.theme);
  return { ...compiled, index };
}

describe('tooltip resolution', () => {
  it('uses the slice index for tooltip colors when pie marks have no explicit fill', () => {
    const options = normalizeOptions({ type: 'pie', data: [1, 2, 3] });
    const data = prepareData(options);
    const { scene, layout, theme } = compileScene(options, data, {
      width: 400,
      height: 240,
      measurer,
    });
    const arcs = flatten(scene.root)
      .filter((node) => node.kind === 'arc')
      .map((node) => ({ ...node, style: {} }));
    const unstyled = { ...scene, root: { ...scene.root, children: arcs } };
    const index = buildTooltipIndex(unstyled, options, data, layout, theme);
    expect(index.anchors.map((anchor) => anchor.color)).toEqual(['#5AA5FF', '#F06565', '#FFB454']);
  });

  it('keeps axis guides on visible categories when the x domain clips line points', () => {
    const { index, layout } = setup({
      type: 'line',
      data: [
        [-1, 10],
        [8, 30],
      ],
      axes: { x: { min: 0, max: 10 } },
      tooltip: { trigger: 'axis' },
    });
    const tip = resolveTooltip(index, layout.plot.x + 1, layout.plot.y + 1, null);
    expect(tip?.title).toBe('8');
    expect(tip!.guide!.x).toBeGreaterThan(layout.plot.x);
  });

  it('does not build unused slots or disabled mark indexes and defers numeric display (#56)', () => {
    const raw = {
      type: 'line',
      id: 's',
      locale: 'de-DE',
      data: [
        [1, 1234.5],
        [2, 2500],
      ],
      tooltip: { trigger: 'item' },
    };
    const { index, anchors } = setup(raw);
    expect(index.slots).toHaveLength(0);
    const anchor = anchors[0]!;
    const hit = { ref: { seriesId: 's', dataIndex: 0 }, x: anchor.x, y: anchor.y };
    expect(index.byRef.get('s')?.[0]).toBe(0);
    expect(resolveTooltip(index, anchor.x, anchor.y, hit)?.rows?.[0]?.value).toBe('1.234,5');
    const disabled = setup({ ...raw, tooltip: false });
    expect(disabled.index.byRef.size).toBe(0);
    expect(disabled.index.slots).toHaveLength(0);
  });

  it('auto-selects axis trigger for line charts, snaps across null gaps, and hides outside plot', () => {
    const { index, layout, scene } = setup({
      type: 'line',
      id: 'mau',
      name: 'Users',
      labels: ['Jan', 'Feb', 'Mar', 'Apr'],
      data: [100, 200, null, 300],
    });
    expect(index.mode).toBe('axis');

    const dots = flatten(scene.root).filter((n): n is CircleNode => n.kind === 'circle' && !!n.ref);
    expect(dots).toHaveLength(3);
    const feb = dots[1]!;

    // Hover in empty vertical space directly above Feb inside plot
    const state = resolveTooltip(index, feb.cx + 2, layout.plot.y + 10, null);
    expect(state).not.toBeNull();
    expect(state?.title).toBe('Feb');
    expect(state?.rows).toEqual([{ label: 'Users', value: '200', color: feb.style!.fill! }]);
    expect(state?.guide).toEqual({
      orientation: 'vertical',
      x: feb.cx,
      y: layout.plot.y,
      length: layout.plot.height,
    });

    // Outside plot hides tooltip
    expect(resolveTooltip(index, layout.plot.x - 5, feb.cy, null)).toBeNull();
    expect(resolveTooltip(index, feb.cx, layout.plot.y - 5, null)).toBeNull();
  });

  it('groups dual-axis and dodged bars by category in series order with per-axis formatting', () => {
    const { index, layout, scene } = setup({
      data: [
        { m: 'Jan', rev: 100, margin: 0.4 },
        { m: 'Feb', rev: 250, margin: 0.32 },
      ],
      dataKey: 'm',
      series: [
        { id: 'rev', name: 'Revenue', type: 'bar', encode: { x: 'm', y: 'rev' } },
        {
          id: 'margin',
          name: 'Margin',
          type: 'line',
          encode: { x: 'm', y: 'margin' },
          axis: { y: 'y2' },
        },
      ],
      axes: { y: { min: 0 }, y2: { position: 'right', format: { style: 'percent' } } },
    });
    expect(index.mode).toBe('axis');
    expect(index.byRef.get('margin')?.[1]).toBeGreaterThanOrEqual(0);
    const febDot = flatten(scene.root).find(
      (n): n is CircleNode => n.kind === 'circle' && n.ref?.dataIndex === 1,
    )!;
    const state = resolveTooltip(index, febDot.cx, layout.plot.y + 20, null);
    expect(state?.title).toBe('Feb');
    expect(state?.rows?.map((r) => [r.label, r.value])).toEqual([
      ['Revenue', '250'],
      ['Margin', '32%'],
    ]);

    // Dodged grouped bars average their cx into one centered slot per category
    const grouped = setup({
      labels: ['Q1', 'Q2'],
      series: [
        { id: 'y25', name: '2025', type: 'bar', data: [80, 110] },
        { id: 'y26', name: '2026', type: 'bar', data: [100, 140] },
      ],
    });
    expect(grouped.index.mode).toBe('axis');
    const q1Rects = flatten(grouped.scene.root).filter(
      (n): n is RectNode => n.kind === 'rect' && n.ref?.dataIndex === 0,
    );
    const midX =
      (q1Rects[0]!.x + q1Rects[0]!.width / 2 + q1Rects[1]!.x + q1Rects[1]!.width / 2) / 2;
    const gState = resolveTooltip(grouped.index, midX, grouped.layout.plot.y + 15, null);
    expect(gState?.title).toBe('Q1');
    expect(gState?.guide?.x).toBeCloseTo(midX, 3);
    expect(gState?.rows?.map((r) => r.label)).toEqual(['2025', '2026']);
  });

  it('auto-selects item trigger for single bars and pie slices (with share %) and uses horizontal guide for multi horizontal bars', () => {
    const bar = setup({ type: 'bar', labels: ['A', 'B'], data: [40, 90] });
    expect(bar.index.mode).toBe('item');
    const barA = flatten(bar.scene.root).find(
      (n): n is RectNode => n.kind === 'rect' && n.ref?.dataIndex === 0,
    )!;
    expect(
      resolveTooltip(bar.index, bar.layout.plot.x + 2, bar.layout.plot.y + 2, null),
    ).toBeNull();
    const cx = barA.x + barA.width / 2;
    const cy = barA.y + barA.height / 2;
    const hit = hitTest(bar.scene, cx, cy);
    const bState = resolveTooltip(bar.index, cx, cy, hit);
    expect(bState?.title).toBe('A');
    expect(bState?.rows?.[0]).toMatchObject({ label: '', value: '40' });
    expect(bState?.guide).toBeUndefined();

    // Pie shows value + percentage share and omits title when series has no name
    const pie = setup({
      type: 'pie',
      data: [
        { name: 'Desktop', value: 1 },
        { name: 'Mobile', value: 2 },
      ],
    });
    expect(pie.index.mode).toBe('item');
    const pState = resolveTooltip(pie.index, 220, 140, {
      ref: { seriesId: pie.index.byRef.keys().next().value!, dataIndex: 0 },
      x: 220,
      y: 140,
    });
    expect(pState?.title).toBeUndefined();
    expect(pState?.rows?.[0]).toMatchObject({ label: 'Desktop', value: '1 (33.3%)' });

    // Explicit axis trigger on pie returns null (no cartesian axis)
    const pieAxis = setup({
      type: 'pie',
      data: [{ name: 'Only', value: 10 }],
      tooltip: { trigger: 'axis' },
    });
    expect(resolveTooltip(pieAxis.index, 220, 140, null)).toBeNull();

    // Multi horizontal bars snap along Y with a horizontal guide
    const hBars = setup({
      labels: ['North', 'South'],
      series: [
        { id: 'a', name: 'A', type: 'bar', orientation: 'horizontal', data: [50, 80] },
        { id: 'b', name: 'B', type: 'bar', orientation: 'horizontal', data: [60, 40] },
      ],
    });
    expect(hBars.index.mode).toBe('axis');
    const northRect = flatten(hBars.scene.root).find(
      (n): n is RectNode => n.kind === 'rect' && n.ref?.dataIndex === 0,
    )!;
    const hState = resolveTooltip(
      hBars.index,
      hBars.layout.plot.x + 20,
      northRect.y + northRect.height / 2,
      null,
    );
    expect(hState?.title).toBe('North');
    expect(hState?.guide?.orientation).toBe('horizontal');
  });

  it('supports nearest-point radius for line item trigger, disabled tooltip, and safe custom formatter', () => {
    const lineItem = setup({
      type: 'line',
      id: 's',
      labels: ['Jan', 'Feb'],
      data: [10, 50],
      tooltip: { trigger: 'item' },
    });
    const dot = flatten(lineItem.scene.root).find(
      (n): n is CircleNode => n.kind === 'circle' && n.ref?.dataIndex === 1,
    )!;
    // 7px away (outside 3.5px circle hitTest, inside 10px tolerance)
    expect(resolveTooltip(lineItem.index, dot.cx + 7, dot.cy, null)?.title).toBe('Feb');
    // 15px away -> hidden
    expect(resolveTooltip(lineItem.index, dot.cx + 15, dot.cy, null)).toBeNull();

    const disabled = setup({ type: 'line', data: [10, 20], tooltip: false });
    expect(resolveTooltip(disabled.index, 200, 140, null)).toBeNull();

    const formatted = setup({
      type: 'line',
      id: 's',
      data: [
        { m: 'Jan', v: 10 },
        { m: 'Feb', v: 50 },
      ],
      dataKey: 'm',
      encode: { x: 'm', y: 'v' },
      tooltip: {
        formatter: (items: readonly { key: string | number; value: number | null }[]) =>
          items[0]?.value === 10 ? '' : `${items[0]!.key}: <b>${items[0]!.value}</b>`,
      },
    });
    const [d0, d1] = flatten(formatted.scene.root).filter(
      (n): n is CircleNode => n.kind === 'circle' && !!n.ref,
    );
    expect(resolveTooltip(formatted.index, d0!.cx, d0!.cy, null)).toBeNull();
    const res = resolveTooltip(formatted.index, d1!.cx, d1!.cy, null);
    expect(res?.text).toBe('Feb: <b>50</b>');
    expect(res?.rows).toBeUndefined();

    const onError = vi.fn();
    const throwing = setup({
      type: 'line',
      data: [10, 50],
      tooltip: {
        formatter: () => {
          throw new Error('boom');
        },
      },
    });
    const td = flatten(throwing.scene.root).find((n): n is CircleNode => n.kind === 'circle')!;
    expect(resolveTooltip(throwing.index, td.cx, td.cy, null, onError)).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }));
  });

  it('resolves full-resolution tooltips from DatumAnchors even when visual circle markers are omitted (#35)', () => {
    const opts = normalizeOptions({
      type: 'line',
      id: 's',
      labels: ['Jan', 'Feb', 'Mar'],
      data: [10, 40, 25],
      tooltip: { trigger: 'item' },
    });
    const data = prepareData(opts);
    const compiled = compileScene(opts, data, { width: 400, height: 240, measurer });
    // Strip all visual circle markers from the scene while retaining compiled anchors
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
    const index = buildTooltipIndex(
      markerlessScene,
      opts,
      data,
      compiled.layout,
      compiled.theme,
      compiled.anchors,
    );
    const a1 = compiled.anchors[1]!;
    const tip = resolveTooltip(index, a1.x + 4, a1.y, null);
    expect(tip?.title).toBe('Feb');
    expect(tip?.rows?.[0]?.value).toBe('40');
  });

  it('resolves axis slots and item points cleanly across 150+ indexed entries', () => {
    const points = Array.from({ length: 160 }, (_, i) => ({
      x: i,
      y: Math.sin(i * 0.2) * 30 + 50,
    }));
    const raw = {
      series: [{ id: 's', type: 'line' as const, data: points, encode: { x: 'x', y: 'y' } }],
      tooltip: { trigger: 'axis' as const },
    };
    const opts = normalizeOptions(raw);
    const data = prepareData(opts);
    const compiled = compileScene(opts, data, { width: 500, height: 240, measurer });
    const axisIndex = buildTooltipIndex(
      compiled.scene,
      opts,
      data,
      compiled.layout,
      compiled.theme,
      compiled.anchors,
    );
    const midAnchor = compiled.anchors[80]!;
    const axisTip = resolveTooltip(axisIndex, midAnchor.x + 0.1, midAnchor.y, null);
    expect(axisTip?.title).toBe('80');

    const itemOpts = normalizeOptions({
      series: [{ id: 's', type: 'line' as const, data: points, encode: { x: 'x', y: 'y' } }],
      tooltip: { trigger: 'item' as const },
    });
    const itemIndex = buildTooltipIndex(
      compiled.scene,
      itemOpts,
      prepareData(itemOpts),
      compiled.layout,
      compiled.theme,
      compiled.anchors,
    );
    const itemTip = resolveTooltip(itemIndex, midAnchor.x + 2, midAnchor.y - 2, null);
    expect(itemTip?.title).toBe('80');
  });
});

describe('clampTooltipPosition', () => {
  it('places right of anchor, flips left near right edge, and clamps within container bounds', () => {
    expect(clampTooltipPosition(100, 100, 80, 40, 400, 260)).toEqual({ x: 112, y: 80 });
    expect(clampTooltipPosition(350, 100, 80, 40, 400, 260)).toEqual({ x: 258, y: 80 });
    expect(clampTooltipPosition(10, 5, 80, 40, 400, 260)).toEqual({ x: 22, y: 6 });
    expect(clampTooltipPosition(10, 255, 80, 40, 400, 260)).toEqual({ x: 22, y: 214 });
    // Tight container clamps gracefully to margin
    expect(clampTooltipPosition(20, 20, 120, 80, 100, 60)).toEqual({ x: 6, y: 6 });
  });
});

it('resolves scatter by item for multiple series and groups by x on explicit axis trigger', () => {
  const series = [
    {
      id: 'a',
      type: 'scatter',
      name: 'North',
      data: [
        [2, 5],
        [3, 8],
      ],
    },
    {
      id: 'b',
      type: 'scatter',
      name: 'South',
      data: [
        [2, 7],
        [3, 4],
      ],
    },
  ];
  for (const trigger of ['auto', 'item', 'axis']) {
    const { index, scene } = setup({ series, tooltip: { trigger } });
    const { x, y } = index.anchors[2]!;
    const tip = resolveTooltip(index, x, y, hitTest(scene, x, y));
    expect(tip?.title).toBe('2');
    expect(tip?.rows?.map((r) => [r.label, r.value])).toEqual(
      trigger === 'axis'
        ? [
            ['North', '5'],
            ['South', '7'],
          ]
        : [['South', '7']],
    );
    expect(Boolean(tip?.guide)).toBe(trigger === 'axis');
  }
});

it('shows the encoded bubble size alongside the Y value', () => {
  const { index, scene } = setup({
    type: 'scatter',
    data: [{ a: 1, b: 27, orders: 6 }],
    encode: { x: 'a', y: 'b', size: 'orders' },
  });
  const { x, y } = index.anchors[0]!;
  expect(resolveTooltip(index, x, y, hitTest(scene, x, y))?.rows?.[0]?.value).toBe('27 · orders 6');
});
