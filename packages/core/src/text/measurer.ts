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
 * through this one interface: the browser adapters supply real font metrics, headless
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

/** Deterministic and DOM-free. Good for tests and SSR defaults, not for pixel-exact layout. */
export function createApproximateMeasurer(averageCharWidth = 0.56, lineHeight = 1.2): TextMeasurer {
  return {
    measure: (text, font) => ({
      width: [...text].length * font.size * averageCharWidth,
      height: font.size * lineHeight,
    }),
  };
}

/** Ellipsizes `text` to fit within `maxWidth` using `measurer`; returns `text` unchanged when it fits. */
export function truncateLabel(
  text: string,
  maxWidth: number,
  font: TextFont,
  measurer: TextMeasurer,
): string {
  if (maxWidth <= 0) return '';
  if (measurer.measure(text, font).width <= maxWidth) return text;
  // The prefix can be much wider than the average glyph in a proportional font.
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length - 1;
  let result = '';
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = chars.slice(0, mid).join('').trimEnd() + '…';
    if (measurer.measure(candidate, font).width <= maxWidth) {
      result = candidate;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return result;
}
