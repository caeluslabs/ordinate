import { describe, expect, it, vi } from 'vitest';
import type { HostEnvironment } from '../../adapter/dom-host.js';
import type { GraphicsAdapter } from '../../adapter/graphics-adapter.js';
import type { GeoFeatureCollection, MapData } from '../../api/ordinate-api.js';
import { Chart } from '../../chart/chart.js';
import type { TooltipState } from '../../chart/tooltip.js';
import { a11y, legend, tooltip } from '../../entries/components.js';
import { map } from '../../entries/geo.js';
import { canvas } from '../../entries/renderers.js';
import { compileScene, renderToSVG } from '../../entries/server.js';
import { createRegistry } from '../../registry/registry.js';
import { hitTest } from '../../scene/hit-test.js';
import type { GroupNode, PathNode, Scene } from '../../scene/types.js';
import { createApproximateMeasurer } from '../../text/measurer.js';
import { mapSeriesCompiler } from './map.js';

function makeEnv(width = 400, height = 300) {
  let lastScene: Scene | null = null;
  let onClick: ((x: number, y: number) => void) | undefined;
  let onMove: ((x: number, y: number) => void) | undefined;
  const setTooltip = vi.fn<(state: TooltipState | null) => void>();
  const registry = createRegistry();
  registry.use([map, canvas, legend, tooltip, a11y]);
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
    setTooltip,
    bindPointer: (handlers) => {
      onClick = (x, y) => handlers.onClick(x, y);
      onMove = (x, y) => handlers.onMove(x, y);
      return () => {};
    },
  };
  return {
    services: { adapter, host, registry },
    getScene: () => lastScene!,
    click: (x: number, y: number) => onClick?.(x, y),
    move: (x: number, y: number) => onMove?.(x, y),
    setTooltip,
  };
}

function seriesPaths(scene: Scene, id = 'm'): PathNode[] {
  const group = scene.root.children.find(
    (n): n is GroupNode => n.kind === 'group' && n.id === `series-${id}`,
  );
  if (!group) throw new Error(`missing series-${id} group`);
  return group.children.filter((n): n is PathNode => n.kind === 'path');
}

const sampleGeo: GeoFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'west',
      properties: { name: 'West' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-10, 0],
            [0, 0],
            [0, 10],
            [-10, 10],
            [-10, 0],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      id: 'east',
      properties: { name: 'East' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [2, 0],
              [14, 0],
              [14, 10],
              [2, 10],
              [2, 0],
            ],
            [
              [6, 3],
              [10, 3],
              [10, 7],
              [6, 7],
              [6, 3],
            ],
          ],
          [
            [
              [16, 2],
              [20, 2],
              [20, 6],
              [16, 6],
              [16, 2],
            ],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      id: 'north',
      properties: { name: 'North' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-5, 12],
            [8, 12],
            [8, 22],
            [-5, 22],
            [-5, 12],
          ],
        ],
      },
    },
  ],
};

const sampleData: MapData = {
  geo: sampleGeo,
  values: [
    { id: 'west', value: 20 },
    { id: 'east', value: 80 },
    { id: 'north', value: null },
  ],
};

describe('mapSeriesCompiler (@caelushq/ordinate/geo)', () => {
  it('compiles equirectangular and mercator projections with color ramp and null fill', () => {
    const eq = compileScene(
      { type: 'map', data: sampleData, projection: 'equirectangular' },
      { width: 400, height: 300, use: [map] },
    );
    const mc = compileScene(
      { type: 'map', data: sampleData, projection: 'mercator' },
      { width: 400, height: 300, use: [map] },
    );
    const eqSvg = eq.toSvg();
    const mcSvg = mc.toSvg();

    expect(eqSvg).toContain('<path ');
    expect(mcSvg).toContain('<path ');
    expect(eqSvg).not.toBe(mcSvg);
    // 6 sequential blue swatches
    expect(eqSvg.match(/height="10"/g)).toHaveLength(6);
    expect(eqSvg).toContain('#dbeafe'); // low value (20)
    expect(eqSvg).toContain('#1e40af'); // high value (80)
    expect(eqSvg).toContain('#e2e8f0'); // null value (north)
  });

  it('supports custom palette, hitTest (holes & MultiPolygon), hover/select/dimmed states, tooltip, and CSV/JSON export', async () => {
    const env = makeEnv(400, 300);
    const chart = new Chart(
      '#map',
      {
        type: 'map',
        id: 'm',
        palette: ['#fee2e2', '#dc2626'],
        data: sampleData,
        interaction: { hover: true, selection: 'single' },
        states: {
          hover: { stroke: '#0f172a', strokeWidth: 2 },
          selected: { fill: '#f59e0b' },
          dimmed: { opacity: 0.3 },
        },
      },
      undefined,
      env.services,
    );
    await chart.flush();

    const baseScene = env.getScene();
    const paths = seriesPaths(baseScene, 'm');
    expect(paths).toHaveLength(3);
    expect(paths[0]?.style?.fill).toBe('#fee2e2');
    expect(paths[1]?.style?.fill).toBe('#dc2626');

    const west = paths[0]!;
    const east = paths[1]!;
    expect(east.hitPolygons).toHaveLength(3); // outer + hole + island
    const outer = east.hitPolygons![0]!;
    const hole = east.hitPolygons![1]!;
    const island = east.hitPolygons![2]!;
    const mid = (ring: readonly number[]) => {
      let sx = 0,
        sy = 0;
      for (let i = 0; i < ring.length; i += 2) {
        sx += ring[i]!;
        sy += ring[i + 1]!;
      }
      return [sx / (ring.length / 2), sy / (ring.length / 2)] as const;
    };
    const [wx, wy] = mid(west.hitPolygons![0]!);
    const [hx, hy] = mid(hole);
    const [ix, iy] = mid(island);

    expect(hitTest(baseScene, outer[0]! + 4, outer[1]! - 4)?.ref).toEqual({
      seriesId: 'm',
      dataIndex: 1,
      key: 'east',
    });
    expect(hitTest(baseScene, hx, hy)).toBeNull(); // hole excluded via even-odd
    expect(hitTest(baseScene, ix, iy)?.ref).toEqual({
      seriesId: 'm',
      dataIndex: 1,
      key: 'east',
    });

    // Select east (island point), hover west -> east selected fill, west hover stroke, north dimmed opacity
    env.click(ix, iy);
    await chart.flush();
    env.move(wx, wy);
    await chart.flush();

    const styled = seriesPaths(env.getScene(), 'm');
    expect(styled[0]?.style?.stroke).toBe('#0f172a');
    expect(styled[1]?.style?.fill).toBe('#f59e0b');
    expect(styled[2]?.style?.opacity).toBe(0.3);
    expect(env.setTooltip).toHaveBeenCalled();

    const csv = await chart.export('csv');
    expect(csv).toContain('west');
    expect(csv).toContain('east');
    const json = JSON.parse(await chart.export('json')) as {
      key: string;
      value: number | null;
    }[];
    expect(json).toHaveLength(3);
    expect(json.find((r) => r.key === 'east')?.value).toBe(80);
    chart.dispose();
  });

  it('renders via renderToSVG with top color ramp', () => {
    const svg = renderToSVG(
      { type: 'map', data: sampleData, legend: { position: 'top' } },
      { width: 360, height: 240, use: [map] },
    );
    expect(svg).toContain('<svg ');
    expect(svg).toContain('West');
  });

  it('rejects invalid options and GeoJSON inputs', () => {
    const run = (opts: Record<string, unknown>) =>
      compileScene(opts as never, { width: 300, height: 200, use: [map] });

    expect(() => run({ type: 'map', data: sampleData, axes: { x: {} } })).toThrow(/axes/);
    expect(() => run({ type: 'map', data: sampleData, tooltip: { trigger: 'axis' } })).toThrow(
      /item tooltips/,
    );
    expect(() => run({ type: 'map', data: sampleData, palette: ['#fff'] })).toThrow(/two colors/);
    expect(() => run({ type: 'map', data: sampleData, projection: 'albers' })).toThrow(
      /equirectangular/,
    );
    expect(() =>
      run({
        type: 'map',
        data: { geo: { type: 'FeatureCollection', features: [] } },
      }),
    ).toThrow(/at least one feature/);
    expect(() =>
      run({
        type: 'map',
        data: {
          geo: {
            type: 'FeatureCollection',
            features: [sampleGeo.features[0], sampleGeo.features[0]],
          },
        },
      }),
    ).toThrow(/Duplicate feature id/);
    expect(mapSeriesCompiler.type).toBe('map');
  });
});
