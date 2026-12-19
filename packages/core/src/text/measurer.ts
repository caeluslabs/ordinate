export interface TextFont {
  readonly family: string;
  readonly size: number;
  readonly weight?: number | string;
}

export interface TextSize {
  readonly width: number;
  readonly height: number;
  /** Distance from the alphabetic baseline to the top of the glyph bounds, when measurable. */
  readonly ascent?: number;
  /** Distance from the alphabetic baseline to the bottom of the glyph bounds, when measurable. */
  readonly descent?: number;
}

/**
 * Layout needs text sizes but must not depend on a DOM. Everything that measures text goes
 * through this one interface: the Canvas adapter supplies a real implementation, headless
 * and server callers inject their own (or use the approximate one).
 */
export interface TextMeasurer {
  /** Batch measurement avoids per-label cache churn on dense axes. */
  measureMax?(labels: readonly string[], font: TextFont): TextSize;
  measure(text: string, font: TextFont): TextSize;
}

export interface CachedMeasurer extends TextMeasurer {
  /** Call after web fonts finish loading: cached widths are stale. Never mutates user options. */
  clear(): void;
}

export const fontToCss = (font: TextFont): string =>
  `${font.weight ?? 400} ${font.size}px ${font.family}`;

/** Deterministic and DOM-free. Good for tests and SSR defaults, not for pixel-exact layout. */
export function createApproximateMeasurer(averageCharWidth = 0.56, lineHeight = 1.2): TextMeasurer {
  return {
    measure: (text, font) => ({
      width: [...text].length * font.size * averageCharWidth,
      height: font.size * lineHeight,
    }),
  };
}

/** `measureText` is slow, and layout asks for the same labels repeatedly. */
export function withCache(inner: TextMeasurer, maxEntries = 2000): CachedMeasurer {
  const cache = new Map<string, TextSize>();
  return {
    ...(inner.measureMax && { measureMax: inner.measureMax.bind(inner) }),
    measure(text, font) {
      const key = `${fontToCss(font)}|${text}`;
      const hit = cache.get(key);
      if (hit) {
        cache.delete(key);
        cache.set(key, hit);
        return hit;
      }
      const size = inner.measure(text, font);
      if (cache.size >= maxEntries) {
        const oldest = cache.keys().next();
        if (!oldest.done) cache.delete(oldest.value);
      }
      cache.set(key, size);
      return size;
    },
    clear: () => cache.clear(),
  };
}

/** Measures with a 2D context from an offscreen canvas. The context is created lazily. */
export function createCanvasMeasurer(getContext: () => CanvasRenderingContext2D): TextMeasurer {
  return {
    measureMax(labels, font) {
      const ctx = getContext();
      ctx.font = fontToCss(font);
      ctx.textBaseline = 'alphabetic';
      let width = 0;
      for (const text of labels) width = Math.max(width, ctx.measureText(text).width);
      return { width, height: labels.length ? font.size * 1.2 : 0 };
    },
    measure(text, font) {
      const ctx = getContext();
      ctx.font = fontToCss(font);
      ctx.textBaseline = 'alphabetic';
      const metrics = ctx.measureText(text);
      const ascent = metrics.actualBoundingBoxAscent;
      const descent = metrics.actualBoundingBoxDescent;
      return {
        width: metrics.width,
        height: font.size * 1.2,
        ...(Number.isFinite(ascent) && { ascent }),
        ...(Number.isFinite(descent) && { descent }),
      };
    },
  };
}
