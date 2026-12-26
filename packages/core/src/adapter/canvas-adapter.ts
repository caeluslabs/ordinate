import { disposedError, fail } from '../diagnostics/errors.js';
import { arcPath, markerPath, normalizeCornerRadii } from '../scene/geometry.js';
import { hitTest } from '../scene/hit-test.js';
import type { RectNode, Scene, SceneNode } from '../scene/types.js';
import { createCanvasMeasurer, fontToCss, withCache } from './canvas-measurer.js';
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

export type Batch = (
  ctx: CanvasRenderingContext2D,
  children: readonly SceneNode[],
  start: number,
  alpha: number,
) => number;
export function paint(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  createPath: (d: string) => Path2D,
  pathCache?: WeakMap<SceneNode, Path2D>,
  batch?: Batch,
): void {
  let state: DrawState = {};
  const set = <K extends TrackedKey>(k: K, v: CanvasRenderingContext2D[K]): void => {
    if (state[k] !== v) ctx[k] = state[k] = v;
  };

  const drawNode = (node: SceneNode, parentAlpha: number): void => {
    const alpha = parentAlpha * (node.style?.opacity ?? 1);
    if (node.kind === 'group') {
      const clip = node.clip;
      if (clip) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(clip.x, clip.y, clip.width, clip.height);
        ctx.clip();
      }
      const children = node.children;
      for (let i = 0; i < children.length;) {
        if (batch && children[i]!.kind === 'circle') {
          const end = batch(ctx, children, i, alpha);
          if (end > i) {
            i = end;
            continue;
          }
        }
        drawNode(children[i++]!, alpha);
      }
      if (clip) {
        ctx.restore();
        state = {};
      }
      return;
    }

    const style = node.style;
    const filled = style?.fill !== undefined;
    const stroked = style?.stroke !== undefined;
    set('globalAlpha', alpha);
    if (filled) set('fillStyle', style.fill!);
    // A solid axis-aligned butt stroke is a filled rectangle. Preserve one
    // composite operation for translucent strokes with intersecting segments.
    const line = node.kind === 'path' ? node.segments : undefined;
    if (
      line &&
      stroked &&
      !filled &&
      !style.lineDash?.length &&
      ctx.lineCap === 'butt' &&
      (line.length === 4 || (alpha === 1 && /^#(?:[a-f0-9]{3}){1,2}$/i.test(style.stroke!)))
    ) {
      set('fillStyle', style.stroke!);
      const w = style.strokeWidth ?? 1;
      for (let i = 0; i < line.length; i += 4) {
        const x = line[i]!,
          y = line[i + 1]!,
          dx = line[i + 2]! - x,
          dy = line[i + 3]! - y;
        if (dx === 0) ctx.fillRect(x - w / 2, y, w, dy);
        else ctx.fillRect(x, y - w / 2, dx, w);
      }
      return;
    }
    if (stroked) {
      set('strokeStyle', style.stroke!);
      set('lineWidth', style.strokeWidth ?? 1);
      const dashKey = style.lineDash?.join() ?? '';
      if (state.dash !== dashKey) {
        ctx.setLineDash(dashKey ? [...style.lineDash!] : EMPTY_DASH);
        state.dash = dashKey;
      }
    }

    if (node.kind === 'path' && node.points && stroked && !filled) {
      const p = node.points;
      if (p.length >= 4) {
        ctx.beginPath();
        ctx.moveTo(p[0]!, p[1]!);
        for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
        ctx.stroke();
      }
    } else if (line && stroked && !filled) {
      ctx.beginPath();
      for (let i = 0; i < line.length; i += 4) {
        ctx.moveTo(line[i]!, line[i + 1]!);
        ctx.lineTo(line[i + 2]!, line[i + 3]!);
      }
      ctx.stroke();
    } else if (node.kind === 'rect' && !node.radius && filled && !stroked) {
      ctx.fillRect(node.x, node.y, node.width, node.height);
    } else if (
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
          weight: node.fontWeight ?? 400,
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
      if (filled || !stroked) ctx.fillText(node.text, x, y);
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

type Paint = (ctx: CanvasRenderingContext2D, scene: Scene) => void;

interface Surface {
  element: HTMLCanvasElement | SVGSVGElement;
  resize(width: number, height: number, dpr: number): void;
  draw(scene: Scene): void;
  dispose?(): void;
}

export function createCanvasAdapter(options: CanvasAdapterOptions = {}): GraphicsAdapter {
  return createBrowserAdapter(options, (doc, draw) => {
    const element = doc.createElement('canvas');
    const ctx = context2d(element);
    return {
      element,
      resize(width, height, dpr) {
        element.width = px(width, dpr);
        element.height = px(height, dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      },
      draw: (scene) => draw(ctx, scene),
    };
  });
}

/** Both surfaces use identical font metrics, scene hit tests and offscreen raster exports. */
export function createBrowserAdapter(
  options: CanvasAdapterOptions,
  createSurface: (doc: Document, draw: Paint) => Surface,
): GraphicsAdapter {
  let doc = options.document;
  const makeCanvas = () => (doc ?? document).createElement('canvas');
  const createPath = options.createPath ?? makePath;
  let pathCache: WeakMap<SceneNode, Path2D> | undefined;
  const draw: Paint = (ctx, scene) => paint(ctx, scene, createPath, (pathCache ??= new WeakMap()));
  let surface: Surface | null = null;
  let scene: Scene | null = null;
  let dpr = 1;
  let disposed = false;
  let measuringContext: CanvasRenderingContext2D | null = null;

  const measurer = withCache(
    createCanvasMeasurer(() => (measuringContext ??= context2d(makeCanvas()))),
  );

  const live = (): void => {
    if (disposed) throw disposedError();
  };

  const adapter: GraphicsAdapter = {
    measurer,
    mount(container: HTMLElement, init: AdapterInit) {
      live();
      if (surface) fail('invalid-option', 'This adapter is already mounted');
      doc ??= container.ownerDocument ?? document;
      surface = createSurface(doc, draw);
      Object.assign(surface.element.style, {
        display: 'block',
        userSelect: 'none',
        webkitUserSelect: 'none',
        webkitTouchCallout: 'none',
        webkitTapHighlightColor: 'transparent',
      });
      container.appendChild(surface.element);
      adapter.resize(init.width, init.height, init.devicePixelRatio);
    },
    render(next: Scene) {
      live();
      surface?.draw(next);
      scene = next;
    },
    resize(width: number, height: number, nextDpr?: number) {
      live();
      if (!surface) return;
      if (nextDpr !== undefined && nextDpr > 0) dpr = nextDpr;
      surface.element.style.width = `${width}px`;
      surface.element.style.height = `${height}px`;
      surface.resize(width, height, dpr);
      if (scene) surface.draw(scene);
    },
    hitTest: (x, y) => (scene ? hitTest(scene, x, y) : null),
    async toBlob(request: RasterRequest) {
      live();
      const source = request.scene ?? scene;
      if (!source) fail('not-rendered', 'Nothing has been rendered yet');
      const out = makeCanvas();
      out.width = px(source.width, request.scale);
      out.height = px(source.height, request.scale);
      const outCtx = context2d(out);
      outCtx.scale(request.scale, request.scale);
      draw(
        outCtx,
        request.background === undefined ? source : { ...source, background: request.background },
      );
      const mime = `image/${request.format}`;
      // Browsers may silently return PNG when an encoder is unavailable.
      const blob =
        out.toBlob &&
        (await new Promise<Blob | null>((resolve) => out.toBlob(resolve, mime, request.quality)));
      if (blob?.type !== mime) fail('unsupported', `This browser cannot encode ${request.format}`);
      return blob;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      surface?.dispose?.();
      surface?.element.remove();
      surface = scene = measuringContext = null;
      doc = pathCache = undefined;
      measurer.clear();
    },
  };
  return adapter;
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) fail('unsupported', 'Canvas 2D is not available');
  return context;
}
