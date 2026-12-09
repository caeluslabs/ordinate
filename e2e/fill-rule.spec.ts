import { expect, test } from '@playwright/test';
import { arcPath, toSvg } from '../packages/core/src/scene/to-svg.js';
import type { ArcNode, Scene } from '../packages/core/src/scene/types.js';

test('matches Canvas and SVG filled regions for nested paths and donut holes (#49)', async ({
  page,
}) => {
  const nested = 'M 5 5 L 75 5 L 75 75 L 5 75 Z M 25 25 L 55 25 L 55 55 L 25 55 Z';
  const donut: ArcNode = {
    kind: 'arc',
    cx: 120,
    cy: 40,
    innerRadius: 15,
    outerRadius: 30,
    startAngle: 0,
    endAngle: Math.PI * 2,
    style: { fill: '#ff0000' },
  };
  const scene: Scene = {
    width: 160,
    height: 80,
    background: '#ffffff',
    root: {
      kind: 'group',
      children: [{ kind: 'path', d: nested, style: { fill: '#ff0000' } }, donut],
    },
  };

  const pixels = await page.evaluate(
    async ({ svg, paths }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 80;
      const ctx = canvas.getContext('2d')!;
      const sample = () =>
        [
          [10, 10],
          [40, 40],
          [120, 15],
          [120, 40],
          [80, 40],
        ].map(([x, y]) => Array.from(ctx.getImageData(x!, y!, 1, 1).data));

      // The adapter unit test checks that drawScene actually uses this Canvas fill rule.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#ff0000';
      for (const path of paths) ctx.fill(new Path2D(path), 'evenodd');
      const canvasPixels = sample();

      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        return { canvas: canvasPixels, svg: sample() };
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    { svg: toSvg(scene), paths: [nested, arcPath(donut)] },
  );

  expect(pixels.canvas).toEqual([
    [255, 0, 0, 255],
    [255, 255, 255, 255],
    [255, 0, 0, 255],
    [255, 255, 255, 255],
    [255, 255, 255, 255],
  ]);
  expect(pixels.svg).toEqual(pixels.canvas);
});
