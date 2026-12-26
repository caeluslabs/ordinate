import { describe, expect, it, vi } from 'vitest';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import type { HostEnvironment } from '../adapter/dom-host.js';
import type { SankeyData } from '../api/ordinate-api.js';
import type { TooltipState } from './tooltip.js';
import { Chart as BuiltinChart } from '../entries/builtin-chart.js';
import { hitTest } from '../scene/hit-test.js';
import type { GroupNode, PathNode, RectNode, Scene } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';

const sampleData: SankeyData = {
  nodes: [
    { id: 'a', name: 'Source A' },
    { id: 'b', name: 'Source B' },
    { id: 'c', name: 'Mid C' },
    { id: 'd', name: 'End D' },
  ],
  links: [
    { source: 'a', target: 'c', value: 10 },
    { source: 'b', target: 'd', value: 10 },
    { source: 'c', target: 'd', value: 10 },
  ],
};

function makeEnv(width = 480, height = 300) {
  let lastScene: Scene | null = null;
  let onDown: ((x: number, y: number) => boolean | void) | undefined;
  let onUp: ((x: number, y: number) => void) | undefined;
  let onMove: ((x: number, y: number) => void) | undefined;
  let onLeave: ((e?: Event) => void) | undefined;
  let onClick: ((x: number, y: number) => void) | undefined;
  const cursor = vi.fn<(value: string) => void>();
  const setTooltip = vi.fn<(state: TooltipState | null) => void>();
  const adapter: GraphicsAdapter = {
    measurer: createApproximateMeasurer(),
    mount: () => {},
    render: (scene) => {
      lastScene = scene;
    },
    resize: () => {},
    hitTest: (x, y) => (lastScene ? hitTest(lastScene, x, y) : null),
    toBlob: () => Promise.reject(new Error('not implemented')),
    dispose: () => {},
  };
  const host: HostEnvironment = {
    element: {} as HTMLElement,
    devicePixelRatio: 1,
    measure: () => ({ width, height }),
    observeResize: () => () => {},
    setCursor: cursor,
    setTooltip,
    bindPointer: (handlers) => {
      onDown = (x, y) => handlers.onDown?.(x, y);
      onUp = (x, y) => handlers.onUp?.(x, y);
      onMove = (x, y) => handlers.onMove(x, y);
      onLeave = (e) => handlers.onLeave(e);
      onClick = (x, y) => handlers.onClick(x, y);
      return () => {};
    },
  };
  return {
    services: { adapter, host },
    getScene: () => lastScene!,
    down: (x: number, y: number) => onDown?.(x, y),
    up: (x: number, y: number) => onUp?.(x, y),
    move: (x: number, y: number) => onMove?.(x, y),
    leave: (e?: Event) => onLeave?.(e),
    click: (x: number, y: number) => onClick?.(x, y),
    cursor,
    setTooltip,
  };
}

function seriesGroup(scene: Scene): GroupNode {
  return scene.root.children.find(
    (node): node is GroupNode => node.kind === 'group' && node.id?.startsWith('series-') === true,
  )!;
}

function nodeRect(scene: Scene, dataIndex: number): RectNode {
  return seriesGroup(scene).children.find(
    (n): n is RectNode => n.kind === 'rect' && n.ref?.dataIndex === dataIndex,
  )!;
}

function linkPath(scene: Scene, linkIndex: number): PathNode {
  return seriesGroup(scene).children.find(
    (n): n is PathNode => n.kind === 'path' && n.id === `link-${linkIndex}`,
  )!;
}

function linkMidpoint(d: string): [number, number] {
  const m =
    /^M([-\d.e]+) ([-\d.e]+)C([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+)V([-\d.e]+)/.exec(
      d,
    )!;
  const x0 = Number(m[1]),
    y0 = Number(m[2]),
    x1 = Number(m[7]),
    y1 = Number(m[8]),
    h = Number(m[9]) - y1;
  return [(x0 + x1) / 2, (y0 + y1) / 2 + h / 2];
}

describe('sankey interactions', () => {
  it('shows link tooltips and highlights connected nodes and links on hover', async () => {
    const env = makeEnv();
    const chart = new BuiltinChart(
      '#c',
      { type: 'sankey', data: sampleData },
      undefined,
      env.services,
    );
    await chart.flush();

    // Hover link 0 (Source A -> Mid C).
    const [lx, ly] = linkMidpoint(linkPath(env.getScene(), 0).d);
    env.move(lx, ly);
    await chart.flush();

    expect(env.setTooltip).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'Source A → Mid C',
        rows: [expect.objectContaining({ label: 'Flow', value: '10' })],
      }),
    );
    expect(linkPath(env.getScene(), 0).style?.opacity).toBe(0.72);
    expect(linkPath(env.getScene(), 1).style?.opacity).toBe(0.1);
    expect(linkPath(env.getScene(), 2).style?.opacity).toBe(0.1);
    expect(nodeRect(env.getScene(), 0).style?.opacity).toBeUndefined();
    expect(nodeRect(env.getScene(), 2).style?.opacity).toBeUndefined();
    expect(nodeRect(env.getScene(), 1).style?.opacity).toBe(0.35);
    expect(nodeRect(env.getScene(), 3).style?.opacity).toBe(0.35);

    // Hover node 2 (Mid C): highlights both link 0 (in) and link 2 (out), dims link 1.
    const midRect = nodeRect(env.getScene(), 2);
    env.move(midRect.x + midRect.width / 2, midRect.y + midRect.height / 2);
    await chart.flush();

    expect(linkPath(env.getScene(), 0).style?.opacity).toBe(0.72);
    expect(linkPath(env.getScene(), 2).style?.opacity).toBe(0.72);
    expect(linkPath(env.getScene(), 1).style?.opacity).toBe(0.1);
    expect(nodeRect(env.getScene(), 0).style?.opacity).toBeUndefined();
    expect(nodeRect(env.getScene(), 2).style?.opacity).toBeUndefined();
    expect(nodeRect(env.getScene(), 3).style?.opacity).toBeUndefined();
    expect(nodeRect(env.getScene(), 1).style?.opacity).toBe(0.35);

    // Pointer leave clears tooltip and restores neutral opacities.
    env.leave();
    await chart.flush();
    expect(env.setTooltip).toHaveBeenLastCalledWith(null);
    expect(linkPath(env.getScene(), 0).style?.opacity).toBe(0.32);
    expect(nodeRect(env.getScene(), 1).style?.opacity).toBeUndefined();
  });

  it('supports draggable nodes clamped to plot bounds and resets on replace', async () => {
    const env = makeEnv();
    const chart = new BuiltinChart(
      '#c',
      { type: 'sankey', data: sampleData, draggable: true },
      undefined,
      env.services,
    );
    await chart.flush();

    const startRect = nodeRect(env.getScene(), 0);
    const startLinkD = linkPath(env.getScene(), 0).d;

    // Hover shows grab cursor; pointer down activates dragging.
    env.move(startRect.x + startRect.width / 2, startRect.y + startRect.height / 2);
    expect(env.cursor).toHaveBeenCalledWith('grab');
    expect(env.down(startRect.x + startRect.width / 2, startRect.y + startRect.height / 2)).toBe(
      true,
    );
    expect(env.cursor).toHaveBeenLastCalledWith('grabbing');

    // Drag down and right within plot bounds.
    env.move(startRect.x + startRect.width / 2 + 40, startRect.y + startRect.height / 2 + 30);
    await chart.flush();
    const movedRect = nodeRect(env.getScene(), 0);
    expect(movedRect.x).toBeCloseTo(startRect.x + 40);
    expect(movedRect.y).toBeCloseTo(startRect.y + 30);
    expect(linkPath(env.getScene(), 0).d).not.toBe(startLinkD);

    // Drag far outside bounds clamps inside the plot.
    env.move(-500, -500);
    await chart.flush();
    const clampedRect = nodeRect(env.getScene(), 0);
    expect(clampedRect.x).toBeGreaterThanOrEqual(0);
    expect(clampedRect.y).toBeGreaterThanOrEqual(0);
    env.up(0, 0);

    // replace() resets dragged offsets.
    chart.replace({ type: 'sankey', data: sampleData, draggable: true });
    await chart.flush();
    expect(nodeRect(env.getScene(), 0).x).toBeCloseTo(startRect.x);
    expect(nodeRect(env.getScene(), 0).y).toBeCloseTo(startRect.y);
  });

  it('ignores drag when draggable is disabled', async () => {
    const env = makeEnv();
    const chart = new BuiltinChart(
      '#c',
      { type: 'sankey', data: sampleData },
      undefined,
      env.services,
    );
    await chart.flush();
    const rect = nodeRect(env.getScene(), 0);
    expect(env.down(rect.x + rect.width / 2, rect.y + rect.height / 2)).toBe(false);
    env.move(rect.x + 80, rect.y + 80);
    await chart.flush();
    expect(nodeRect(env.getScene(), 0).x).toBeCloseTo(rect.x);
  });

  it('fires click on draggable nodes without movement, suppresses click after drag, survives pointerleave, and hovers reversed links', async () => {
    const env = makeEnv();
    const chart = new BuiltinChart(
      '#c',
      { type: 'sankey', data: sampleData, draggable: true },
      undefined,
      env.services,
    );
    await chart.flush();

    const clicks: number[] = [];
    chart.on('click', (e) => clicks.push(e.dataIndex));

    const startRect = nodeRect(env.getScene(), 0);
    const sx = startRect.x + startRect.width / 2;
    const sy = startRect.y + startRect.height / 2;

    // Stationary press + release + click fires click handler.
    expect(env.down(sx, sy)).toBe(true);
    env.up(sx, sy);
    env.click(sx, sy);
    expect(clicks).toEqual([0]);

    // Real drag past target (x0 > x1) survives pointerleave and suppresses trailing click.
    const midRect = nodeRect(env.getScene(), 2);
    const dx = midRect.x + 120 - startRect.x;
    expect(env.down(sx, sy)).toBe(true);
    env.move(sx + dx / 2, sy);
    env.leave({ type: 'pointerleave' } as Event);
    env.move(sx + dx, sy);
    env.up(sx + dx, sy);
    env.click(sx + dx, sy);
    await chart.flush();
    expect(clicks).toEqual([0]);
    chart.dispose();

    // Reversed link (x0 > x1) on a 2-node Sankey stays hoverable after dragging source past target.
    const revEnv = makeEnv();
    const rev = new BuiltinChart(
      '#r',
      {
        type: 'sankey',
        draggable: true,
        data: {
          nodes: [
            { id: 'a', name: 'Source A' },
            { id: 'b', name: 'Target B' },
          ],
          links: [{ source: 'a', target: 'b', value: 10 }],
        },
      },
      undefined,
      revEnv.services,
    );
    await rev.flush();
    const a0 = nodeRect(revEnv.getScene(), 0);
    const b0 = nodeRect(revEnv.getScene(), 1);
    const ax = a0.x + a0.width / 2;
    const ay = a0.y + a0.height / 2;
    const bx = b0.x + b0.width / 2;
    const by = b0.y + b0.height / 2;
    // Swap positions horizontally so source sits far right of target (x0 > x1).
    revEnv.down(ax, ay);
    revEnv.move(bx, ay);
    revEnv.up(bx, ay);
    await rev.flush();
    revEnv.down(bx, by);
    revEnv.move(ax, by);
    revEnv.up(ax, by);
    await rev.flush();

    const revLink = linkPath(revEnv.getScene(), 0);
    const m = /^M([-\d.e]+) [-\d.e]+C[-\d.e]+ [-\d.e]+ [-\d.e]+ [-\d.e]+ ([-\d.e]+) /.exec(
      revLink.d,
    )!;
    expect(Number(m[1])).toBeGreaterThan(Number(m[2]));
    const [lx, ly] = linkMidpoint(revLink.d);
    revEnv.move(lx, ly);
    await rev.flush();
    expect(revEnv.setTooltip).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Source A → Target B' }),
    );
    expect(linkPath(revEnv.getScene(), 0).style?.opacity).toBe(0.72);
    rev.dispose();
  });
});
