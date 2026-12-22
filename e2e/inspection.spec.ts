import { expect, test, type Page } from '@playwright/test';

async function openChart(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const card = page.locator('#dense-zoom');
  await card.getByRole('button', { name: 'Expand chart' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const host = card.locator('.stage-layer');
  const region = host.locator('[data-ordinate=brush]');
  await expect(region).toHaveCount(1);
  return { card, host, region };
}

for (const renderer of ['canvas', 'svg']) {
  test(
    renderer + ' crosshair follows the pointer and Shift-brush preserves zoom',
    async ({ page }) => {
      const { card, host, region } = await openChart(page);
      if (renderer === 'svg') await card.getByRole('button', { name: 'Show SVG' }).click();
      const surface = host.locator(':scope > ' + renderer);
      await surface.scrollIntoViewIfNeeded();
      const box = (await surface.boundingBox())!;
      const x = box.x + box.width * 0.35,
        y = box.y + box.height * 0.45;
      const v = host.locator('[data-ordinate=x]'),
        h = host.locator('[data-ordinate=y]');
      await page.mouse.move(x, y);
      await expect(v).toBeVisible();
      await expect(h).toBeVisible();
      // WebKit can expose the previous pointer position until the next frame.
      await expect.poll(async () => Math.abs((await v.boundingBox())!.x - x)).toBeLessThan(2);
      await expect.poll(async () => Math.abs((await h.boundingBox())!.y - y)).toBeLessThan(2);
      await page.keyboard.down('Shift');
      await page.mouse.down();
      await page.mouse.move(x + box.width * 0.25, y + 10, { steps: 4 });
      await expect(region).toBeVisible();
      await expect(v).toBeHidden();
      await page.mouse.up();
      await page.keyboard.up('Shift');
      expect((await region.boundingBox())!.height).toBeGreaterThan(box.height * 0.5);
      await expect(card).toHaveAttribute('data-brushed', /^[1-9]\d+$/);
      await expect(card.locator('.brush-reading')).toContainText('selected');
      await expect(card.locator('.zoom-reading')).toHaveText('Full view');
      await page.keyboard.press('Escape');
      await expect(card).toHaveAttribute('data-brushed', '0');
      await expect(card.locator('.brush-reading')).toBeHidden();
      await expect(region).toBeHidden();
      await expect(page.getByRole('dialog')).toBeVisible();

      await card.getByRole('button', { name: 'Spike 1' }).click();
      const status = card.locator('.zoom-reading');
      await expect(status).toContainText('1,150');
      const before = await status.innerText();
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 60, y, { steps: 4 });
      await page.mouse.up();
      await expect(status).not.toHaveText(before);
      await expect(region).toBeHidden();
    },
  );
}

test('touch brush clamps to plot, rolls back cancellation and removes overlays on replacement', async ({
  page,
}) => {
  const { card, host, region } = await openChart(page);
  await card.getByRole('tab', { name: 'Code', exact: true }).click();
  const code = card.getByLabel('Chart code');
  await code.fill(
    '{type:"scatter",data:[[0,0],[1,1],[2,2]],brush:"xy",axisPointer:"y",tooltip:false,zoom:{pan:false}}',
  );
  await code.press('Control+Enter');
  await expect(card.locator('.code-status')).toContainText('Live preview');
  await expect(host.locator('[data-ordinate=x]')).toHaveCount(0);
  await expect(host).toHaveCSS('touch-action', 'none');
  const touch = async (action: string, x: number, y: number, id = 2) =>
    host.evaluate(
      (el, { action, x, y, id }) => {
        const b = el.getBoundingClientRect();
        el.dispatchEvent(
          new PointerEvent('pointer' + action, {
            bubbles: true,
            pointerId: id,
            pointerType: 'touch',
            isPrimary: id === 2,
            clientX: b.left + b.width * x,
            clientY: b.top + b.height * y,
          }),
        );
      },
      { action, x, y, id },
    );
  await touch('down', 0.35, 0.35);
  await touch('move', 0.7, 0.7);
  await expect(region).toBeVisible();
  await touch('cancel', 0.7, 0.7);
  await expect(region).toBeHidden();
  await expect(card).not.toHaveAttribute('data-brushed', /^[1-9]/);
  await touch('down', 0.35, 0.35);
  await touch('move', 1.2, 1.2);
  await touch('up', 1.2, 1.2);
  await expect(region).toBeVisible();
  expect((await region.boundingBox())!.width).toBeLessThan(
    (await host.boundingBox())!.width * 0.66,
  );
  await expect(card).toHaveAttribute('data-brushed', /^[1-9]/);
  // A second finger switches from the provisional drag to ordinary pinch zoom.
  const revision = await card.getAttribute('data-rendered-revision');
  await touch('down', 0.35, 0.5);
  await touch('down', 0.65, 0.5, 3);
  await touch('move', 0.88, 0.5, 3);
  await touch('up', 0.88, 0.5, 3);
  await touch('up', 0.35, 0.5);
  await expect(card).not.toHaveAttribute('data-rendered-revision', revision!);
  await expect(region).toBeHidden();
  await code.fill('{type:"bar",data:[1,2]}');
  await code.press('Control+Enter');
  await expect(host.locator('[data-ordinate]')).toHaveCount(0);
});
