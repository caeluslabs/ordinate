import { describe, expect, it, vi } from 'vitest';
import type { CircleNode, Scene } from '../scene/types.js';
import { createWebGLAdapter } from './webgl.js';

function createFakeWebGLDom(
  options: { width?: number; height?: number; loseContext?: boolean } = {},
) {
  const { width = 200, height = 100 } = options;
  const calls: {
    vertexAttribPointer: unknown[][];
    bufferData: number[];
    bufferSubDataCount: number[];
    scissor: number[][];
    drawArrays: number[];
    drawImage: number[][];
    deleted: string[];
    lostContext: boolean;
  } = {
    vertexAttribPointer: [],
    bufferData: [],
    bufferSubDataCount: [],
    scissor: [],
    drawArrays: [],
    drawImage: [],
    deleted: [],
    lostContext: false,
  };

  let ctxLost = Boolean(options.loseContext);
  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    FLOAT: 0x1406,
    UNSIGNED_BYTE: 0x1401,
    BLEND: 0x0be2,
    ONE: 1,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    ALIASED_POINT_SIZE_RANGE: 0x846d,
    SCISSOR_TEST: 0x0c11,
    COLOR_BUFFER_BIT: 0x4000,
    DYNAMIC_DRAW: 0x88e8,
    POINTS: 0,
    drawingBufferWidth: width,
    drawingBufferHeight: height,
    createProgram: () => ({}),
    createBuffer: () => ({}),
    createShader: () => ({}),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    attachShader: () => {},
    deleteShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    useProgram: () => {},
    bindBuffer: () => {},
    vertexAttribPointer: (...args: unknown[]) => calls.vertexAttribPointer.push(args),
    enableVertexAttribArray: () => {},
    enable: () => {},
    disable: () => {},
    blendFunc: () => {},
    getUniformLocation: () => ({}),
    getParameter: (p: number) => (p === 0x846d ? new Float32Array([1, 256]) : null),
    viewport: () => {},
    uniform2f: () => {},
    uniform1f: () => {},
    scissor: (...args: number[]) => calls.scissor.push(args),
    clear: () => {},
    bufferData: (_target: number, size: number) => calls.bufferData.push(size),
    bufferSubData: (_target: number, _offset: number, view: Float32Array) =>
      calls.bufferSubDataCount.push(view.length / 4),
    drawArrays: (_mode: number, _first: number, count: number) => calls.drawArrays.push(count),
    isContextLost: () => ctxLost,
    deleteBuffer: () => calls.deleted.push('buffer'),
    deleteProgram: () => calls.deleted.push('program'),
    getExtension: () => ({
      loseContext: () => {
        ctxLost = true;
        calls.lostContext = true;
      },
    }),
  };

  const mainCtx = {
    save: () => {},
    restore: () => {},
    resetTransform: () => {},
    setTransform: () => {},
    scale: () => {},
    clearRect: () => {},
    fillRect: () => {},
    drawImage: (_img: unknown, ...args: number[]) => calls.drawImage.push(args),
    beginPath: () => {},
    rect: () => {},
    clip: () => {},
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    setLineDash: () => {},
  };

  let lastFill = '#2563eb';
  const samplerCtx = {
    clearRect: () => {},
    set fillStyle(v: string) {
      lastFill = v;
    },
    get fillStyle() {
      return lastFill;
    },
    fillRect: () => {},
    getImageData: () => {
      const hex = lastFill.startsWith('#') ? lastFill.slice(1) : '2563eb';
      return {
        data: new Uint8ClampedArray([
          parseInt(hex.slice(0, 2), 16),
          parseInt(hex.slice(2, 4), 16),
          parseInt(hex.slice(4, 6), 16),
          255,
        ]),
      };
    },
  };

  let canvasCount = 0;
  const created: {
    width: number;
    height: number;
    style: Record<string, string>;
    remove: () => void;
  }[] = [];
  const doc = {
    createElement: () => {
      const idx = canvasCount++;
      const el = {
        width,
        height,
        style: {} as Record<string, string>,
        remove: vi.fn(),
        set widthPx(v: number) {
          this.width = v;
        },
        getContext: (kind: string) => {
          if (idx === 0 && kind === '2d') return mainCtx;
          if (idx === 1 && kind === 'webgl2') return gl;
          if (idx === 2 && kind === '2d') return samplerCtx;
          return null;
        },
      };
      if (idx === 1) {
        Object.defineProperty(el, 'width', {
          get: () => gl.drawingBufferWidth,
          set: (v: number) => {
            gl.drawingBufferWidth = v;
          },
        });
        Object.defineProperty(el, 'height', {
          get: () => gl.drawingBufferHeight,
          set: (v: number) => {
            gl.drawingBufferHeight = v;
          },
        });
      }
      created.push(el);
      return el;
    },
  };

  const container = {
    ownerDocument: doc,
    appendChild: vi.fn(),
  } as unknown as HTMLElement;

  return { container, calls, setLost: (v: boolean) => (ctxLost = v), created };
}

function makeCircle(cx: number, cy: number, fill = '#2563eb', r = 3, opacity?: number): CircleNode {
  return {
    kind: 'circle',
    cx,
    cy,
    r,
    style: { fill, ...(opacity !== undefined && { opacity }) },
  };
}

describe('createWebGLAdapter', () => {
  it('configures 16-byte packed vertex attributes (FLOAT vec3 + normalized UNSIGNED_BYTE vec4)', () => {
    const env = createFakeWebGLDom();
    const adapter = createWebGLAdapter();
    adapter.mount(env.container, {
      renderer: 'webgl',
      width: 200,
      height: 100,
      devicePixelRatio: 1,
    });

    expect(env.calls.vertexAttribPointer).toEqual([
      [0, 3, 0x1406, false, 16, 0],
      [1, 4, 0x1401, true, 16, 12],
    ]);
    adapter.dispose();
    expect(env.calls.deleted).toEqual(['buffer', 'program']);
    expect(env.calls.lostContext).toBe(true);
  });

  it('reuses persistent GPU buffer via bufferSubData and blits surface', () => {
    const env = createFakeWebGLDom({ width: 200, height: 100 });
    const adapter = createWebGLAdapter();
    adapter.mount(env.container, {
      renderer: 'webgl',
      width: 200,
      height: 100,
      devicePixelRatio: 1,
    });

    const scene: Scene = {
      width: 200,
      height: 100,
      root: {
        kind: 'group',
        children: [makeCircle(50, 20), makeCircle(80, 40)],
      },
    };
    adapter.render(scene);
    adapter.render(scene);

    // bufferData called once for growth; both frames upload with bufferSubData
    expect(env.calls.bufferData).toHaveLength(1);
    expect(env.calls.bufferData[0]).toBe(32); // 2 points * 16 bytes
    expect(env.calls.bufferSubDataCount).toEqual([2, 2]);
    expect(env.calls.drawArrays).toEqual([2, 2]);
    expect(env.calls.drawImage[0]).toEqual([0, 0]);
    adapter.dispose();
  });

  it('deduplicates identical opaque pixels on dense runs while preserving color/radius/alpha order', () => {
    const env = createFakeWebGLDom({ width: 200, height: 100 });
    const adapter = createWebGLAdapter();
    adapter.mount(env.container, {
      renderer: 'webgl',
      width: 200,
      height: 100,
      devicePixelRatio: 1,
    });

    const dense: CircleNode[] = [];
    // 600 identical opaque blue disks at (50, 50) -> 1 emitted
    for (let i = 0; i < 600; i++) dense.push(makeCircle(50, 50, '#2563eb', 3));
    // 1 translucent red disk at (50, 50) -> always emitted (resets opaque stamp)
    dense.push(makeCircle(50, 50, '#ef4444', 3, 0.5));
    // 500 identical opaque blue disks at (50, 50) -> 1 emitted (re-paints over translucent)
    for (let i = 0; i < 500; i++) dense.push(makeCircle(50, 50, '#2563eb', 3));
    // 1 opaque blue disk with different radius -> always emitted
    dense.push(makeCircle(50, 50, '#2563eb', 5));

    const scene: Scene = {
      width: 200,
      height: 100,
      root: { kind: 'group', children: dense },
    };
    adapter.render(scene);
    adapter.render(scene);
    expect(env.calls.drawArrays).toEqual([4, 4]);
    adapter.dispose();
  });

  it('throws on lost WebGL context', () => {
    const env = createFakeWebGLDom();
    const adapter = createWebGLAdapter();
    adapter.mount(env.container, {
      renderer: 'webgl',
      width: 200,
      height: 100,
      devicePixelRatio: 1,
    });
    env.setLost(true);
    expect(() =>
      adapter.render({ width: 200, height: 100, root: { kind: 'group', children: [] } }),
    ).toThrow(/context lost/i);
    adapter.dispose();
  });
});
