import { expect, test } from '@playwright/test';
import { hitTest } from '../packages/core/src/scene/hit-test.js';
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
  const rounded: ArcNode = {
    ...donut,
    cx: 165,
    cy: 60,
    innerRadius: 20,
    outerRadius: 55,
    cornerRadius: 14,
    endAngle: Math.PI / 2,
    ref: { seriesId: 'rounded', dataIndex: 0 },
  };
  const probes = [
    [166, 6],
    [166, 38],
    [166, 25],
    [218, 58],
    [186, 58],
    [200, 58],
  ];
  const scene: Scene = {
    width: 230,
    height: 80,
    background: '#ffffff',
    root: {
      kind: 'group',
      children: [{ kind: 'path', d: nested, style: { fill: '#ff0000' } }, donut, rounded],
    },
  };

  const pixels = await page.evaluate(
    async ({ svg, paths, probes }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 230;
      canvas.height = 80;
      const ctx = canvas.getContext('2d')!;
      const sample = () =>
        [[10, 10], [40, 40], [120, 15], [120, 40], [80, 40], ...probes].map(([x, y]) =>
          Array.from(ctx.getImageData(x!, y!, 1, 1).data),
        );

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
    { svg: toSvg(scene), paths: [nested, arcPath(donut), arcPath(rounded)], probes },
  );

  expect(pixels.canvas).toEqual([
    [255, 0, 0, 255],
    [255, 255, 255, 255],
    [255, 0, 0, 255],
    [255, 255, 255, 255],
    [255, 255, 255, 255],
    // The cutouts are blank on both rims, with a solid side between them.
    [255, 255, 255, 255],
    [255, 255, 255, 255],
    [255, 0, 0, 255],
    [255, 255, 255, 255],
    [255, 255, 255, 255],
    [255, 0, 0, 255],
  ]);
  const hits = probes.map(([x, y]) => !!hitTest(scene, x! + 0.5, y! + 0.5));
  expect(hits).toEqual(pixels.canvas.slice(5).map((pixel) => pixel[1] === 0));
  expect(pixels.svg).toEqual(pixels.canvas);
});
