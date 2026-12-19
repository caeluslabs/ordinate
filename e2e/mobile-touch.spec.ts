import { expect, test, type Page } from '@playwright/test';

test.describe('Mobile and touch interactions', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: async ({ browserName }, use) => use(browserName !== 'firefox'),
  });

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

    expect(errors).toEqual([]);
  });

  async function openZoom(page: Page) {
    await page.goto('/');
    const zoomCard = page.locator('#dense-zoom');
    await zoomCard.scrollIntoViewIfNeeded();
    await expect(zoomCard).toHaveAttribute('data-rendered-revision', /\d+/);
    await zoomCard.getByRole('button', { name: 'Expand chart' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    return zoomCard;
  }

  test('resets the preset viewport on a double tap', async ({ page }) => {
    const zoomCard = await openZoom(page);
    await zoomCard.getByRole('button', { name: 'Spike 1' }).click();
    await expect(zoomCard.locator('.zoom-reading')).not.toContainText('Full view');

    const zCanvas = zoomCard.locator('canvas');
    const zBox = await zCanvas.boundingBox();
    expect(zBox).not.toBeNull();
    await page.touchscreen.tap(zBox!.x + zBox!.width * 0.5, zBox!.y + zBox!.height * 0.5);
    await page.touchscreen.tap(zBox!.x + zBox!.width * 0.5, zBox!.y + zBox!.height * 0.5);
    await expect(zoomCard.locator('.zoom-reading')).toContainText('Full view');
  });

  // Playwright's touchscreen exposes tap only. Feed the same multi-pointer trace
  // through the browser's event path and wait for coalesced chart commits.
  type Step = ['down' | 'move' | 'up' | 'cancel' | 'click', number, number, number?];
  async function gesture(page: Page, ...steps: Step[]) {
    return page.locator('#dense-zoom canvas').evaluate(async (canvas, steps) => {
      const box = canvas.getBoundingClientRect();
      let clicks = 0;
      const track = () => clicks++;
      canvas.addEventListener('click', track);
      for (const [action, id, x, y = 0.5] of steps) {
        canvas.dispatchEvent(
          new PointerEvent(action === 'click' ? 'click' : 'pointer' + action, {
            bubbles: true,
            cancelable: true,
            pointerType: 'touch',
            pointerId: id,
            isPrimary: id === 1,
            clientX: box.left + x * box.width,
            clientY: box.top + y * box.height,
          }),
        );
      }
      canvas.removeEventListener('click', track);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return clicks;
    }, steps);
  }
  test('pinches, ignores a third finger and the remaining finger, pans, and suppresses the drag click', async ({
    page,
  }) => {
    const card = await openZoom(page);
    const reading = card.locator('.zoom-reading');
    await gesture(page, ['down', 1, 0.4], ['down', 2, 0.6], ['move', 1, 0.25], ['move', 2, 0.75]);
    await expect(reading).toHaveText(/^X:/);
    const pinched = await reading.innerText();
    const [min, max] = pinched
      .replaceAll(',', '')
      .match(/[\d.]+/g)!
      .map(Number);
    expect(max! - min!).toBeLessThan(3000);
    await gesture(
      page,
      ['down', 3, 0.45],
      ['move', 3, 0.65],
      ['up', 3, 0.65],
      ['up', 2, 0.75],
      ['move', 1, 0.55],
      ['up', 1, 0.55],
    );
    await expect(reading).toHaveText(pinched);
    expect(
      await gesture(page, ['down', 1, 0.6], ['move', 1, 0.42], ['up', 1, 0.42], ['click', 1, 0.42]),
    ).toBe(0);
    await expect(reading).not.toHaveText(pinched);
    await expect(reading).not.toHaveText('Full view');
  });
  test('leaves vertical scroll and tap jitter alone, recovers after pointer cancellation', async ({
    page,
  }) => {
    const card = await openZoom(page);
    await card.getByRole('button', { name: 'Spike 1' }).click();
    const reading = card.locator('.zoom-reading');
    await expect(reading).toHaveText(/^X:/);
    const start = await reading.innerText();
    await expect(card.locator('.stage-layer').first()).toHaveCSS('touch-action', 'pan-y');
    await gesture(
      page,
      ['down', 1, 0.5],
      ['move', 1, 0.51],
      ['move', 1, 0.51, 0.75],
      ['cancel', 1, 0.51, 0.75],
      ['move', 1, 0.8],
    );
    await expect(reading).toHaveText(start);
    await gesture(page, ['down', 1, 0.6], ['move', 1, 0.4], ['up', 1, 0.4]);
    await expect(reading).not.toHaveText(start);
    await expect(reading).not.toHaveText('Full view');
  });

  test('pinches with native multi-touch input in Chromium', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Multi-touch input injection requires CDP.');
    const card = await openZoom(page);
    const box = (await card.locator('canvas').boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const fingers = (spread: number) =>
      [-1, 1].map((direction, id) => ({
        id,
        x: box.x + box.width * (0.5 + direction * spread),
        y: box.y + box.height * 0.5,
      }));
    try {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: fingers(0.1),
      });
      for (const spread of [0.14, 0.18, 0.22, 0.26])
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: fingers(spread),
        });
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(card.locator('.zoom-reading')).toHaveText(/^X:/);
      await expect(card).not.toHaveAttribute('data-click', /.+/);
    } finally {
      await session.detach();
    }
  });
});
