import { describe, expect, it, vi } from 'vitest';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import type { HostEnvironment } from '../adapter/dom-host.js';
import type { DrilldownEvent, HierarchyNode } from '../api/ordinate-api.js';
import { Chart as BuiltinChart } from '../entries/builtin-chart.js';
import { hitTest } from '../scene/hit-test.js';
import type { ArcNode, CircleNode, GroupNode, RectNode, Scene, TextNode } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import type { AriaHostState } from './a11y.js';

const nestedTree: HierarchyNode = {
  name: 'Company',
  children: [
    {
      name: 'Engineering',
      children: [
        {
          name: 'Platform',
          children: [
            { name: 'Core', value: 40 },
            { name: 'Infra', value: 20 },
          ],
        },
        { name: 'Product', value: 30 },
      ],
    },
    {
      name: 'Sales',
      children: [
        { name: 'Enterprise', value: 25 },
        { name: 'SMB', value: 15 },
      ],
    },
  ],
};

function makeEnv(width = 400, height = 300) {
  let lastScene: Scene | null = null;
  let lastAria: AriaHostState | null = null;
  let onClick: ((x: number, y: number) => void) | undefined;
  let onMove: ((x: number, y: number) => void) | undefined;
  let onKey: ((key: string, event?: Event) => void) | undefined;
  const cursor = vi.fn<(value: string) => void>();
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
    setAria: (state) => {
      lastAria = state;
    },
    bindKeyboard: (handlers) => {
      onKey = (key, event) => handlers.onKey(key, event);
      return () => {};
    },
    bindPointer: (handlers) => {
      onClick = (x, y) => handlers.onClick(x, y);
      onMove = (x, y) => handlers.onMove(x, y);
      return () => {};
    },
  };
  return {
    services: { adapter, host },
    getScene: () => lastScene!,
    getAria: () => lastAria,
    click: (x: number, y: number) => onClick?.(x, y),
    move: (x: number, y: number) => onMove?.(x, y),
    key: (key: string) => onKey?.(key, { preventDefault() {} } as unknown as Event),
    cursor,
  };
}

function seriesGroup(scene: Scene): GroupNode {
  return scene.root.children.find(
    (node): node is GroupNode => node.kind === 'group' && node.id?.startsWith('series-') === true,
  )!;
}

function textValues(scene: Scene): string[] {
  return seriesGroup(scene)
    .children.filter((node): node is TextNode => node.kind === 'text')
    .map((node) => node.text);
}

describe('hierarchical drill-down', () => {
  it('drills treemap programmatically and interactively with breadcrumbs', async () => {
    const env = makeEnv(480, 320);
    const chart = new BuiltinChart(
      '#c',
      { series: [{ id: 'org', type: 'treemap', data: nestedTree, drilldown: true }] },
      undefined,
      env.services,
    );
    await chart.flush();
    const events: DrilldownEvent[] = [];
    chart.on('drilldown', (e) => events.push(e));

    // At root, all 5 leaves render and there are no breadcrumbs.
    expect(
      seriesGroup(env.getScene()).children.filter((n) => n.kind === 'rect' && n.ref),
    ).toHaveLength(5);
    expect(textValues(env.getScene())).not.toContain('›');

    // Click a leaf inside Engineering (dataIndex 3 = Core).
    const coreRect = seriesGroup(env.getScene()).children.find(
      (n): n is RectNode => n.kind === 'rect' && n.ref?.dataIndex === 3,
    )!;
    env.click(coreRect.x + coreRect.width / 2, coreRect.y + coreRect.height / 2);
    await chart.flush();

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ seriesId: 'org', path: ['Engineering'] });
    expect(events[0]!.node.name).toBe('Engineering');
    expect(textValues(env.getScene())).toContain('Company');
    expect(textValues(env.getScene())).toContain('›');
    expect(textValues(env.getScene())).toContain('Engineering');
    expect(
      seriesGroup(env.getScene()).children.filter((n) => n.kind === 'rect' && n.ref),
    ).toHaveLength(3);

    // SVG export reflects drilled subtree.
    const svg = await chart.export('svg');
    expect(svg).toContain('>Core<');
    expect(svg).not.toContain('>Enterprise<');

    // Drill one level deeper into Platform via click on Core leaf.
    const coreDrilled = seriesGroup(env.getScene()).children.find(
      (n): n is RectNode => n.kind === 'rect' && n.ref?.dataIndex === 3,
    )!;
    env.click(coreDrilled.x + coreDrilled.width / 2, coreDrilled.y + coreDrilled.height / 2);
    await chart.flush();
    expect(events).toHaveLength(2);
    expect(events[1]!.path).toEqual(['Engineering', 'Platform']);
    expect(
      seriesGroup(env.getScene()).children.filter((n) => n.kind === 'rect' && n.ref),
    ).toHaveLength(2);

    // Clicking a leaf directly under Platform does not drill further.
    const infraLeaf = seriesGroup(env.getScene()).children.find(
      (n): n is RectNode => n.kind === 'rect' && n.ref?.dataIndex === 4,
    )!;
    env.click(infraLeaf.x + infraLeaf.width / 2, infraLeaf.y + infraLeaf.height / 2);
    await chart.flush();
    expect(events).toHaveLength(2);

    // Hover and click root breadcrumb pill to return to root.
    const rootPill = seriesGroup(env.getScene()).children.find(
      (n): n is RectNode => n.kind === 'rect' && !n.ref && n.height === 18,
    )!;
    env.move(rootPill.x + rootPill.width / 2, rootPill.y + rootPill.height / 2);
    expect(env.cursor).toHaveBeenCalledWith('pointer');
    env.click(rootPill.x + rootPill.width / 2, rootPill.y + rootPill.height / 2);
    await chart.flush();

    expect(events).toHaveLength(3);
    expect(events[2]!.path).toEqual([]);
    expect(events[2]!.node.name).toBe('Company');
    expect(
      seriesGroup(env.getScene()).children.filter((n) => n.kind === 'rect' && n.ref),
    ).toHaveLength(5);

    // Same-path drillTo and drillUp at root are no-ops.
    chart.drillTo([]);
    chart.drillUp();
    await chart.flush();
    expect(events).toHaveLength(3);
  });

  it('drills sunburst into branch arcs and back via center circle', async () => {
    const env = makeEnv(420, 420);
    const chart = new BuiltinChart(
      '#c',
      { type: 'sunburst', data: nestedTree, drilldown: true },
      undefined,
      env.services,
    );
    await chart.flush();
    const events: DrilldownEvent[] = [];
    chart.on('drilldown', (e) => events.push(e));

    // Click the Engineering branch arc (dataIndex 1) to drill interactively.
    const engArc = seriesGroup(env.getScene()).children.find(
      (n): n is ArcNode => n.kind === 'arc' && n.ref?.dataIndex === 1,
    )!;
    const engMid = (engArc.startAngle + engArc.endAngle) / 2;
    const engR = (engArc.innerRadius + engArc.outerRadius) / 2;
    env.click(engArc.cx + engR * Math.sin(engMid), engArc.cy - engR * Math.cos(engMid));
    await chart.flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.path).toEqual(['Engineering']);

    // Drill into Engineering -> Platform programmatically.
    chart.drillTo(['Engineering', 'Platform']);
    await chart.flush();
    expect(events).toHaveLength(2);
    expect(events[1]!.path).toEqual(['Engineering', 'Platform']);

    const group = seriesGroup(env.getScene());
    const arcs = group.children.filter((n) => n.kind === 'arc');
    const backCircle = group.children.find((n): n is CircleNode => n.kind === 'circle')!;
    expect(arcs).toHaveLength(2);
    expect(backCircle).toBeDefined();
    expect(textValues(env.getScene())).toContain('↑ Platform');

    // Center circle hover sets pointer cursor; click drills up one level to Engineering.
    env.move(backCircle.cx, backCircle.cy);
    expect(env.cursor).toHaveBeenCalledWith('pointer');
    env.click(backCircle.cx, backCircle.cy);
    await chart.flush();
    expect(events).toHaveLength(3);
    expect(events[2]!.path).toEqual(['Engineering']);

    // Drill up via method returns to root.
    chart.drillUp();
    await chart.flush();
    expect(events).toHaveLength(4);
    expect(events[3]!.path).toEqual([]);
    expect(seriesGroup(env.getScene()).children.find((n) => n.kind === 'circle')).toBeUndefined();
  });

  it('validates errors, prunes stale paths on update, and resets on replace', async () => {
    const env = makeEnv();
    const disabled = new BuiltinChart(
      '#c',
      { type: 'treemap', data: nestedTree },
      undefined,
      env.services,
    );
    await disabled.flush();
    expect(() => disabled.drillTo(['Engineering'])).toThrow(
      expect.objectContaining({ code: 'unsupported', path: 'drilldown' }),
    );
    expect(() => disabled.drillUp()).toThrow(
      expect.objectContaining({ code: 'unsupported', path: 'drilldown' }),
    );
    disabled.dispose();
    expect(() => disabled.drillTo([])).toThrow(expect.objectContaining({ code: 'disposed' }));

    const chart = new BuiltinChart(
      '#c',
      { series: [{ id: 'org', type: 'treemap', data: nestedTree, drilldown: true }] },
      undefined,
      env.services,
    );
    await chart.flush();
    expect(() => chart.drillTo(['Missing'])).toThrow(
      expect.objectContaining({ code: 'invalid-option', path: 'path' }),
    );
    // Leaves are not valid drilldown targets.
    expect(() => chart.drillTo(['Engineering', 'Product'])).toThrow(
      expect.objectContaining({ code: 'invalid-option', path: 'path' }),
    );
    expect(() => chart.drillTo(['Engineering'], 'unknown' as never)).toThrow(
      expect.objectContaining({ code: 'invalid-binding', path: 'seriesId' }),
    );

    chart.drillTo(['Engineering', 'Platform']);
    await chart.flush();
    // Updating data without Platform prunes the stale drill path back to root.
    chart.update({
      series: [{ id: 'org', data: { name: 'Root', children: [{ name: 'Only', value: 10 }] } }],
    });
    await chart.flush();
    expect(textValues(env.getScene())).not.toContain('›');
    expect(textValues(env.getScene())).toContain('Only');

    // replace() resets active drill path.
    chart.replace({
      series: [{ id: 'org', type: 'treemap', data: nestedTree, drilldown: true }],
    });
    await chart.flush();
    chart.drillTo(['Sales']);
    await chart.flush();
    expect(textValues(env.getScene())).toContain('Sales');
    chart.replace({
      series: [{ id: 'org', type: 'treemap', data: nestedTree, drilldown: true }],
    });
    await chart.flush();
    expect(textValues(env.getScene())).not.toContain('›');
  });

  it('supports keyboard drill-in with Enter and drill-up with Backspace on treemap and sunburst', async () => {
    for (const type of ['treemap', 'sunburst'] as const) {
      const env = makeEnv(420, 420);
      const chart = new BuiltinChart(
        '#c',
        { type, data: nestedTree, drilldown: true },
        undefined,
        env.services,
      );
      await chart.flush();
      const events: DrilldownEvent[] = [];
      chart.on('drilldown', (e) => events.push(e));
      const rootDesc = env.getAria()?.description;

      env.key('Home');
      expect(env.getAria()?.announcement).toMatch(/\(1 of /);
      env.key('Enter');
      await chart.flush();
      expect(events).toHaveLength(1);
      expect(events[0]!.path).toEqual(['Engineering']);
      expect(env.getAria()?.description).not.toBe(rootDesc);

      env.key('Backspace');
      await chart.flush();
      expect(events).toHaveLength(2);
      expect(events[1]!.path).toEqual([]);
      expect(env.getAria()?.description).toBe(rootDesc);
      chart.dispose();
    }
  });

  it('truncates overflowing breadcrumb labels on narrow viewports to keep pills clickable', async () => {
    const env = makeEnv(200, 200);
    const deepTree: HierarchyNode = {
      name: 'OrganizationRoot',
      children: [
        {
          name: 'PlatformEngineering',
          children: [
            {
              name: 'InfrastructureTeam',
              children: [{ name: 'CoreService', value: 10 }],
            },
          ],
        },
      ],
    };
    const chart = new BuiltinChart(
      '#c',
      { type: 'treemap', data: deepTree, drilldown: true },
      undefined,
      env.services,
    );
    await chart.flush();
    chart.drillTo(['PlatformEngineering', 'InfrastructureTeam']);
    await chart.flush();

    const pills = seriesGroup(env.getScene()).children.filter(
      (n): n is RectNode => n.kind === 'rect' && !n.ref && n.height === 18,
    );
    expect(pills.length).toBe(3);
    expect(textValues(env.getScene()).some((t) => t.endsWith('…'))).toBe(true);
    // Ancestor pill stays clickable to drill back to root.
    const events: DrilldownEvent[] = [];
    chart.on('drilldown', (e) => events.push(e));
    env.click(pills[0]!.x + pills[0]!.width / 2, pills[0]!.y + pills[0]!.height / 2);
    await chart.flush();
    expect(events[0]!.path).toEqual([]);
    chart.dispose();
  });
});
