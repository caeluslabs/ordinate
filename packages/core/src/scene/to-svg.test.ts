import { describe, expect, it } from 'vitest';
import { arcPath, toSvg } from './to-svg.js';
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
