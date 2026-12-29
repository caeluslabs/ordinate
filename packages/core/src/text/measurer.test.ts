import { describe, expect, it } from 'vitest';
import { createApproximateMeasurer, truncateLabel, type TextMeasurer } from './measurer.js';
import { createCanvasMeasurer, fontToCss, withCache } from '../adapter/canvas-measurer.js';

const font = { family: 'Inter, sans-serif', size: 10 };

describe('text measurers', () => {
  it('formats a CSS font string with a default weight', () => {
    expect(fontToCss(font)).toBe('400 10px Inter, sans-serif');
    expect(fontToCss({ ...font, weight: 600 })).toBe('600 10px Inter, sans-serif');
  });

  it('approximates deterministically', () => {
    const measurer = createApproximateMeasurer();
    expect(measurer.measure('abcd', font)).toEqual({ width: 22.400000000000002, height: 12 });
    expect(measurer.measure('abcd', font)).toEqual(measurer.measure('abcd', font));
  });

  it('measures the visible prefix and ellipsis without splitting a code point', () => {
    const proportional: TextMeasurer = {
      measure: (text) => ({
        width: Array.from(text).reduce((w, c) => w + (c === 'i' ? 1 : 8), 0),
        height: 12,
      }),
    };
    const text = 'W🌐WWiiiiiiiiii';
    expect(truncateLabel(text, 24, font, proportional)).toBe('W🌐…');
    expect(truncateLabel(text, 42, font, proportional)).toBe(text);
    expect(truncateLabel(text, 8, font, proportional)).toBe('…');
    expect(truncateLabel(text, 7, font, proportional)).toBe('');
    expect(truncateLabel(text, 0, font, proportional)).toBe('');
  });

  it('caches by font and text, evicts the oldest, and can be cleared', () => {
    let calls = 0;
    const inner: TextMeasurer = {
      measure: (text) => {
        calls++;
        return { width: text.length, height: 1 };
      },
    };
    const cached = withCache(inner, 2);
    cached.measure('a', font);
    cached.measure('a', font);
    expect(calls).toBe(1);
    cached.measure('b', font);
    cached.measure('c', font); // evicts 'a'
    cached.measure('a', font);
    expect(calls).toBe(4);
    cached.clear();
    cached.measure('a', font);
    expect(calls).toBe(5);
  });

  it('measures through a canvas context and sets the font first', () => {
    const seen: string[] = [];
    const ctx = {
      set font(value: string) {
        seen.push(value);
      },
      measureText: (text: string) => ({ width: text.length * 7 }),
    } as unknown as CanvasRenderingContext2D;
    const measurer = createCanvasMeasurer(() => ctx);
    expect(measurer.measure('hello', font)).toEqual({ width: 35, height: 12 });
    expect(seen).toEqual(['400 10px Inter, sans-serif']);
    expect(ctx.textBaseline).toBe('alphabetic');
  });

  it('measures all dense labels with one context setup and retains cached labels', () => {
    let calls = 0;
    const ctx = {
      measureText: (text: string) => ({ width: text.length * 7 }),
    } as unknown as CanvasRenderingContext2D;
    const measurer = withCache(
      createCanvasMeasurer(() => {
        calls++;
        return ctx;
      }),
      1,
    );
    measurer.measure('cached', font);
    const labels = Array.from({ length: 3000 }, (_, i) => (i === 2073 ? 'widest' : 'i'));
    expect(measurer.measureMax!(labels, font)).toEqual({ width: 42, height: 12 });
    measurer.measure('cached', font);
    expect(calls).toBe(2);
  });

  it('exposes finite ascent and descent when provided by measureText', () => {
    const ctx = {
      font: '',
      textBaseline: 'middle',
      measureText: () => ({
        width: 14,
        actualBoundingBoxAscent: 7.2,
        actualBoundingBoxDescent: 1.8,
      }),
    } as unknown as CanvasRenderingContext2D;
    const measurer = createCanvasMeasurer(() => ctx);
    expect(measurer.measure('Hg', font)).toEqual({
      width: 14,
      height: 12,
      ascent: 7.2,
      descent: 1.8,
    });
    expect(ctx.textBaseline).toBe('alphabetic');
  });
});
