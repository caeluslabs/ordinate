import { expect, test } from '@playwright/test';

test.describe('React & SSR playground (/react.html)', () => {
  test('renders all 4 interactive demos under StrictMode with zero errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/react.html');
    await expect(page.locator('#demo-declarative canvas')).toBeVisible();
    await expect(page.locator('#demo-stream canvas')).toBeVisible();
    await expect(page.locator('#demo-ssr canvas')).toBeVisible();
    await expect(page.locator('#demo-hook canvas')).toBeVisible();

    // 1. Declarative chart type and theme toggles
    const decl = page.locator('#demo-declarative');
    await decl.getByRole('button', { name: 'pie' }).click();
    await decl.getByRole('button', { name: 'Dark theme' }).click();
    await expect(decl).toHaveClass(/dark/);
    await expect(decl.locator('.react-log')).toContainText('rendered rev=');

    // 2. Imperative ref streaming burst, zoom preset, reset, and SVG export
    const stream = page.locator('#demo-stream');
    await stream.getByRole('button', { name: 'Burst +25' }).click();
    await expect(stream).toContainText('Points sent: 55');
    await stream.getByRole('button', { name: 'Last 30' }).click();
    await expect(stream).toContainText('Zoom: 24–54');
    await stream.getByRole('button', { name: 'Reset zoom' }).click();
    await expect(stream).toContainText('Zoom: full');
    await stream.getByRole('button', { name: 'Export SVG' }).click();
    await expect(stream).toContainText('SVG export:');

    // 3. SSR SVG preview & live Canvas hydration remount
    const ssr = page.locator('#demo-ssr');
    await ssr.getByRole('button', { name: 'SSR SVG only' }).click();
    await expect(ssr.locator('[data-testid="ssr-preview"] > svg')).toBeVisible();
    await ssr.getByRole('button', { name: 'Hydrated Canvas' }).click();
    await expect(ssr.locator('canvas')).toBeVisible();
    await ssr.getByRole('button', { name: 'Remount' }).click();
    await expect(ssr.locator('canvas')).toBeVisible();

    // 4. useChart hook + conditional line color threshold slider
    const hook = page.locator('#demo-hook');
    const slider = hook.getByRole('slider');
    await slider.fill('55');
    await expect(hook).toContainText('55 ms');
    await expect(hook).toContainText('Points in Alert: 5');
    await hook.locator('summary').click();
    await expect(hook.getByRole('cell', { name: 'Alert', exact: true })).toHaveCount(5);
    await slider.fill('95');
    await expect(hook.getByRole('cell', { name: 'Alert', exact: true })).toHaveCount(0);
    await hook.getByRole('button', { name: 'Smooth' }).click();
    await hook.getByRole('button', { name: 'Area' }).click();

    expect(errors).toEqual([]);
  });
});
