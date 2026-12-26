import { describe, expect, it } from 'vitest';
import { OrdinateError } from '../diagnostics/errors.js';
import { toSvg } from '../scene/to-svg.js';
import type { Scene } from '../scene/types.js';
import { createCanvasAdapter, drawScene } from './canvas-adapter.js';

const format = (value: unknown): string =>
  value && typeof value === 'object' && 'd' in value ? `path(${String(value.d)})` : String(value);

/** A 2D context that records every call and property write, in order. */
function recorder() {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (_target, name) => {
      if (name === 'lineCap') return 'butt';
      if (name === 'measureText') return (text: string) => ({ width: text.length * 6 });
      return (...args: unknown[]) =>
        void calls.push(`${String(name)}(${args.map(format).join(',')})`);
    },
    set: (_target, name, value) => {
      calls.push(`${String(name)}=${String(value)}`);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

const createPath = (d: string) => ({ d }) as unknown as Path2D;

function inOrder(calls: string[], expected: string[]): void {
  let from = 0;
  for (const call of expected) {
    const index = calls.indexOf(call, from);
    expect(
      index,
      `expected "${call}" after position ${from} in:\n${calls.join('\n')}`,
    ).toBeGreaterThanOrEqual(0);
    from = index + 1;
  }
}

const scene = (children: Scene['root']['children'], extra: Partial<Scene> = {}): Scene => ({
  width: 100,
  height: 50,
  root: { kind: 'group', children },
  ...extra,
});

describe('drawScene', () => {
  it('replays independent segments without constructing a Path2D or reading SVG data', () => {
    const { ctx, calls } = recorder();
    drawScene(
      ctx,
      scene([
        {
          kind: 'path',
          segments: [10, 20, 30, 20, 20, 20, 20, 45],
          get d(): string {
            throw new Error('unexpected SVG conversion');
          },
          style: { stroke: '#abc', strokeWidth: 2 },
        },
      ]),
    );
    inOrder(calls, ['fillStyle=#abc', 'fillRect(10,19,20,2)', 'fillRect(19,20,2,25)']);
  });

  it('composites crossing translucent segments in a single stroke', () => {
    const { ctx, calls } = recorder();
    const d = 'M 10 20 L 30 20 M 20 20 L 20 45';
    drawScene(
      ctx,
      scene([
        {
          kind: 'path',
          segments: [10, 20, 30, 20, 20, 20, 20, 45],
          d,
          style: { stroke: '#abc', opacity: 0.5 },
        },
      ]),
      { createPath },
    );
    inOrder(calls, [
      'globalAlpha=0.5',
      'strokeStyle=#abc',
      'beginPath()',
      'moveTo(10,20)',
      'lineTo(30,20)',
      'moveTo(20,20)',
      'lineTo(20,45)',
      'stroke()',
    ]);
  });

  it('clears, paints the background, then draws a rounded rect with its style', () => {
    const { ctx, calls } = recorder();
    drawScene(
      ctx,
      scene(
        [{ kind: 'rect', x: 10, y: 20, width: 30, height: 40, radius: 4, style: { fill: '#36c' } }],
        {
          background: '#fff',
        },
      ),
      { createPath },
    );
    inOrder(calls, [
      'clearRect(0,0,100,50)',
      'fillStyle=#fff',
      'fillRect(0,0,100,50)',
      'fillStyle=#36c',
      'beginPath()',
      'roundRect(10,20,30,40,4)',
      'fill()',
    ]);
    expect(calls).not.toContain('stroke()');
  });

  it('multiplies opacity down the tree', () => {
    const { ctx, calls } = recorder();
    drawScene(
      ctx,
      scene([
        {
          kind: 'group',
          style: { opacity: 0.5 },
          children: [{ kind: 'circle', cx: 5, cy: 5, r: 2, style: { fill: 'red', opacity: 0.5 } }],
        },
      ]),
      { createPath },
    );
    expect(calls).toContain('globalAlpha=0.25');
    expect(calls).toContain('arc(5,5,2,0,6.283185307179586)');
  });

  it('strokes paths with dashes and fills arcs with the even-odd rule', () => {
    const { ctx, calls } = recorder();
    drawScene(
      ctx,
      scene([
        {
          kind: 'path',
          d: 'M 0 0 L 1 1',
          style: { stroke: '#000', strokeWidth: 2, lineDash: [4, 2] },
        },
        {
          kind: 'arc',
          cx: 50,
          cy: 50,
          innerRadius: 0,
          outerRadius: 40,
          startAngle: 0,
          endAngle: Math.PI / 2,
          style: { fill: '#c33' },
        },
      ]),
      { createPath },
    );
    inOrder(calls, ['lineWidth=2', 'setLineDash(4,2)', 'stroke(path(M 0 0 L 1 1))']);
    expect(calls).toContain('fill(path(M 50 10 A 40 40 0 0 1 90 50 L 50 50 Z),evenodd)');
  });

  it('uses the same even-odd fill rule in Canvas and SVG for filled paths and arcs (#49)', () => {
    const { ctx, calls } = recorder();
    const ordinary = 'M 0 0 L 10 0 L 10 10 Z';
    const nested = 'M 0 0 L 40 0 L 40 40 L 0 40 Z M 10 10 L 30 10 L 30 30 L 10 30 Z';
    const input = scene([
      { kind: 'path', d: ordinary, style: { fill: '#c33' } },
      { kind: 'path', d: nested, style: { fill: '#c33' } },
      { kind: 'path', d: 'M 0 0 L 1 1', style: { stroke: '#000' } },
      {
        kind: 'arc',
        cx: 50,
        cy: 25,
        innerRadius: 10,
        outerRadius: 20,
        startAngle: 0,
        endAngle: Math.PI * 2,
        style: { fill: '#c33' },
      },
    ]);
    drawScene(ctx, input, { createPath });
    const fills = calls.filter((call) => call.startsWith('fill(path('));
    expect(fills).toHaveLength(3);
    expect(fills).toContain(`fill(path(${ordinary}),evenodd)`);
    expect(fills).toContain(`fill(path(${nested}),evenodd)`);
    expect(fills.every((call) => call.endsWith(',evenodd)'))).toBe(true);
    const svg = toSvg(input);
    expect(svg).toContain(`d="${ordinary}" fill-rule="evenodd" fill="#c33"`);
    expect(svg).toContain(`d="${nested}" fill-rule="evenodd" fill="#c33"`);
    expect(svg).toContain('d="M 0 0 L 1 1" fill="none" stroke="#000"');
    expect(svg.match(/fill-rule="evenodd"/g)).toHaveLength(3);
  });

  it('sets font, alignment and baseline for text', () => {
    const { ctx, calls } = recorder();
    drawScene(
      ctx,
      scene([
        {
          kind: 'text',
          x: 5,
          y: 6,
          text: 'Hi',
          anchor: 'middle',
          baseline: 'middle',
          fontSize: 14,
          fontFamily: 'Inter',
          fontWeight: 700,
        },
      ]),
      { createPath },
    );
    inOrder(calls, [
      'font=700 14px Inter',
      'textAlign=center',
      'textBaseline=middle',
      'fillText(Hi,5,6)',
    ]);
  });

  it('draws per-corner rounded rects via roundRect or arcTo fallback and rotates text', () => {
    const { ctx, calls } = recorder();
    drawScene(
      ctx,
      scene([
        {
          kind: 'rect',
          x: 0,
          y: 0,
          width: 20,
          height: 3,
          radius: [4, 4, 0, 0],
          style: { fill: '#36c' },
        },
        {
          kind: 'text',
          x: 15,
          y: 25,
          text: 'Y',
          anchor: 'middle',
          baseline: 'alphabetic',
          rotation: -Math.PI / 2,
          style: { fill: '#000' },
        },
      ]),
      { createPath },
    );
    inOrder(calls, [
      'roundRect(0,0,20,3,3,3,0,0)',
      'fill()',
      'translate(15,25)',
      `rotate(${String(-Math.PI / 2)})`,
      'fillText(Y,0,0)',
    ]);

    // Fallback when ctx.roundRect is unavailable
    const fbCalls: string[] = [];
    const fbCtx = new Proxy({} as Record<string | symbol, unknown>, {
      get: (_t, name) =>
        name === 'roundRect'
          ? undefined
          : (...args: unknown[]) => void fbCalls.push(`${String(name)}(${args.join(',')})`),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    drawScene(
      fbCtx,
      scene([
        {
          kind: 'rect',
          x: 0,
          y: 0,
          width: 20,
          height: 40,
          radius: [4, 4, 0, 0],
          style: { fill: '#36c' },
        },
      ]),
      { createPath },
    );
    expect(fbCalls.filter((c) => c.startsWith('arcTo('))).toEqual([
      'arcTo(20,0,20,4,4)',
      'arcTo(0,0,4,0,4)',
    ]);
  });

  it('skips fillText for stroke-only text nodes while keeping unstyled text filled', () => {
    const { ctx, calls } = recorder();
    drawScene(
      ctx,
      scene([{ kind: 'text', x: 1, y: 2, text: 'StrokeOnly', style: { stroke: '#111' } }]),
      { createPath },
    );
    expect(calls).toContain('strokeText(StrokeOnly,1,2)');
    expect(calls.some((c) => c.startsWith('fillText('))).toBe(false);
  });
});

function environment(blobType = 'image/png') {
  const { ctx, calls } = recorder();
  const canvases: Array<Record<string, unknown> & { removed: boolean }> = [];
  const doc = {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        style: {} as Record<string, string>,
        removed: false,
        getContext: () => ctx,
        toBlob: (callback: (blob: Blob | null) => void) => callback({ type: blobType } as Blob),
        remove() {
          this.removed = true;
        },
      };
      canvases.push(canvas);
      return canvas;
    },
  } as unknown as Document;
  const container = {
    appended: [] as unknown[],
    appendChild(element: unknown) {
      this.appended.push(element);
      return element;
    },
  };
  return { ctx, calls, canvases, doc, container, host: container as unknown as HTMLElement };
}

const init = { renderer: 'canvas', width: 100, height: 50, devicePixelRatio: 2 } as const;

describe('createCanvasAdapter', () => {
  it('sizes the backing store by pixel density and draws on render', () => {
    const env = environment();
    const adapter = createCanvasAdapter({ document: env.doc, createPath });
    adapter.mount(env.host, init);
    const canvas = env.canvases[0];
    expect(env.container.appended).toHaveLength(1);
    expect(canvas).toMatchObject({ width: 200, height: 100 });
    expect(canvas?.style).toMatchObject({ width: '100px', height: '50px' });
    expect(env.calls).toContain('setTransform(2,0,0,2,0,0)');

    adapter.render(scene([{ kind: 'circle', cx: 1, cy: 1, r: 1, style: { fill: 'red' } }]));
    expect(env.calls).toContain('clearRect(0,0,100,50)');

    adapter.resize(300, 150);
    expect(canvas).toMatchObject({ width: 600, height: 300 });
    expect(env.calls.filter((c) => c.startsWith('clearRect'))).toHaveLength(2); // render + redraw on resize

    // Updating DPR without changing CSS dimensions updates backing buffer, transform, and redraws (#27)
    adapter.resize(300, 150, 3);
    expect(canvas).toMatchObject({ width: 900, height: 450 });
    expect(canvas?.style).toMatchObject({ width: '300px', height: '150px' });
    expect(env.calls).toContain('setTransform(3,0,0,3,0,0)');
    expect(env.calls.filter((c) => c.startsWith('clearRect'))).toHaveLength(3);
  });

  it('refuses a second mount and uses a fallback density for invalid input', () => {
    const env = environment();
    const adapter = createCanvasAdapter({ document: env.doc, createPath });
    adapter.mount(env.host, { ...init, devicePixelRatio: 0 });
    expect(env.canvases[0]).toMatchObject({ width: 100, height: 50 });
    expect(() => adapter.mount(env.host, init)).toThrow(OrdinateError);
  });

  it('hit-tests the committed scene', () => {
    const env = environment();
    const adapter = createCanvasAdapter({ document: env.doc, createPath });
    adapter.mount(env.host, init);
    expect(adapter.hitTest(5, 5)).toBeNull();
    adapter.render(
      scene([
        { kind: 'rect', x: 0, y: 0, width: 10, height: 10, ref: { seriesId: 's', dataIndex: 3 } },
      ]),
    );
    expect(adapter.hitTest(5, 5)?.ref).toEqual({ seriesId: 's', dataIndex: 3 });
  });

  it('measures text through the canvas and caches results', () => {
    const env = environment();
    const adapter = createCanvasAdapter({ document: env.doc, createPath });
    const font = { family: 'sans-serif', size: 10 };
    expect(adapter.measurer.measure('abc', font)).toEqual({ width: 18, height: 12 });
    adapter.measurer.measure('abc', font);
    expect(env.calls.filter((c) => c.startsWith('font='))).toHaveLength(1);
  });

  it('exports at the requested scale, and rejects formats the browser cannot encode', async () => {
    const env = environment('image/png');
    const adapter = createCanvasAdapter({ document: env.doc, createPath });
    adapter.mount(env.host, init);
    await expect(adapter.toBlob({ format: 'png', scale: 2 })).rejects.toMatchObject({
      code: 'not-rendered',
    });
    adapter.render(scene([]));
    const blob = await adapter.toBlob({ format: 'png', scale: 3, background: '#fff' });
    expect(blob.type).toBe('image/png');
    expect(env.canvases.at(-1)).toMatchObject({ width: 300, height: 150 });
    expect(env.calls).toContain('scale(3,3)');
    await expect(adapter.toBlob({ format: 'webp', scale: 1 })).rejects.toMatchObject({
      code: 'unsupported',
    });
  });

  it('disposes idempotently and rejects further use', async () => {
    const env = environment();
    const adapter = createCanvasAdapter({ document: env.doc, createPath });
    adapter.mount(env.host, init);
    adapter.dispose();
    adapter.dispose();
    expect(env.canvases[0]?.removed).toBe(true);
    expect(() => adapter.render(scene([]))).toThrow(OrdinateError);
    await expect(adapter.toBlob({ format: 'png', scale: 1 })).rejects.toMatchObject({
      code: 'disposed',
    });
  });

  it('skips redundant state writes and save/restore on unclipped nodes', () => {
    const { ctx, calls } = recorder();
    drawScene(
      ctx,
      scene([
        { kind: 'rect', x: 0, y: 0, width: 10, height: 10, style: { fill: '#123', opacity: 0.8 } },
        { kind: 'rect', x: 20, y: 0, width: 10, height: 10, style: { fill: '#123', opacity: 0.8 } },
        {
          kind: 'path',
          d: 'M 0 0 L 5 5',
          style: { stroke: '#456', strokeWidth: 2, lineDash: [], opacity: 0.8 },
        },
        {
          kind: 'path',
          d: 'M 5 5 L 10 0',
          style: { stroke: '#456', strokeWidth: 2, opacity: 0.8 },
        },
        { kind: 'text', x: 0, y: 10, text: 'A', style: { fill: '#123', opacity: 0.8 } },
        { kind: 'text', x: 10, y: 10, text: 'B', style: { fill: '#123', opacity: 0.8 } },
      ]),
      { createPath },
    );
    expect(calls.filter((c) => c === 'save()')).toHaveLength(1);
    expect(calls.filter((c) => c === 'restore()')).toHaveLength(1);
    expect(calls.filter((c) => c === 'fillStyle=#123')).toHaveLength(1);
    expect(calls.filter((c) => c === 'globalAlpha=0.8')).toHaveLength(1);
    expect(calls.filter((c) => c === 'strokeStyle=#456')).toHaveLength(1);
    expect(calls.filter((c) => c === 'lineWidth=2')).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith('setLineDash('))).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith('font='))).toHaveLength(1);
  });

  it('preserves state across nested clipped groups and rotated text', () => {
    const { ctx, calls } = recorder();
    drawScene(
      ctx,
      scene([
        { kind: 'rect', x: 0, y: 0, width: 5, height: 5, style: { fill: '#111' } },
        {
          kind: 'group',
          clip: { x: 0, y: 0, width: 50, height: 50 },
          children: [
            { kind: 'rect', x: 2, y: 2, width: 5, height: 5, style: { fill: '#222' } },
            {
              kind: 'text',
              x: 10,
              y: 10,
              text: 'R',
              rotation: Math.PI / 2,
              style: { fill: '#222' },
            },
          ],
        },
        { kind: 'rect', x: 6, y: 6, width: 5, height: 5, style: { fill: '#222' } },
      ]),
      { createPath },
    );
    expect(calls.filter((c) => c === 'save()')).toHaveLength(3); // outer + clip + rotated text
    expect(calls.filter((c) => c === 'restore()')).toHaveLength(3);
    // After clipped group restores, tracked fillStyle reverted to #111 so #222 must be re-applied.
    expect(calls.filter((c) => c === 'fillStyle=#222')).toHaveLength(2);
  });

  it('caches Path2D per adapter instance and clears on dispose', () => {
    let built = 0;
    const countingCreatePath = (d: string) => {
      built++;
      return createPath(d);
    };
    const env1 = environment();
    const env2 = environment();
    const a1 = createCanvasAdapter({ document: env1.doc, createPath: countingCreatePath });
    const a2 = createCanvasAdapter({ document: env2.doc, createPath: countingCreatePath });
    a1.mount(env1.host, init);
    a2.mount(env2.host, init);

    const sharedScene = scene([{ kind: 'path', d: 'M 0 0 L 10 10', style: { stroke: '#000' } }]);
    a1.render(sharedScene);
    a1.render(sharedScene);
    expect(built).toBe(1);

    a2.render(sharedScene);
    expect(built).toBe(2);

    a1.dispose();
    a2.dispose();
  });
});
