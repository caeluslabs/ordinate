import { OrdinateError } from '../diagnostics/errors.js';
import { arcPath, markerPath, normalizeCornerRadii } from '../scene/geometry.js';
import { hitTest } from '../scene/hit-test.js';
import type { RectNode, Scene, SceneNode } from '../scene/types.js';
import {
  createCanvasMeasurer,
  fontToCss,
  withCache,
  type CachedMeasurer,
} from '../text/measurer.js';
import type { AdapterInit, GraphicsAdapter, RasterRequest } from './graphics-adapter.js';

export interface DrawOptions {
  /** Override for environments without a global Path2D (tests). */
  readonly createPath?: (d: string) => Path2D;
}

const ANCHOR = { start: 'start', middle: 'center', end: 'end' } as const;
const EMPTY_DASH = /* @__PURE__ */ Object.freeze([]) as unknown as number[];
const makePath = (d: string) => new Path2D(d);
const px = (v: number, s: number) => Math.max(1, Math.round(v * s));

type TrackedKey =
  'globalAlpha' | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textAlign' | 'textBaseline';
type DrawState = Partial<Pick<CanvasRenderingContext2D, TrackedKey>> & { dash?: string };

function rectPath(ctx: CanvasRenderingContext2D, node: RectNode): void {
  const { x, y, width: w, height: h } = node;
  const [tl, tr, br, bl] = normalizeCornerRadii(node.radius, w, h);
  ctx.beginPath();
  if (!tl && !tr && !br && !bl) {
    ctx.rect(x, y, w, h);
  } else if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, tl === tr && tr === br && br === bl ? tl : [tl, tr, br, bl]);
  } else {
    const x1 = x + w;
    const y1 = y + h;
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x1 - tr, y);
    if (tr) ctx.arcTo(x1, y, x1, y + tr, tr);
    ctx.lineTo(x1, y1 - br);
    if (br) ctx.arcTo(x1, y1, x1 - br, y1, br);
    ctx.lineTo(x + bl, y1);
    if (bl) ctx.arcTo(x, y1, x, y1 - bl, bl);
    ctx.lineTo(x, y + tl);
    if (tl) ctx.arcTo(x, y, x + tl, y, tl);
    ctx.closePath();
  }
}

function paint(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  createPath: (d: string) => Path2D,
  pathCache?: WeakMap<SceneNode, Path2D>,
): void {
  let state: DrawState = {};
  const set = <K extends TrackedKey>(k: K, v: CanvasRenderingContext2D[K]): void => {
    if (state[k] !== v) ctx[k] = state[k] = v;
  };

  const drawNode = (node: SceneNode, parentAlpha: number): void => {
    const alpha = parentAlpha * (node.style?.opacity ?? 1);
    if (node.kind === 'group') {
      let saved: DrawState | undefined;
      if (node.clip) {
        saved = { ...state };
        const c = node.clip;
        ctx.save();
        ctx.beginPath();
        ctx.rect(c.x, c.y, c.width, c.height);
        ctx.clip();
      }
      for (const child of node.children) drawNode(child, alpha);
      if (saved) {
        ctx.restore();
        state = saved;
      }
      return;
    }

    const style = node.style;
    const filled = style?.fill !== undefined;
    const stroked = style?.stroke !== undefined;
    set('globalAlpha', alpha);
    if (filled) set('fillStyle', style.fill!);
    if (stroked) {
      set('strokeStyle', style.stroke!);
      set('lineWidth', style.strokeWidth ?? 1);
      const dashKey = style.lineDash?.length ? style.lineDash.join() : '';
      if (state.dash !== dashKey) {
        ctx.setLineDash(dashKey ? [...style.lineDash!] : EMPTY_DASH);
        state.dash = dashKey;
      }
    }

    if (
      node.kind === 'rect' ||
      (node.kind === 'circle' && (!node.shape || node.shape === 'circle'))
    ) {
      if (node.kind === 'rect') rectPath(ctx, node);
      else {
        ctx.beginPath();
        ctx.arc(node.cx, node.cy, node.r, 0, Math.PI * 2);
      }
      if (filled) ctx.fill();
      if (stroked) ctx.stroke();
    } else if (node.kind === 'text') {
      set(
        'font',
        fontToCss({
          family: node.fontFamily ?? 'sans-serif',
          size: node.fontSize ?? 12,
          ...(node.fontWeight !== undefined && { weight: node.fontWeight }),
        }),
      );
      set('textAlign', ANCHOR[node.anchor ?? 'start']);
      set('textBaseline', node.baseline ?? 'alphabetic');
      let { x, y } = node;
      const rot = Number.isFinite(node.rotation) ? node.rotation! : 0;
      if (rot) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        x = y = 0;
      }
      ctx.fillText(node.text, x, y);
      if (stroked) ctx.strokeText(node.text, x, y);
      if (rot) ctx.restore();
    } else {
      let path = pathCache?.get(node);
      if (!path) {
        path = createPath(
          node.kind === 'path' ? node.d : node.kind === 'circle' ? markerPath(node) : arcPath(node),
        );
        pathCache?.set(node, path);
      }
      if (filled) ctx.fill(path, 'evenodd');
      if (stroked) ctx.stroke(path);
    }
  };

  ctx.save();
  ctx.clearRect(0, 0, scene.width, scene.height);
  if (scene.background !== undefined) {
    set('fillStyle', scene.background);
    ctx.fillRect(0, 0, scene.width, scene.height);
  }
  drawNode(scene.root, 1);
  ctx.restore();
}

/** Draws a scene onto a 2D context. The caller owns the transform (pixel density, export scale). */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  options: DrawOptions = {},
): void {
  paint(ctx, scene, options.createPath ?? makePath);
}

export interface CanvasAdapterOptions extends DrawOptions {
  /** Defaults to the global document. Injectable for tests. */
  readonly document?: Document;
}

export function createCanvasAdapter(options: CanvasAdapterOptions = {}): GraphicsAdapter {
  const makeCanvas = () => (options.document ?? document).createElement('canvas');
  const createPath = options.createPath ?? makePath;
  let pathCache: WeakMap<SceneNode, Path2D> | null = new WeakMap();
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let scene: Scene | null = null;
  let dpr = 1;
  let disposed = false;
  let measuringContext: CanvasRenderingContext2D | null = null;

  const measurer: CachedMeasurer = withCache(
    createCanvasMeasurer(() => {
      measuringContext ??= context2d(makeCanvas());
      return measuringContext;
    }),
  );

  const live = (): void => {
    if (disposed) throw new OrdinateError('disposed', 'The chart has been disposed');
  };

  const draw = (): void => {
    if (ctx && scene) paint(ctx, scene, createPath, pathCache ?? undefined);
  };

  const adapter: GraphicsAdapter = {
    measurer,
    mount(container: HTMLElement, init: AdapterInit) {
      live();
      if (canvas) throw new OrdinateError('invalid-option', 'This adapter is already mounted');
      dpr = init.devicePixelRatio > 0 ? init.devicePixelRatio : 1;
      canvas = makeCanvas();
      canvas.style.display = 'block';
      ctx = context2d(canvas);
      container.appendChild(canvas);
      adapter.resize(init.width, init.height);
    },
    render(next: Scene) {
      live();
      scene = next;
      draw();
    },
    resize(width: number, height: number, nextDpr?: number) {
      live();
      if (!canvas || !ctx) return;
      if (nextDpr && nextDpr > 0) dpr = nextDpr;
      canvas.width = px(width, dpr);
      canvas.height = px(height, dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    },
    hitTest: (x, y) => (scene ? hitTest(scene, x, y) : null),
    async toBlob(request: RasterRequest) {
      live();
      const source = request.scene ?? scene;
      if (!source) throw new OrdinateError('not-rendered', 'Nothing has been rendered yet');
      const out = makeCanvas();
      out.width = px(source.width, request.scale);
      out.height = px(source.height, request.scale);
      const outCtx = context2d(out);
      outCtx.scale(request.scale, request.scale);
      paint(
        outCtx,
        request.background === undefined ? source : { ...source, background: request.background },
        createPath,
        pathCache ?? undefined,
      );
      const mime = `image/${request.format}`;
      return new Promise<Blob>((resolve, reject) => {
        out.toBlob(
          (blob) => {
            // Browsers silently fall back to PNG for formats they cannot encode.
            if (blob && blob.type === mime) resolve(blob);
            else {
              reject(
                new OrdinateError('unsupported', `This browser cannot encode ${request.format}`),
              );
            }
          },
          mime,
          request.quality,
        );
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas?.remove();
      canvas = ctx = scene = pathCache = measuringContext = null;
      measurer.clear();
    },
  };
  return adapter;
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) throw new OrdinateError('unsupported', 'Canvas 2D is not available');
  return context;
}
