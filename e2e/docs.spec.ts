import { test, expect } from '@playwright/test';
import releases from '../docs/releases/index.json';
import { majorVersions } from '../apps/playground/src/docs/versions.js';

const stable = releases.find(({ version }) => !version.includes('-'))!.version;

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('canonical URLs use the public domain and React examples stay on the preview host', async ({
  page,
}) => {
  for (const route of [
    '/',
    '/react.html',
    '/docs/',
    '/docs/react/',
    '/docs/v/1.0.0/react/',
    `/docs/v/${stable}/react/`,
  ]) {
    await page.goto(route);
    const canonical = route === '/react.html' ? '/react' : route;
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://ordinate.js.org' + canonical,
    );
    if (route.endsWith('/react/')) {
      await expect(
        page.locator('main').getByRole('link', { name: 'React playground', exact: true }),
      ).toHaveAttribute('href', '/react.html');
    }
  }
});

test('preview tabs, complete source and install commands', async ({ page }) => {
  await page.goto('/docs/');
  const demo = page.locator('.demo');
  await expect(demo.locator('canvas')).toBeVisible();
  await demo.getByRole('button', { name: 'Pie' }).click();
  await demo.getByRole('button', { name: 'Code' }).click();
  await expect(demo.locator('code')).toContainText('type: "pie"');
  await demo.getByRole('button', { name: 'Preview' }).click();
  await expect(demo.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'pnpm', exact: true }).click();
  const install = page.locator('.install .snippet');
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
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64' }),
  );
  await page.goto('/docs.html#charts');
  await expect(page.locator('.crumbs')).toBeInViewport();
  const trigger = page.getByRole('button', { name: 'Search documentation', exact: true });
  await expect(trigger.locator('kbd')).toHaveText('Ctrl K');
  await expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Meta+k Control+k');
  await page.keyboard.press('Control+k');
  const search = page.getByRole('searchbox');
  await expect(search).toBeFocused();
  await search.fill('zzzzzz');
  await expect(page.getByRole('status')).toContainText('No matches');
  await search.fill('linked charts');
  await search.press('ArrowDown');
  await search.press('ArrowUp');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/docs\/zoom\/#linked-charts$/);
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
  test.setTimeout(120000);
  const charts = await page
    .locator('.catalog a')
    .evaluateAll((links) => links.map((a) => a.getAttribute('href')!));
  await expect(page.locator('#pages .mini')).toHaveCount(charts.length);
  await page.goto('/docs/');
  const guides = await page
    .locator('#pages a[href^="/docs/"]')
    .evaluateAll((links) => links.map((a) => a.getAttribute('href')!));
  const routes = [...guides, ...charts];
  expect(new Set(routes).size).toBe(61);
  const links = new Set<string>();
  const targets = new Set<string>();
  for (const route of routes) {
    const response = await page.goto(route);
    // Firefox exposes a 304 when revisiting the index. Verify the uncached response too.
    const fresh = response?.status() === 304 ? await page.request.get(route) : response;
    expect(fresh?.status(), route).toBe(200);
    await expect(page.locator('h1')).toBeVisible();
    if (route.startsWith('/docs/charts/') && route !== '/docs/charts/') {
      await expect(page.locator('.demo canvas')).toBeVisible();
      await expect(page.locator('.demo a')).toHaveAttribute('href', /\?example=.+/);
    }
    const data = await page.locator('main').evaluate((article) => ({
      links: [...article.querySelectorAll<HTMLAnchorElement>('a[href^="/docs/"]')].map(
        (a) => a.pathname + a.hash,
      ),
      targets: [...article.querySelectorAll('h2,h3')].map((h) => location.pathname + '#' + h.id),
    }));
    targets.add(route);
    data.links.forEach((href) => links.add(href));
    data.targets.forEach((href) => targets.add(href));
  }
  for (const { version } of releases) {
    const url = '/docs/v/' + version + '/';
    expect(links.has(url), url).toBe(true);
    const response = await page.request.get(url);
    expect(response.status(), url).toBe(200);
    expect(await response.text()).toContain('npm install @caelushq/ordinate@' + version + '<');
    targets.add(url);
  }
  expect([...links].filter((href) => !targets.has(href))).toEqual([]);
  expect(errors).toEqual([]);
});

test('mobile navigation and dark mode stay usable at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/docs/');
  await page.getByRole('button', { name: 'Search documentation', exact: true }).click();
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  for (const name of ['Chart API', 'Chart options', 'Introduction']) {
    await page.locator('button.sl-menu-button').click();
    await page.locator('#pages').getByRole('link', { name, exact: true }).click();
    await expect(page.locator('h1')).toHaveText(name);
    await expect(page.locator('#starlight__sidebar')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  }
});

test('the version menu only offers stable major milestones from v1.0.0', async ({ page }) => {
  expect(
    majorVersions(['10.0.0', '2.1.0', '2.0.1', '2.0.0', '2.0.0-rc.1', '1.0.0', '0.16.0', '0.0.0']),
  ).toEqual(['10.0.0', '2.0.0', '1.0.0']);
  await page.goto('/docs.html#react');
  await expect(page.locator('h1')).toHaveText('React');
  const selector = page.getByRole('combobox', { name: 'Documentation version' });
  const majors = majorVersions(releases.map(({ version }) => version));
  if (!majors.length) {
    await expect(page.locator('.version')).toHaveText('Next');
    await expect(selector).toHaveCount(0);
    await expect(page.locator('.version svg')).toHaveCount(0);
    return;
  }
  await expect(selector).toHaveValue('next');
  expect(
    await selector
      .locator('option')
      .evaluateAll((options) => options.map((o) => o.getAttribute('value'))),
  ).toEqual(['next', ...majors]);
  await selector.selectOption(majors[0]!);
  await expect(page.locator('h1')).toHaveText('Ordinate v' + majors[0]);
  await selector.selectOption('next');
  await expect(page.locator('.demo canvas')).toBeVisible();
});

test('archive pins installation, navigation and search to a published version', async ({
  page,
}) => {
  await page.goto('/docs/');
  await page.getByRole('link', { name: 'Release archive', exact: true }).click();
  await page.getByRole('link', { name: 'v0.16.0', exact: true }).click();
  await expect(page.locator('h1')).toHaveText('Ordinate v0.16.0');
  await expect(page.locator('.version')).toHaveText('v0.16.0');
  await expect(page.locator('#version')).toHaveCount(0);
  await expect(page.locator('main')).toContainText('polarBar');
  await expect(page.locator('canvas')).toHaveCount(0);
  await page.getByRole('button', { name: 'pnpm', exact: true }).click();
  await expect(page.locator('.install code')).toHaveText('pnpm add @caelushq/ordinate@0.16.0');
  await page.keyboard.press('Control+k');
  const search = page.getByRole('searchbox');
  await search.fill('hexbin');
  await expect(page.getByRole('status')).toContainText('No matches');
  await search.fill('live svg');
  await search.press('Enter');
  await expect(page).toHaveURL(/docs\/v\/0\.16\.0\/live-svg\/$/);
  await page.reload();
  await expect(page.locator('h1')).toHaveText('Live SVG');
  await page.goBack();
  await expect(page.locator('h1')).toHaveText('Ordinate v0.16.0');
  await page.getByRole('link', { name: 'Browse all releases' }).click();
  await page.getByRole('link', { name: 'v0.15.0', exact: true }).click();
  await expect(page.locator('main')).toContainText('linkCharts');
  await expect(page.locator('main')).not.toContainText('polarBar');
  await page.getByRole('link', { name: 'Next handbook' }).click();
  await expect(page.locator('.demo canvas')).toBeVisible();
});

test('oldest, latest and unavailable releases on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/docs.html?version=missing');
  await expect(page.locator('h1')).toHaveText('Version unavailable');
  await page.getByRole('link', { name: 'latest release' }).click();
  await expect(page.locator('.install code')).toHaveText(
    'npm install @caelushq/ordinate@' + stable,
  );
  await expect(page.locator('h1')).toHaveText('Ordinate v' + stable);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole('link', { name: 'Browse all releases' }).click();
  await expect(page.locator('h1')).toHaveText('Release archive');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect(
    await page.locator('table').evaluate((table) => table.scrollWidth <= table.clientWidth),
  ).toBe(true);
  await page.getByRole('link', { name: 'v0.1.0', exact: true }).click();
  await expect(page.locator('.install code')).toHaveText('npm install @caelushq/ordinate@0.1.0');
  await page.getByRole('link', { name: 'Read the guide' }).click();
  await expect(page.locator('main code').first()).toContainText('new Chart');
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('old bookmarks keep the selected release and section', async ({ page }) => {
  await page.goto('/docs.html?version=0.16.0#live-svg');
  await expect(page).toHaveURL(/docs\/v\/0\.16\.0\/live-svg\/$/);
  await expect(page.locator('h1')).toHaveText('Live SVG');
  await page.goto('/docs.html#react/modular-builds');
  await expect(page.locator('#modular-builds')).toBeInViewport();
  await page.goto('/docs/?version=latest');
  await expect(page).toHaveURL('/docs/v/' + stable + '/');
  await expect(page.locator('h1')).toHaveText('Ordinate v' + stable);
  const newest = releases[0]!.version;
  await page.goto('/docs.html?version=' + newest);
  await expect(page).toHaveURL('/docs/v/' + newest + '/');
  await page.getByRole('button', { name: 'pnpm', exact: true }).click();
  await expect(page.locator('.install code')).toHaveText('pnpm add @caelushq/ordinate@' + newest);
});

test('guides and pinned commands are readable before JavaScript loads', async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL: baseURL! });
  await page.goto('/docs/react/');
  await expect(page.locator('#modular-builds')).toBeAttached();
  await expect(page.locator('main')).toContainText('chartClass={Chart}');
  await page.goto('/docs/v/0.16.0/');
  await expect(page.locator('.install code')).toHaveText('npm install @caelushq/ordinate@0.16.0');
  await page.close();
});
