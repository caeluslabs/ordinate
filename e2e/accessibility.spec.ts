import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';

declare global {
  interface Window {
    axe: typeof axe;
  }
}

async function audit(page: Page) {
  await page.addScriptTag({ content: axe.source });
  const { violations, incomplete, passes } = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return {
      passes: result.passes.map((r) => r.id),
      incomplete: result.incomplete.map(({ id, nodes }) => ({
        id,
        nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
      })),
      violations: result.violations.map(({ id, nodes }) => ({
        id,
        count: nodes.length,
        first: nodes[0]?.target,
        why: nodes[0]?.failureSummary,
      })),
    };
  });
  await test.info().attach('axe-results', {
    body: JSON.stringify({ violations, incomplete, passes }),
    contentType: 'application/json',
  });
  expect(passes).toContain('button-name');
  expect(violations).toEqual([]);
}

for (const view of [
  'gallery',
  'editor',
  'display',
  'palette',
  'code',
  'react',
  'react-dark',
  'narrow',
  'react-narrow',
  'svg',
]) {
  test('accessibility ' + view, async ({ page, browserName }) => {
    if (view.endsWith('narrow')) await page.setViewportSize({ width: 320, height: 700 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(view.startsWith('react') ? '/react.html' : '/');
    await expect(page.locator('canvas').first()).toBeAttached();
    if (['editor', 'display', 'palette', 'code'].includes(view)) {
      await page
        .locator('#grouped-bars [data-action=' + (view === 'code' ? 'code' : 'expand') + ']')
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      if (view === 'display' || view === 'palette')
        await page.locator('#grouped-bars [data-tab=' + view + ']').click();
    }
    if (view === 'svg') {
      await page.locator('[data-mode=svg]').click();
      await expect(page.locator('#grouped-bars .stage-layer svg')).toBeVisible();
    }
    if (view.startsWith('react')) {
      if (view === 'react-dark') await page.getByRole('button', { name: 'Dark theme' }).click();
      else await page.getByRole('button', { name: 'SSR SVG only' }).click();
      await page.locator('#demo-hook summary').click();
      await expect(page.locator('#demo-hook table')).toBeVisible();
    }
    await audit(page);
    if (view === 'code' && browserName === 'chromium') {
      await page.emulateMedia({ forcedColors: 'active' });
      const source = page.locator('#grouped-bars').getByLabel('Chart code');
      await source.focus();
      await expect(page.locator('#grouped-bars .code-area')).toHaveCSS('outline-style', 'solid');
      // Keep the editable text opaque over the decorative syntax highlighting.
      const style = await source.evaluate((el) => {
        const { color, backgroundColor } = getComputedStyle(el);
        return { color, backgroundColor };
      });
      expect(style.color).not.toBe(style.backgroundColor);
      expect(style.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    }
    if (view.endsWith('narrow')) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
    }
  });
}

test('skip navigation, opt out of slash, operate chart from keyboard and return focus', async ({
  page,
  browserName,
}) => {
  await page.goto('/');
  // macOS WebKit uses Option+Tab for links with default keyboard settings.
  const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
  await page.keyboard.press(tab);
  await expect(page.getByRole('link', { name: 'Skip to charts' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  const help = page.locator('#shortcuts');
  await help.click();
  await page.getByLabel('Enable / to search').uncheck();
  await page.keyboard.press('Escape');
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox')).not.toBeFocused();
  const card = page.locator('#line-area');
  const trigger = card.getByRole('button', { name: 'Expand chart' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const chart = card.locator('.stage-layer').first();
  await expect(chart).toHaveAttribute('role', 'group');
  await chart.focus();
  await page.keyboard.press('End');
  const live = chart.locator('[aria-live=polite]');
  await expect(live).toHaveText(/\(\d+ of \d+\)/);
  await page.keyboard.press('Home');
  await expect(live).toHaveText(/\(1 of /);
  await page.keyboard.press(tab);
  await expect(chart).not.toBeFocused();
  await expect(live).toHaveText('');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('dismiss hover without moving the pointer or focusing the chart', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('#basic-line');
  await card.locator('canvas').hover();
  const tip = card.locator('.stage-layer [aria-hidden="true"]').filter({ hasText: /\d/ }).first();
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('zoom and pan without dragging using keyboard and buttons', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('#dense-zoom');
  await card.getByRole('button', { name: 'Expand chart' }).click();
  const status = card.locator('.zoom-reading');
  await card.getByRole('button', { name: 'Zoom in' }).click();
  await expect(status).toHaveText(/^X:/);
  const zoomed = await status.innerText();
  await card.getByRole('button', { name: 'Pan left' }).click();
  await expect(status).not.toHaveText(zoomed);
  await card.getByRole('button', { name: 'Reset zoom' }).click();
  await expect(status).toHaveText('Full view');
  const host = card.locator('.stage-layer').first();
  await host.press('=');
  await expect(status).toHaveText(/^X:/);
  const before = await status.innerText();
  await host.press('Shift+ArrowRight');
  await expect(status).not.toHaveText(before);
  await host.press('0');
  await expect(status).toHaveText('Full view');
});
