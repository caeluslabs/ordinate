import { describe, expect, it } from 'vitest';
import { arcPath, normalizeCornerRadii, roundedRectPath, toSvg } from './to-svg.js';
import type { Scene } from './types.js';

const scene: Scene = {
  width: 200,
  height: 100,
  background: '#fff',
  root: {
    kind: 'group',
    children: [
      {
        kind: 'rect',
        x: 10,
        y: 20.12345,
        width: 30,
        height: 40,
        radius: 4,
        style: { fill: '#3366cc' },
      },
      { kind: 'circle', cx: 80, cy: 50, r: 5, style: { fill: 'red', opacity: 0.5 } },
      {
        kind: 'path',
        d: 'M 0 0 L 10 10',
        style: { stroke: '#000', strokeWidth: 2, lineDash: [4, 2] },
      },
      { kind: 'text', x: 5, y: 95, text: 'Q1 <draft> & "final"', anchor: 'start', fontSize: 12 },
    ],
  },
};

describe('toSvg', () => {
  it('replays every node kind as vector markup', () => {
    const svg = toSvg(scene);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"');
    expect(svg).toContain('<rect width="200" height="100" fill="#fff"/>');
    expect(svg).toContain('<rect x="10" y="20.123" width="30" height="40" rx="4" fill="#3366cc"/>');
    expect(svg).toContain('<circle cx="80" cy="50" r="5" fill="red" opacity="0.5"/>');
    expect(svg).toContain('stroke-dasharray="4 2"');
  });

  it('escapes text content', () => {
    expect(toSvg(scene)).toContain('Q1 &lt;draft&gt; &amp; &quot;final&quot;');
  });

  it('is deterministic', () => {
    expect(toSvg(scene)).toBe(toSvg(scene));
  });

  it('maps middle text baseline to central for Canvas 2D parity', () => {
    const svg = toSvg({
      width: 100,
      height: 50,
      root: {
        kind: 'group',
        children: [{ kind: 'text', x: 10, y: 25, text: 'Mid', baseline: 'middle' }],
      },
    });
    expect(svg).toContain('dominant-baseline="central"');
  });

  it('emits path data for per-corner rounded rects and rotates text around (x, y)', () => {
    const svg = toSvg({
      width: 100,
      height: 100,
      root: {
        kind: 'group',
        children: [
          {
            kind: 'rect',
            x: 10,
            y: 20,
            width: 20,
            height: 40,
            radius: [4, 4, 0, 0],
            style: { fill: '#6366f1' },
          },
          {
            kind: 'rect',
            x: 0,
            y: 0,
            width: 20,
            height: 4,
            radius: 10,
            style: { fill: '#000' },
          },
          {
            kind: 'text',
            x: 12,
            y: 50,
            text: 'Revenue',
            anchor: 'middle',
            baseline: 'alphabetic',
            rotation: -Math.PI / 2,
          },
        ],
      },
    });
    expect(svg).toContain(
      '<path d="M 14 20 L 26 20 A 4 4 0 0 1 30 24 L 30 60 L 10 60 L 10 24 A 4 4 0 0 1 14 20 Z" fill="#6366f1"/>',
    );
    // Uniform radius clamps to half of shortest side on <rect>
    expect(svg).toContain('<rect x="0" y="0" width="20" height="4" rx="2" fill="#000"/>');
    expect(svg).toContain('transform="rotate(-90 12 50)"');
  });
});

describe('normalizeCornerRadii & roundedRectPath', () => {
  it('scales overlapping adjacent radii proportionally and handles short/narrow bars', () => {
    expect(normalizeCornerRadii([4, 4, 0, 0], 20, 3)).toEqual([3, 3, 0, 0]);
    expect(normalizeCornerRadii([6, 6, 0, 0], 8, 20)).toEqual([4, 4, 0, 0]);
    expect(normalizeCornerRadii([-2, Number.NaN, 4, 0], 20, 20)).toEqual([0, 0, 4, 0]);
    expect(normalizeCornerRadii([4, 4, 0, 0], 20, 0)).toEqual([0, 0, 0, 0]);
    // Pill top (tl + tr === width) omits degenerate zero-length top line segment
    expect(
      roundedRectPath({ kind: 'rect', x: 10, y: 0, width: 8, height: 20, radius: [6, 6, 0, 0] }),
    ).toBe('M 14 0 A 4 4 0 0 1 18 4 L 18 20 L 10 20 L 10 4 A 4 4 0 0 1 14 0 Z');
  });
});

describe('arcPath', () => {
  const base = { kind: 'arc', cx: 50, cy: 50, innerRadius: 0, outerRadius: 40 } as const;

  it('draws a quarter slice clockwise from 12 o’clock', () => {
    const d = arcPath({ ...base, startAngle: 0, endAngle: Math.PI / 2 });
    expect(d).toBe('M 50 10 A 40 40 0 0 1 90 50 L 50 50 Z');
  });

  it('uses the large-arc flag past 180 degrees', () => {
    const d = arcPath({ ...base, startAngle: 0, endAngle: Math.PI * 1.5 });
    expect(d).toContain('A 40 40 0 1 1');
  });

  it('draws a donut segment with an inner arc', () => {
    const d = arcPath({ ...base, innerRadius: 20, startAngle: 0, endAngle: Math.PI / 2 });
    expect(d).toContain('A 20 20 0 0 0');
  });

  it('closes a full circle', () => {
    const d = arcPath({ ...base, startAngle: 0, endAngle: Math.PI * 2 });
    expect(d.match(/A /g)).toHaveLength(2);
  });
});

it('escapes font weight attribute values', () => {
  const svg = toSvg({
    ...scene,
    root: {
      kind: 'group',
      children: [{ kind: 'text', x: 1, y: 1, text: 'x', fontWeight: 'bold" extra="value' }],
    },
  });
  expect(svg).toContain('font-weight="bold&quot; extra=&quot;value"');
});
