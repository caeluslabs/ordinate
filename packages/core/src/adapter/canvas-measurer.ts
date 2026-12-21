import type { TextFont, TextMeasurer, CachedMeasurer, TextSize } from '../text/measurer.js';

export const fontToCss = (font: TextFont): string =>
  `${font.weight ?? 400} ${font.size}px ${font.family}`;

/** `measureText` is slow, and layout asks for the same labels repeatedly. */
export function withCache(inner: TextMeasurer, maxEntries = 2000): CachedMeasurer {
  const cache = new Map<string, TextSize>();
  return {
    ...(inner.measureMax && { measureMax: inner.measureMax.bind(inner) }),
    measure(text, font) {
      const key = `${fontToCss(font)}|${text}`;
      const hit = cache.get(key);
      const size = hit ?? inner.measure(text, font);
      if (hit) cache.delete(key);
      else if (cache.size >= maxEntries) cache.delete(cache.keys().next().value!);
      cache.set(key, size);
      return size;
    },
    clear: () => cache.clear(),
  };
}

/** Measures with a 2D context from an offscreen canvas. The context is created lazily. */
export function createCanvasMeasurer(getContext: () => CanvasRenderingContext2D): TextMeasurer {
  const context = (font: TextFont) => {
    const ctx = getContext();
    ctx.font = fontToCss(font);
    ctx.textBaseline = 'alphabetic';
    return ctx;
  };
  return {
    measureMax(labels, font) {
      const ctx = context(font);
      let width = 0;
      for (const text of labels) width = Math.max(width, ctx.measureText(text).width);
      return { width, height: labels.length ? font.size * 1.2 : 0 };
    },
    measure(text, font) {
      const {
        width,
        actualBoundingBoxAscent: ascent,
        actualBoundingBoxDescent: descent,
      } = context(font).measureText(text);
      return {
        width,
        height: font.size * 1.2,
        ...(Number.isFinite(ascent) && { ascent }),
        ...(Number.isFinite(descent) && { descent }),
      };
    },
  };
}
