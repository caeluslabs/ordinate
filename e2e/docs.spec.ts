import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('preview tabs, complete source and install commands', async ({ page }) => {
  await page.goto('/docs.html');
  const demo = page.locator('.demo');
  await expect(demo.locator('canvas')).toBeVisible();
  await demo.getByRole('button', { name: 'Pie' }).click();
  await demo.getByRole('button', { name: 'Code' }).click();
  await expect(demo.locator('code')).toContainText('type: "pie"');
  await demo.getByRole('button', { name: 'Preview' }).click();
  await expect(demo.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'pnpm', exact: true }).click();
  const install = page.locator('.install');
  await expect(install.locator('code')).toHaveText('pnpm add @caelushq/ordinate');
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: (text: string) => {
          document.body.dataset['clipboard'] = text;
        },
      },
    }),
  );
  await install.getByRole('button', { name: 'Copy code' }).click();
  await expect(page.locator('body')).toHaveAttribute(
    'data-clipboard',
    'pnpm add @caelushq/ordinate',
  );
});

test('search navigates to a section and supports browser history', async ({ page }) => {
  await page.goto('/docs.html#charts');
  await expect(page.locator('.crumbs')).toBeInViewport();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('searchbox');
  await expect(search).toBeFocused();
  await search.fill('zzzzzz');
  await expect(page.getByRole('status')).toContainText('No matches');
  await search.fill('linked charts');
  await search.press('ArrowDown');
  await search.press('ArrowUp');
  await search.press('Enter');
  await expect(page).toHaveURL(/#zoom\/linked-charts$/);
  await expect(page.getByRole('heading', { name: 'Linked charts' })).toBeInViewport();
  await page.goBack();
  await expect(page.locator('h1')).toHaveText('Chart types');
  await page
    .locator('.catalog')
    .getByRole('link', { name: /^Hexbin/ })
    .click();
  await page.locator('.demo').getByRole('button', { name: 'Code' }).click();
  await expect(page.locator('.demo code')).not.toContainText('more points');
  await page.getByRole('link', { name: 'Open in playground' }).click();
  await expect(page.getByRole('dialog', { name: 'Hexbin chart' })).toBeVisible();
});

test('every guide link resolves and every chart has a working preview', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/docs.html#charts');
  await expect(page.locator('.catalog a')).toHaveCount(41);
  const routes = await page
    .locator('#pages a, .catalog a')
    .evaluateAll((links) => links.map((a) => a.getAttribute('href')!));
  const links = new Set<string>(),
    targets = new Set<string>();
  for (const route of routes) {
    await page.evaluate((hash) => {
      location.hash = hash;
    }, route);
    await expect(page.locator('h1')).toHaveAttribute('id', route.slice(1));
    if (route.startsWith('#charts/')) {
      await expect(page.locator('.demo canvas')).toBeVisible();
      await expect(page.locator('.demo a')).toHaveAttribute('href', /\?example=.+/);
    }
    const data = await page.locator('article').evaluate((article) => ({
      links: [...article.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')!),
      targets: [...article.querySelectorAll('h1,h2')].map((h) => '#' + h.id),
    }));
    data.links.forEach((href) => links.add(href));
    data.targets.forEach((href) => targets.add(href));
  }
  expect([...links].filter((href) => !targets.has(href))).toEqual([]);
  expect(errors).toEqual([]);
});

test('mobile navigation and dark mode stay usable at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/docs.html');
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  for (const name of ['Chart API', 'Chart options', 'Introduction']) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('dialog').getByRole('link', { name, exact: true }).click();
    await expect(page.locator('h1')).toHaveText(name);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  }
});

test('release switcher pins installation, navigation and search to a published version', async ({
  page,
}) => {
  await page.goto('/docs.html#react');
  const selector = page.getByRole('combobox', { name: 'Documentation version' });
  await expect(selector).toHaveValue('next');
  await selector.selectOption('0.16.0');
  await expect(page.locator('h1')).toHaveText('Ordinate v0.16.0');
  await expect(page.locator('article')).toContainText('polarBar');
  await expect(page.locator('canvas')).toHaveCount(0);
  await page.getByRole('button', { name: 'pnpm', exact: true }).click();
  await expect(page.locator('.install code')).toHaveText('pnpm add @caelushq/ordinate@0.16.0');
  await page.keyboard.press('Control+k');
  const search = page.getByRole('searchbox');
  await search.fill('hexbin');
  await expect(page.getByRole('status')).toContainText('No matches');
  await search.fill('live svg');
  await search.press('Enter');
  await expect(page).toHaveURL(/docs\.html\?version=0\.16\.0#live-svg$/);
  await page.reload();
  await expect(page.locator('h1')).toHaveText('Live SVG');
  await page.goBack();
  await expect(page.locator('h1')).toHaveText('Ordinate v0.16.0');
  await selector.selectOption('0.15.0');
  await expect(page.locator('article')).toContainText('linkCharts');
  await expect(page.locator('article')).not.toContainText('polarBar');
  await selector.selectOption('next');
  await expect(page.locator('.demo canvas')).toBeVisible();
});

test('oldest, latest and unavailable releases on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/docs.html?version=missing');
  await expect(page.locator('h1')).toHaveText('Version unavailable');
  await page.getByRole('link', { name: 'latest release' }).click();
  await expect(page.locator('.install code')).toContainText('npm install @caelushq/ordinate@');
  const select = page.getByRole('combobox');
  await expect(select.locator('option').nth(1)).toContainText('Latest');
  await expect(select).toHaveValue(
    (await select.locator('option').nth(1).getAttribute('value')) as string,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await select.selectOption('0.1.0');
  await expect(page.locator('.install code')).toHaveText('npm install @caelushq/ordinate@0.1.0');
  await page.getByRole('link', { name: 'Read the guide' }).click();
  await expect(page.locator('article code').first()).toContainText('new Chart');
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
