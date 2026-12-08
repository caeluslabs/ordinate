import { describe, expect, it, vi } from 'vitest';
import type { HostEnvironment, PointerHandlers } from '../adapter/dom-host.js';
import type { GraphicsAdapter } from '../adapter/graphics-adapter.js';
import * as compiler from '../compile/compile-scene.js';
import * as dataEngine from '../data/engine.js';
import * as layoutEngine from '../layout/layout.js';
import { hitTest } from '../scene/hit-test.js';
import type { RectNode, Scene, SceneNode } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import * as aria from './a11y.js';
import { Chart } from './chart.js';
import * as tooltip from './tooltip.js';

function firstBar(node: SceneNode): RectNode | undefined {
  if (node.kind === 'rect' && node.ref) return node;
  if (node.kind === 'group') {
    for (const child of node.children) {
      const bar = firstBar(child);
      if (bar) return bar;
    }
  }
  return undefined;
}

describe('interaction work counters', () => {
  it('records structural work on changed hover, not on repeated hover', async () => {
    const compile = vi.spyOn(compiler, 'compileScene');
    const prepare = vi.spyOn(dataEngine, 'prepareData');
    const layout = vi.spyOn(layoutEngine, 'layoutChart');
    const index = vi.spyOn(tooltip, 'buildTooltipIndex');
    const ariaModel = vi.spyOn(aria, 'buildAriaModel');
    const setAria = vi.fn();
    const render = vi.fn();
    let scene: Scene | undefined;
    let pointer: PointerHandlers | undefined;
    const adapter: GraphicsAdapter = {
      measurer: createApproximateMeasurer(),
      mount() {},
      resize() {},
      dispose() {},
      render(next) {
        scene = next;
        render();
      },
      hitTest(x, y) {
        return scene ? hitTest(scene, x, y) : null;
      },
      async toBlob() {
        throw new Error('Rasterization is outside this test');
      },
    };
    const host: HostEnvironment = {
      element: {} as HTMLElement,
      devicePixelRatio: 1,
      measure: () => ({ width: 400, height: 280 }),
      observeResize: () => () => {},
      bindPointer(handlers) {
        pointer = handlers;
        return () => {
          pointer = undefined;
        };
      },
      setAria,
    };
    const chart = new Chart(
      '#test',
      {
        type: 'bar',
        id: 'b',
        data: [10, 20, 30],
        animation: false,
        aria: { dataTable: true },
        states: { hover: { fill: '$accent-2' } },
      },
      undefined,
      { adapter, host },
    );

    try {
      await chart.flush();
      expect(compile).toHaveBeenCalledTimes(1);
      expect(index).toHaveBeenCalledTimes(1);
      expect(ariaModel).toHaveBeenCalledTimes(1);
      const bar = firstBar(scene!.root)!;
      const x = bar.x + bar.width / 2;
      const y = bar.y + bar.height / 2;
      for (const spy of [compile, prepare, layout, index, ariaModel, setAria, render]) {
        spy.mockClear();
      }

      pointer!.onMove(x, y);
      await chart.flush();

      // Current baseline: issue #32 must deliberately change the structural counts to zero.
      // Timing is measured separately; these assertions are deterministic.
      expect(compile).toHaveBeenCalledTimes(1);
      expect(index).toHaveBeenCalledTimes(1);
      expect(ariaModel).toHaveBeenCalledTimes(1);
      expect(prepare).not.toHaveBeenCalled();
      expect(layout).not.toHaveBeenCalled();
      expect(setAria).toHaveBeenCalledTimes(1);
      expect(render).toHaveBeenCalledTimes(1);

      pointer!.onMove(x, y);
      await chart.flush();
      expect(compile).toHaveBeenCalledTimes(1);
      expect(index).toHaveBeenCalledTimes(1);
      expect(ariaModel).toHaveBeenCalledTimes(1);
      expect(setAria).toHaveBeenCalledTimes(1);
      expect(render).toHaveBeenCalledTimes(1);

      pointer!.onLeave();
      await chart.flush();
      expect(compile).toHaveBeenCalledTimes(2);
      expect(index).toHaveBeenCalledTimes(2);
      expect(ariaModel).toHaveBeenCalledTimes(2);
      expect(prepare).not.toHaveBeenCalled();
      expect(layout).not.toHaveBeenCalled();
      expect(setAria).toHaveBeenCalledTimes(2);
      expect(render).toHaveBeenCalledTimes(2);
    } finally {
      chart.dispose();
      vi.restoreAllMocks();
    }
  });
});
