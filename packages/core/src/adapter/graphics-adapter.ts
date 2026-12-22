import type { Scene } from '../scene/types.js';
import type { HitResult } from '../scene/hit-test.js';
import type { TextMeasurer } from '../text/measurer.js';

export interface AdapterInit {
  readonly renderer: 'canvas' | 'svg' | 'webgl';
  readonly width: number;
  readonly height: number;
  readonly devicePixelRatio: number;
}

export interface RasterRequest {
  readonly format: 'png' | 'jpeg' | 'webp';
  readonly scale: number;
  readonly background?: string;
  readonly quality?: number;
  /** Optional target scene override so exports during animation never rasterize a mid-frame. */
  readonly scene?: Scene;
}

/**
 * The only place that knows what actually draws pixels. Everything above this line works on
 * `Scene` values and is testable without a DOM.
 *
 * Animation is NOT an adapter concern: the reconciler/animator above produces an interpolated
 * Scene per frame and the adapter just draws it. That keeps animation semantics ours and
 * makes every adapter (Canvas, SVG, a future ZRender or WebGL one) interchangeable.
 */
export interface GraphicsAdapter {
  /** Text sizes for layout, backed by this adapter's real font rendering. */
  readonly measurer: TextMeasurer;
  mount(container: HTMLElement, init: AdapterInit): void;
  /** Draw the committed scene. Synchronous; scheduling is the caller's job. */
  render(scene: Scene): void;
  resize(width: number, height: number, devicePixelRatio?: number): void;
  hitTest(x: number, y: number): HitResult | null;
  /** Rasterize the committed final scene. Rejects rather than returning a different format. */
  toBlob(request: RasterRequest): Promise<Blob>;
  dispose(): void;
}
