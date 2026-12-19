import { expect, test } from '@playwright/test';

test.describe('Mobile and touch interactions', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('shows touch tooltip on tap, keeps it after synthetic pointerleave, clamps inside viewport, and dismisses outside', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    const card = page.locator('#basic-line');
    await card.scrollIntoViewIfNeeded();
    await expect(card).toHaveAttribute('data-rendered-revision', /\d+/);

    const canvas = card.locator('canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    // Tap inside the plot area
    const tapX = box!.x + box!.width * 0.55;
    const tapY = box!.y + box!.height * 0.5;
    await page.touchscreen.tap(tapX, tapY);

    // Tooltip becomes visible and remains visible after touch lift (synthetic pointerleave)
    const tip = card.locator('.stage-layer [aria-hidden="true"]').filter({ hasText: /\d/ }).first();
    await expect(tip).toBeVisible();
    const tipBox = await tip.boundingBox();
    expect(tipBox).not.toBeNull();
    expect(tipBox!.x).toBeGreaterThanOrEqual(box!.x - 1);
    expect(tipBox!.x + tipBox!.width).toBeLessThanOrEqual(box!.x + box!.width + 1);

    // Tap outside the chart container dismisses the pinned touch tooltip
    await page.touchscreen.tap(10, 10);
    await expect(tip).toBeHidden();

    // Zoomed chart responds to programmatic setZoom and double-tap reset cleanly
    const zoomCard = page.locator('#dense-zoom');
    await zoomCard.scrollIntoViewIfNeeded();
    await expect(zoomCard).toHaveAttribute('data-rendered-revision', /\d+/);
    await zoomCard.getByRole('button', { name: 'Expand chart' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await zoomCard.getByRole('button', { name: 'Spike 1' }).click();
    await expect(zoomCard.locator('.zoom-reading')).not.toContainText('Full view');

    const zCanvas = zoomCard.locator('canvas');
    const zBox = await zCanvas.boundingBox();
    expect(zBox).not.toBeNull();
    await page.touchscreen.tap(zBox!.x + zBox!.width * 0.5, zBox!.y + zBox!.height * 0.5);
    await page.touchscreen.tap(zBox!.x + zBox!.width * 0.5, zBox!.y + zBox!.height * 0.5);
    await expect(zoomCard.locator('.zoom-reading')).toContainText('Full view');

    expect(errors).toEqual([]);
  });
});
