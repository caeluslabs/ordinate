import { OrdinateError } from '../diagnostics/errors.js';
import { hitTest } from '../scene/hit-test.js';
import { arcPath, markerPath, normalizeCornerRadii } from '../scene/to-svg.js';
import type { RectNode, Scene, SceneNode, SceneStyle } from '../scene/types.js';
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

function rectPath(ctx: CanvasRenderingContext2D, node: RectNode): void {
  const { x, y, width: w, height: h } = node;
  const [tl, tr, br, bl] = normalizeCornerRadii(node.radius, w, h);
  ctx.beginPath();
  if (tl === 0 && tr === 0 && br === 0 && bl === 0) {
    ctx.rect(x, y, w, h);
  } else if (typeof ctx.roundRect === 'function') {
    const uniform = tl === tr && tr === br && br === bl;
    ctx.roundRect(x, y, w, h, uniform ? tl : [tl, tr, br, bl]);
  } else {
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + w - tr, y);
    if (tr > 0) ctx.arcTo(x + w, y, x + w, y + tr, tr);
    ctx.lineTo(x + w, y + h - br);
    if (br > 0) ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
    ctx.lineTo(x + bl, y + h);
    if (bl > 0) ctx.arcTo(x, y + h, x, y + h - bl, bl);
    ctx.lineTo(x, y + tl);
    if (tl > 0) ctx.arcTo(x, y, x + tl, y, tl);
    ctx.closePath();
  }
}

function applyStyle(ctx: CanvasRenderingContext2D, style: SceneStyle | undefined, alpha: number) {
  ctx.globalAlpha = alpha;
  if (style?.fill !== undefined) ctx.fillStyle = style.fill;
  if (style?.stroke !== undefined) ctx.strokeStyle = style.stroke;
  ctx.lineWidth = style?.strokeWidth ?? 1;
  ctx.setLineDash(style?.lineDash ? [...style.lineDash] : []);
}

function drawNode(
  ctx: CanvasRenderingContext2D,
  node: SceneNode,
  parentAlpha: number,
  createPath: (d: string) => Path2D,
): void {
  const alpha = parentAlpha * (node.style?.opacity ?? 1);
  if (node.kind === 'group') {
    if (node.clip) {
      const { x, y, width, height } = node.clip;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, width, height);
      ctx.clip();
    }
    for (const child of node.children) drawNode(ctx, child, alpha, createPath);
    if (node.clip) ctx.restore();
    return;
  }
  const filled = node.style?.fill !== undefined;
  const stroked = node.style?.stroke !== undefined;
  ctx.save();
  applyStyle(ctx, node.style, alpha);
  switch (node.kind) {
    case 'rect':
      rectPath(ctx, node);
      if (filled) ctx.fill();
      if (stroked) ctx.stroke();
      break;
    case 'circle':
    case 'path':
    case 'arc': {
      if (node.kind === 'circle' && (!node.shape || node.shape === 'circle')) {
        ctx.beginPath();
        ctx.arc(node.cx, node.cy, node.r, 0, Math.PI * 2);
        if (filled) ctx.fill();
        if (stroked) ctx.stroke();
        break;
      }
      const path = createPath(
        node.kind === 'path' ? node.d : node.kind === 'circle' ? markerPath(node) : arcPath(node),
      );
      if (filled) ctx.fill(path, 'evenodd');
      if (stroked) ctx.stroke(path);
      break;
    }
    case 'text':
      ctx.font = fontToCss({
        family: node.fontFamily ?? 'sans-serif',
        size: node.fontSize ?? 12,
        ...(node.fontWeight !== undefined && { weight: node.fontWeight }),
      });
      ctx.textAlign = ANCHOR[node.anchor ?? 'start'];
      ctx.textBaseline = node.baseline ?? 'alphabetic';
      if (node.rotation !== undefined && Number.isFinite(node.rotation) && node.rotation !== 0) {
        ctx.translate(node.x, node.y);
        ctx.rotate(node.rotation);
        ctx.fillText(node.text, 0, 0);
        if (stroked) ctx.strokeText(node.text, 0, 0);
      } else {
        ctx.fillText(node.text, node.x, node.y);
        if (stroked) ctx.strokeText(node.text, node.x, node.y);
      }
      break;
  }
  ctx.restore();
}

/** Draws a scene onto a 2D context. The caller owns the transform (pixel density, export scale). */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  options: DrawOptions = {},
): void {
  const createPath = options.createPath ?? ((d: string) => new Path2D(d));
  ctx.save();
  ctx.clearRect(0, 0, scene.width, scene.height);
  if (scene.background !== undefined) {
    ctx.fillStyle = scene.background;
    ctx.fillRect(0, 0, scene.width, scene.height);
  }
  drawNode(ctx, scene.root, 1, createPath);
  ctx.restore();
}

export interface CanvasAdapterOptions extends DrawOptions {
  /** Defaults to the global document. Injectable for tests. */
  readonly document?: Document;
}

export function createCanvasAdapter(options: CanvasAdapterOptions = {}): GraphicsAdapter {
  const doc = (): Document => options.document ?? document;
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let scene: Scene | null = null;
  let dpr = 1;
  let disposed = false;
  let measuringContext: CanvasRenderingContext2D | null = null;

  const measurer: CachedMeasurer = withCache(
    createCanvasMeasurer(() => {
      measuringContext ??= context2d(doc().createElement('canvas'));
      return measuringContext;
    }),
  );

  const live = (): void => {
    if (disposed) throw new OrdinateError('disposed', 'The chart has been disposed');
  };

  const draw = (): void => {
    if (ctx && scene) drawScene(ctx, scene, options);
  };

  const adapter: GraphicsAdapter = {
    measurer,
    mount(container: HTMLElement, init: AdapterInit) {
      live();
      if (canvas) throw new OrdinateError('invalid-option', 'This adapter is already mounted');
      dpr = init.devicePixelRatio > 0 ? init.devicePixelRatio : 1;
      canvas = doc().createElement('canvas');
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
      if (nextDpr !== undefined && nextDpr > 0) dpr = nextDpr;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    },
    hitTest: (x, y) => (scene ? hitTest(scene, x, y) : null),
    toBlob(request: RasterRequest) {
      if (disposed)
        return Promise.reject(new OrdinateError('disposed', 'The chart has been disposed'));
      const source = request.scene ?? scene;
      if (!source) {
        return Promise.reject(new OrdinateError('not-rendered', 'Nothing has been rendered yet'));
      }
      const out = doc().createElement('canvas');
      out.width = Math.max(1, Math.round(source.width * request.scale));
      out.height = Math.max(1, Math.round(source.height * request.scale));
      const outCtx = context2d(out);
      outCtx.scale(request.scale, request.scale);
      drawScene(
        outCtx,
        request.background === undefined ? source : { ...source, background: request.background },
        options,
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
      canvas = null;
      ctx = null;
      scene = null;
      measuringContext = null;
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
