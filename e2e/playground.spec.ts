import { expect, test, type Locator, type Page } from '@playwright/test';
import { examples } from '../apps/playground/src/examples.js';

const chartSvg = '.stage-layer > svg';

/** A mounted canvas is not necessarily rendered; wait for the first committed revision. */
async function waitForChartsReady(page: Page, settleAnimation = false): Promise<void> {
  await expect(page.locator('.card')).toHaveCount(examples.length);
  await expect(page.locator('.card canvas')).toHaveCount(examples.length);
  await expect(page.locator('.card[data-rendered-revision]')).toHaveCount(examples.length);
  // The rendered event is a commit signal, not an animation-completion event.
  // Keep the original enter-animation margin for live animated Canvas probes.
  if (settleAnimation) await page.waitForTimeout(650);
}

async function expand(page: Page, slug: string): Promise<Locator> {
  const card = page.locator('#' + slug);
  await card.getByRole('button', { name: 'Expand chart' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  return card;
}

// Exercise dense geometry through the same public editor as the shorter gallery examples.
async function loadOptions(card: Locator, options: object): Promise<void> {
  await card.getByRole('tab', { name: 'Code' }).click();
  await card.getByLabel('Chart code').fill(JSON.stringify(options));
  await expect(card.locator('.code-status')).toContainText('Live preview');
}

/** Read SVG coordinates relative to the same stage used for Canvas. */
async function svgMarkCenter(
  card: Locator,
  selector: string,
  index = 0,
): Promise<[number, number]> {
  const viewBtn = card.locator('[data-action="view"]');
  await viewBtn.click();
  const svg = card.locator(chartSvg);
  await expect(svg).toBeVisible();
  const target = svg.locator(selector).nth(index);
  await expect(target).toBeVisible();
  const svgBox = await svg.boundingBox();
  const box = await target.boundingBox();
  await viewBtn.click();
  if (!svgBox || !box) throw new Error(`Could not measure SVG mark '${selector}'[${index}]`);
  return [box.x - svgBox.x + box.width / 2, box.y - svgBox.y + box.height / 2];
}

test.describe('Ordinate playground browser smoke', () => {
  test('renders all public-entry charts on DPR-scaled Canvas with zero console/page errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await waitForChartsReady(page, true);

    const headings = await page.locator('.card h2').allTextContents();
    expect(headings).toEqual(examples.map((example) => example.title));
    expect(headings).toEqual(
      expect.arrayContaining([
        'Smooth area',
        'Grouped bars',
        'Donut',
        'Dual axis',
        'Stacked areas',
        'Line with gaps',
        'Basic line',
      ]),
    );

    // Compare backing pixels with each responsive stage at DPR 2.
    const stats = await page.locator('.card canvas').evaluateAll((canvases) =>
      canvases.map((node) => {
        const c = node as HTMLCanvasElement;
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('Missing Canvas context');
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        const colors = new Set<number>();
        for (let i = 0; i < data.length; i += 64) {
          colors.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
          if (colors.size > 12) break;
        }
        const box = c.parentElement!.getBoundingClientRect();
        return {
          w: c.width,
          h: c.height,
          cssWidth: box.width,
          cssHeight: box.height,
          distinct: colors.size,
        };
      }),
    );
    for (const s of stats) {
      expect(s.cssWidth).toBeGreaterThan(300);
      expect(s.cssHeight).toBeGreaterThan(200);
      expect(s.w).toBe(Math.round(s.cssWidth * 2));
      expect(s.h).toBe(Math.round(s.cssHeight * 2));
      expect(s.distinct).toBeGreaterThan(5);
    }
    expect(errors).toEqual([]);
  });

  test('toggles shorthand line curves (smooth -> step -> linear -> smooth) without errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await waitForChartsReady(page);

    const lineCard = await expand(page, 'line-area');
    const curve = lineCard.getByLabel('Curve');
    const viewBtn = lineCard.locator('[data-action="view"]');

    await viewBtn.click();
    const readPaths = () =>
      lineCard
        .locator(chartSvg + ' path')
        .evaluateAll((els) => els.map((e) => e.getAttribute('d') ?? ''));

    await expect(curve).toHaveValue('smooth');
    expect((await readPaths()).some((d) => d.includes(' C '))).toBe(true);

    // Regression test for shorthand `series` null-reset (patch.ts)
    await curve.selectOption('step');
    await expect(curve).toHaveValue('step');
    await expect
      .poll(async () => {
        const paths = await readPaths();
        const hasSteps = paths.some((d) => (d.match(/ L /g) ?? []).length === 22);
        return hasSteps && !paths.some((d) => d.includes(' C '));
      })
      .toBe(true);
    const stepPaths = await readPaths();
    expect(stepPaths.some((d) => d.includes(' C '))).toBe(false);
    expect(stepPaths.some((d) => (d.match(/ L /g) ?? []).length === 22)).toBe(true);

    await curve.selectOption('linear');
    await expect(curve).toHaveValue('linear');
    await expect.poll(readPaths).not.toEqual(stepPaths);
    const linearPaths = await readPaths();
    expect(linearPaths.some((d) => d.includes(' C '))).toBe(false);
    expect(linearPaths).not.toEqual(stepPaths);

    await curve.selectOption('smooth');
    await expect(curve).toHaveValue('smooth');
    await expect.poll(async () => (await readPaths()).some((d) => d.includes(' C '))).toBe(true);
    expect(errors).toEqual([]);
  });

  test('renders hover tooltips, crosshair guide, multi/single selection, and legend toggling', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForChartsReady(page, true);

    // Dual-axis card: hover plot center -> axis guide + tooltip visible inside bounds
    const dualCard = page.locator('#dual-axis-performance');
    const dualHost = dualCard.locator('.stage-layer').first();
    const dualBox = (await dualHost.boundingBox())!;
    await page.mouse.move(dualBox.x + dualBox.width / 2, dualBox.y + dualBox.height / 2);
    const dualOverlays = dualHost.locator('[aria-hidden="true"]');
    await expect(dualOverlays).toHaveCount(2);
    await expect(dualOverlays.nth(0)).toBeVisible();
    await expect(dualOverlays.nth(1)).toBeVisible();
    const tipBox = (await dualOverlays.nth(1).boundingBox())!;
    expect(tipBox.x).toBeGreaterThanOrEqual(dualBox.x);
    expect(tipBox.x + tipBox.width).toBeLessThanOrEqual(dualBox.x + dualBox.width);
    await page.mouse.move(dualBox.x - 10, dualBox.y - 10);
    await expect(dualOverlays.nth(1)).toBeHidden();

    // Grouped bars: hover & multi-selection via real coordinates from SVG replay
    const barCard = await expand(page, 'grouped-bars');
    const barHost = barCard.locator('.stage-layer').first();
    const [b0x, b0y] = await svgMarkCenter(barCard, 'path[fill]:not([fill="none"])', 0);
    const [b1x, b1y] = await svgMarkCenter(barCard, 'path[fill]:not([fill="none"])', 1);
    const barBox = (await barHost.boundingBox())!;

    await page.mouse.click(barBox.x + b0x, barBox.y + b0y);
    await expect(barCard).toHaveAttribute('data-click', /^y2025:/);
    await page.mouse.click(barBox.x + b1x, barBox.y + b1y);

    // Switch to live SVG while 2 of 8 bars are selected -> remaining 6 dimmed (opacity="0.35")
    await barCard.locator('[data-action="view"]').click();
    await expect(barCard.locator('svg path[opacity="0.35"]')).toHaveCount(6);
    await barCard.locator('[data-action="view"]').click();

    // Click empty corner clears selection
    await page.mouse.click(barBox.x + 4, barBox.y + 4);
    await barCard.locator('[data-action="view"]').click();
    await expect(barCard.locator('svg path[opacity="0.35"]')).toHaveCount(0);
    await barCard.locator('[data-action="view"]').click();

    // Interactive legend toggling on Grouped Bars (click '2025' swatch)
    const [l0x, l0y] = await svgMarkCenter(barCard, 'rect[width="10"][height="10"]', 0);
    await page.mouse.click(barBox.x + l0x + 8, barBox.y + l0y);
    await barCard.locator('[data-action="view"]').click();
    await expect(barCard.locator('svg g[opacity="0.4"]')).toHaveCount(1);
    await expect(barCard.locator('svg path[fill]:not([fill="none"])')).toHaveCount(4);
    await barCard.locator('[data-action="view"]').click();

    // Restore legend item
    await page.mouse.click(barBox.x + l0x + 8, barBox.y + l0y);
    await barCard.locator('[data-action="view"]').click();
    await expect(barCard.locator('svg path[fill]:not([fill="none"])')).toHaveCount(8);

    await barCard.getByRole('button', { name: 'Close example' }).click();
    // Donut single selection + deselect
    const donutCard = await expand(page, 'donut-devices');
    const donutHost = donutCard.locator('.stage-layer').first();
    const donutBox = (await donutHost.boundingBox())!;
    // Desktop slice (48%) starts at 12 o'clock and sweeps right -> probe ~3 o'clock on the ring
    await page.mouse.click(
      donutBox.x + donutBox.width / 2 + donutBox.height * 0.32,
      donutBox.y + donutBox.height / 2,
    );
    await expect(donutCard).toHaveAttribute('data-click', /^devices:/);
    await donutCard.locator('[data-action="view"]').click();
    await expect(donutCard.locator('svg path[fill-rule="evenodd"][opacity="0.45"]')).toHaveCount(2);
    await donutCard.locator('[data-action="view"]').click();
    await page.mouse.click(
      donutBox.x + donutBox.width / 2 + donutBox.height * 0.32,
      donutBox.y + donutBox.height / 2,
    );
    await donutCard.locator('[data-action="view"]').click();
    await expect(donutCard.locator('svg path[fill-rule="evenodd"][opacity="0.45"]')).toHaveCount(0);
  });

  test('toggles all Canvas/SVG views without layout shift and exports real PNG & SVG files', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForChartsReady(page);

    const svgMode = page.locator('[data-mode="svg"]');
    const canvasMode = page.locator('[data-mode="canvas"]');
    const firstCanvasBox = (await page.locator('.card canvas').first().boundingBox())!;

    await svgMode.click();
    await expect(svgMode).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(chartSvg)).toHaveCount(examples.length);

    const firstSvgBox = (await page.locator(chartSvg).first().boundingBox())!;
    expect(firstSvgBox).toEqual(firstCanvasBox);

    const dualSvg = await page
      .locator('#dual-axis-performance')
      .locator(chartSvg)
      .evaluate((el) => el.outerHTML);
    expect(dualSvg).toContain('dominant-baseline="alphabetic"');
    expect(dualSvg).toContain('transform="rotate(-90 ');
    expect(dualSvg).toContain('transform="rotate(90 ');

    await canvasMode.click();
    await expect(canvasMode).toHaveAttribute('aria-pressed', 'true');

    // Trigger SVG and PNG downloads via real Canvas.toBlob()
    const lineCard = page.locator('#line-area');
    await lineCard.locator('summary').click();
    const [svgDownload] = await Promise.all([
      page.waitForEvent('download'),
      lineCard.locator('[data-action="svg"]').click(),
    ]);
    expect(svgDownload.suggestedFilename()).toBe('line-area.svg');
    for (const format of ['csv', 'json']) {
      await lineCard.locator('summary').click();
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        lineCard.locator('[data-action="' + format + '"]').click(),
      ]);
      expect(download.suggestedFilename()).toBe('line-area.' + format);
      const stream = await download.createReadStream();
      let text = '';
      for await (const chunk of stream) text += chunk.toString();
      if (format === 'json') expect(JSON.parse(text)).toHaveLength(12);
      else expect(text.split('\r\n')).toHaveLength(13);
    }

    await lineCard.locator('summary').click();
    const [pngDownload] = await Promise.all([
      page.waitForEvent('download'),
      lineCard.locator('[data-scale="4"]').click(),
    ]);
    expect(pngDownload.suggestedFilename()).toBe('line-area-4x.png');
    const pngPath = await pngDownload.path();
    expect(pngPath).toBeTruthy();
  });

  test('exposes semantic ARIA roles, sr-only dataTable, keyboard traversal, and reduced motion', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await waitForChartsReady(page);

    const areaHost = page.locator('#line-area .stage-layer').first();
    await expect(areaHost).toHaveAttribute('role', 'group');
    await expect(areaHost).toHaveAttribute('aria-roledescription', 'chart');
    await expect(areaHost).toHaveAttribute('tabindex', '0');
    await expect(page.locator('#dual-axis-performance .stage-layer').first()).toHaveAttribute(
      'role',
      'group',
    );

    const barHost = page.locator('#grouped-bars .stage-layer').first();
    await expect(barHost).toHaveAttribute('role', 'region');
    await expect(barHost).toHaveAttribute('aria-label', 'Bar chart');
    await expect(barHost).toHaveAccessibleDescription(/Quarterly comparison/);
    await expect(barHost.locator('table caption')).toHaveText('Bar chart');
    await expect(barHost.locator('table tbody tr')).toHaveCount(8);

    const donutHost = page.locator('#donut-devices .stage-layer').first();
    await expect(donutHost).toHaveAttribute('role', 'region');
    await expect(donutHost.locator('table tbody tr')).toHaveCount(3);

    // Keyboard navigation updates aria-live region and selects via Enter
    const live = barHost.locator('[aria-live="polite"]');
    await barHost.focus();
    await page.keyboard.press('ArrowRight');
    await expect(live).toHaveText('2025, Q1: 85 (1 of 8)');
    await page.keyboard.press('ArrowRight');
    await expect(live).toHaveText('2025, Q2: 110 (2 of 8)');
    await page.keyboard.press('Enter');
    await expect(live).toHaveText('2025, Q2: 110, selected (2 of 8)');
    await page.keyboard.press('Escape');
    await expect(live).toHaveText('');
  });

  test('refreshes Canvas backing resolution across DPR decreases and increases while preserving CSS hit testing (#27)', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForChartsReady(page, true);

    const barCard = await expand(page, 'grouped-bars');
    const barHost = barCard.locator('.stage-layer').first();
    const [b0x, b0y] = await svgMarkCenter(barCard, 'path[fill]:not([fill="none"])', 0);

    const readCanvasMetrics = () =>
      barCard.locator('canvas').evaluate((node) => {
        const c = node as HTMLCanvasElement;
        const ctx = c.getContext('2d')!;
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        const colors = new Set<number>();
        for (let i = 0; i < data.length; i += 64) {
          colors.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
          if (colors.size > 10) break;
        }
        return {
          dpr: window.devicePixelRatio,
          width: c.width,
          height: c.height,
          cssWidth: parseFloat(c.style.width),
          cssHeight: parseFloat(c.style.height),
          distinctColors: colors.size,
        };
      });

    const barBox = (await barHost.boundingBox())!;
    const metrics = (dpr: number) => ({
      dpr,
      width: Math.round(barBox.width * dpr),
      height: Math.round(barBox.height * dpr),
      cssWidth: expect.closeTo(barBox.width, 2),
      cssHeight: expect.closeTo(barBox.height, 2),
    });
    expect(await readCanvasMetrics()).toMatchObject(metrics(2));
    expect((await readCanvasMetrics()).distinctColors).toBeGreaterThan(5);
    // Runtime DPR overrides require CDP. All engines still check pixels and CSS hit coordinates.
    if (page.context().browser()?.browserType().name() === 'chromium') {
      const cdp = await page.context().newCDPSession(page);

      // The expanded preview stays the same size across these viewport changes.
      for (const scale of [1, 3]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: 1122 + scale * 2,
          height: 900,
          deviceScaleFactor: scale,
          mobile: false,
        });
        await expect.poll(readCanvasMetrics).toMatchObject(metrics(scale));
        expect((await readCanvasMetrics()).distinctColors).toBeGreaterThan(5);
      }
    }
    // CSS-coordinate hit testing remains accurate after any DPR changes.
    const moved = (await barHost.boundingBox())!;
    await page.mouse.click(moved.x + b0x, moved.y + b0y);
    await expect(barCard).toHaveAttribute('data-click', /^y2025:/);
  });

  test('retains rounded-bar hover but rejects corner clicks (#43)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await waitForChartsReady(page);
    const card = await expand(page, 'grouped-bars');
    await card.scrollIntoViewIfNeeded();
    const host = card.locator('.stage-layer').first();
    const view = card.locator('[data-action="view"]');
    await view.click();
    const svg = card.locator(chartSvg);
    const firstBar = svg.locator('path[fill]:not([fill="none"])').first();
    const svgBox = (await svg.boundingBox())!;
    const bar = (await firstBar.boundingBox())!;
    await view.click();
    const hostBox = (await host.boundingBox())!;
    const x = hostBox.x + bar.x - svgBox.x + 3;
    const y = hostBox.y + bar.y - svgBox.y + 1.5;
    const revision = Number(await card.getAttribute('data-rendered-revision'));
    await page.mouse.move(x, y);
    await expect(card).toHaveAttribute('data-hover', 'y2025:0');
    // Wait for the changed hover geometry, not an arbitrary wall-clock delay.
    await expect
      .poll(async () => Number(await card.getAttribute('data-rendered-revision')))
      .toBeGreaterThan(revision);
    for (let i = 0; i < 4; i++) {
      await page.mouse.move(x + (i % 2) * 0.25, y);
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
      await expect(card).toHaveAttribute('data-hover', 'y2025:0');
    }
    await page.mouse.click(x, y);
    await expect(card).not.toHaveAttribute('data-click');
    await expect(card).toHaveAttribute('data-hover', 'y2025:0');
    await page.mouse.click(
      hostBox.x + bar.x - svgBox.x + bar.width / 2,
      hostBox.y + bar.y - svgBox.y + bar.height / 2,
    );
    await expect(card).toHaveAttribute('data-click', /^y2025:/);
  });

  test('preserves stacked-area geometry (#44, #46)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await waitForChartsReady(page);
    const card = await expand(page, 'stacked-areas');
    await loadOptions(card, {
      animation: false,
      series: ['lower', 'upper'].map((id, series) => ({
        id,
        type: 'line',
        stack: 'total',
        area: { style: { opacity: 0.35 } },
        data: Array.from({ length: 2000 }, (_, i) => [
          i,
          40 + (series ? Math.cos(i * 0.031) * 30 : Math.sin(i * 0.019) * 20),
        ]),
      })),
    });
    await card.locator('[data-action="view"]').click();
    const svg = card.locator(chartSvg);
    const lower = svg.locator('path[stroke="#5AA5FF"]');
    const upper = svg.locator('path[fill="#F06565"]');
    await expect(lower).toHaveCount(1);
    await expect(upper).toHaveCount(1);
    const vertices = (d: string) =>
      d
        .trim()
        .replace(/ Z$/, '')
        .split(/[ML] /)
        .filter(Boolean)
        .map((point) => point.trim().split(' ').map(Number));
    const a = vertices((await lower.getAttribute('d'))!);
    const b = vertices((await upper.getAttribute('d'))!);
    expect(a.length).toBeGreaterThan(2);
    expect(a.length).toBeLessThan(2000);
    expect(b).toHaveLength(a.length * 2);
    expect(b.slice(a.length).reverse()).toEqual(a);
    const base = svg.locator('path[fill="#5AA5FF"]');
    await expect(base).toHaveCount(1);
    const baseVertices = vertices((await base.getAttribute('d'))!);
    const grid = svg.locator('path[stroke="#e2e8f0"]');
    const paths = await grid.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('d') ?? ''));
    const segments = paths.map(vertices);
    const horizontal = segments.filter((v) => v.length === 2 && v[0]![1] === v[1]![1]);
    expect(horizontal.length).toBeGreaterThan(1);
    const ys = horizontal.map((v) => v[0]![1]!);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    for (const [, y] of [...baseVertices, ...b]) {
      expect(y!).toBeGreaterThanOrEqual(top - 0.001);
      expect(y!).toBeLessThanOrEqual(bottom + 0.001);
    }
    const baseline = baseVertices.slice(a.length);
    expect(baseline.every((v) => Math.abs(v[1]! - bottom) < 0.001)).toBe(true);
    await expect(svg.locator('circle')).toHaveCount(0);
  });

  test('renders and activates isolated points in a dense line (#45)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await waitForChartsReady(page);
    const card = await expand(page, 'isolated-points');
    await loadOptions(card, {
      type: 'line',
      id: 'isolated',
      animation: false,
      axes: { y: { min: 0, max: 100 } },
      aria: { keyboard: true },
      interaction: { selection: 'single' },
      data: Array.from({ length: 1000 }, (_, i) => [
        i,
        [1, 498, 500, 998].includes(i)
          ? null
          : [0, 499, 999].includes(i)
            ? 90
            : 30 + Math.sin(i / 10) * 10,
      ]),
    });
    await card.scrollIntoViewIfNeeded();
    const view = card.locator('[data-action="view"]');
    await view.click();
    const svg = card.locator(chartSvg);
    await expect(svg.locator('circle[fill="#5AA5FF"]')).toHaveCount(3);
    await expect(svg.locator('path[stroke="#5AA5FF"]')).toHaveCount(2);
    await view.click();

    const [x, y] = await svgMarkCenter(card, 'circle[fill="#5AA5FF"]', 1);
    const host = card.locator('.stage-layer').first();
    const canvas = card.locator('canvas');
    const pixel = await canvas.evaluate(
      (node, point) => {
        const c = node as HTMLCanvasElement;
        const box = c.getBoundingClientRect();
        const ctx = c.getContext('2d')!;
        return Array.from(
          ctx.getImageData(
            Math.round((point[0]! / box.width) * c.width),
            Math.round((point[1]! / box.height) * c.height),
            1,
            1,
          ).data,
        );
      },
      [x, y],
    );
    expect(pixel).toEqual([90, 165, 255, 255]);

    const box = (await host.boundingBox())!;
    await page.mouse.click(box.x + x, box.y + y);
    await expect(card).toHaveAttribute('data-click', 'isolated:499');
    await host.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await expect(card).toHaveAttribute('data-click', 'isolated:0');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(card).toHaveAttribute('data-click', 'isolated:999');
  });

  test('preserves numeric time bounds in SVG and Canvas interaction (#47)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.goto('/');
    await waitForChartsReady(page);
    const card = await expand(page, 'basic-line');
    await card.getByRole('button', { name: 'Time', exact: true }).click();
    // The gallery auto-scales to edited dates. Exercise #47 with the original
    // explicit numeric bounds, including the unaligned first and last readings.
    await card.getByRole('tab', { name: 'Code' }).click();
    const code = card.getByLabel('Chart code');
    const min = Date.UTC(2026, 0, 1, 2, 17);
    const max = Date.UTC(2026, 0, 6, 16, 49);
    await code.fill(
      (await code.inputValue()).replace('type: "time"', `type: "time", min: ${min}, max: ${max}`),
    );
    await expect(card.locator('.code-status')).toContainText('Live preview');
    await card.scrollIntoViewIfNeeded();
    const view = card.locator('[data-action="view"]');
    await view.click();
    const svg = card.locator(chartSvg);
    const circles = svg.locator('circle[fill="#5AA5FF"]');
    await expect(circles).toHaveCount(7);
    const dates = await svg.locator('text').filter({ hasText: /^Jan / }).allTextContents();
    expect(dates).toEqual(['Jan 2', 'Jan 3', 'Jan 4', 'Jan 5', 'Jan 6']);
    const xs = await circles.evaluateAll((nodes) => nodes.map((n) => Number(n.getAttribute('cx'))));
    const grid = svg.locator('path[stroke="#e2e8f0"]');
    const paths = await grid.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('d') ?? ''));
    const segments = paths.map((d) => d.match(/-?[\d.]+/g)?.map(Number) ?? []);
    const horizontal = segments.find((v) => v.length === 4 && v[1] === v[3]);
    expect(horizontal).toBeDefined();
    const left = horizontal![0]!;
    const right = horizontal![2]!;
    expect(xs[0]).toBeCloseTo(left, 2);
    expect(xs[3]).toBeCloseTo((left + right) / 2, 1);
    expect(xs[6]).toBeCloseTo(right, 2);
    await view.click();

    const [x, y] = await svgMarkCenter(card, 'circle[fill="#5AA5FF"]', 1);
    const host = card.locator('.stage-layer').first();
    const box = (await host.boundingBox())!;
    await page.mouse.click(box.x + x, box.y + y);
    await expect(card).toHaveAttribute('data-click', 'time:1');
  });
});

test.describe('Playground gallery', () => {
  test('combines search and category filters and recovers from empty results', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto('/');
    await waitForChartsReady(page);

    await page.getByRole('button', { name: /^Area / }).click();
    await expect(page.locator('h1')).toHaveText('Area charts');
    const visible = page.locator('#grid .card:visible');
    await expect(visible).toHaveCount(examples.filter((e) => e.category === 'Area').length);
    await page.keyboard.press('/');
    const search = page.getByRole('searchbox');
    await expect(search).toBeFocused();
    await search.fill('STACKED');
    await expect(visible).toHaveId('stacked-areas');
    await search.fill('donut');
    await expect(visible).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(search).toHaveValue('');
    await expect(visible).toHaveCount(examples.length);
    await expect(page.locator('.error')).toHaveText(Array(examples.length).fill(''));
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('copies live options and keeps edits until reset across dialog visits', async ({
    page,
    context,
  }) => {
    if (context.browser()?.browserType().name() === 'chromium')
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    else
      await context.addInitScript(() => {
        // Other engines cannot grant clipboard-read via Playwright.
        let text = '';
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (value: string) => {
              text = value;
            },
            readText: async () => text,
          },
        });
      });
    await page.goto('/');
    await waitForChartsReady(page);
    const card = page.locator('#line-area');
    const trigger = card.getByRole('button', { name: 'View code' });
    await trigger.click();
    const code = card.locator('code');
    const initial = await code.textContent();
    expect(initial).toMatch(/^import \{ Chart \} from '@caelushq\/ordinate';/);
    await card.getByLabel('Curve').selectOption('step');
    await expect(code).toContainText('step: "after"');
    await expect(code).not.toContainText('smooth:');
    const stepped = await code.textContent();
    await card.getByRole('button', { name: 'Randomize data' }).click();
    await expect(code).not.toHaveText(stepped!);
    const edited = await code.textContent();
    await card.getByRole('button', { name: 'Copy code' }).click();
    await expect(card.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(edited);

    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(code).toHaveText(edited!);
    await card.getByRole('button', { name: 'Reset' }).click();
    await expect(code).toHaveText(initial!);
    await expect(card.getByLabel('Curve')).toHaveValue('smooth');
  });

  for (let start = 0; start < examples.length; start += 4)
    test(
      'randomizes and appends in palette order on every chart, then restores its original data (batch ' +
        (start / 4 + 1) +
        ')',
      async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (err) => errors.push(err.message));
        await page.emulateMedia({ reducedMotion: 'reduce' });
        // Repeatable inputs avoid an accidental redraw of the same three time values.
        await page.addInitScript(() => {
          let seed = 42;
          Math.random = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
          };
        });
        await page.goto('/');
        await waitForChartsReady(page);
        const colors = ['#5AA5FF', '#F06565', '#FFB454', '#F5D76E', '#65C98A'];

        for (const example of examples.slice(start, start + 4)) {
          await test.step(example.title, async () => {
            const options = example.options();
            const count =
              options.type === 'pie' ||
              options.type === 'funnel' ||
              options.type === 'polarBar' ||
              options.type === 'radialBar' ||
              options.type === 'waffle'
                ? options.data.length
                : options.type === 'sankey'
                  ? options.data.nodes.length
                  : options.type === 'treemap' ||
                      options.type === 'sunburst' ||
                      options.type === 'tree' ||
                      options.type === 'pack' ||
                      options.type === 'icicle'
                    ? options.data.children!.length
                    : options.type === 'network'
                      ? new Set(options.data.nodes.map((n) => n.group ?? n.id)).size
                      : options.type === 'chord'
                        ? options.data.names.length
                        : options.type === 'streamgraph'
                          ? options.data.series.length
                          : options.type === 'marimekko'
                            ? options.data[0]!.segments.length
                            : options.type === 'venn'
                              ? new Set(options.data.flatMap((d) => d.sets)).size
                              : options.type === 'timeline'
                                ? new Set(options.data.map((e) => e.group ?? e.title)).size
                                : options.type === 'map'
                                  ? options.data.geo.features.length
                                  : options.type === 'gantt'
                                    ? new Set(options.data.map((t) => t.group ?? t.id)).size
                                    : options.type === 'parallel'
                                      ? new Set(options.data.map((d) => d.group ?? d.name)).size
                                      : options.type === 'bullet' ||
                                          options.type === 'calendar' ||
                                          options.type === 'violin' ||
                                          options.type === 'hexbin' ||
                                          options.type === 'contour'
                                        ? options.data.length
                                        : (options.series?.length ?? 1);
            const card = await expand(page, example.slug);
            await card.locator('[data-action="view"]').click();
            const svg = card.locator(chartSvg);
            await expect(svg).toBeVisible();
            // DOM equality covers every mark, attribute and label independent of attribute order.
            const before = await svg.evaluateHandle((node) => node.cloneNode(true));
            const restored = () =>
              svg.evaluate((node, original) => node.isEqualNode(original), before);
            const randomize = card.getByRole('button', { name: 'Randomize data' });
            const add = card.getByRole('button', { name: 'Add dataset' });
            await randomize.click();
            await expect.poll(restored).toBe(false);
            if (options.type === 'sankey') {
              for (const name of ['Node 6', 'Node 7']) {
                await add.click();
                await expect(card.locator('.structure-label').last()).toContainText(name);
              }
            } else if (options.type === 'heatmap') {
              await add.click();
              await expect(svg.getByText('Series 8', { exact: true })).toHaveCount(1);
              await add.click();
              await expect(svg.getByText('Series 9', { exact: true })).toHaveCount(1);
            } else if (options.type === 'map') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Region 7');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Region 8');
            } else if (options.type === 'bullet') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('KPI 5');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('KPI 6');
            } else if (options.type === 'calendar') {
              await add.click();
              await expect(card).toContainText('of 183');
              await add.click();
              await expect(card).toContainText('of 184');
            } else if (options.type === 'gantt') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Task 7');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Task 8');
            } else if (options.type === 'tree') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Group 4');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Group 5');
            } else if (options.type === 'violin') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Group 5');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Group 6');
            } else if (options.type === 'parallel') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Item 10');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Item 11');
            } else if (options.type === 'hexbin') {
              await add.click();
              await expect(card).toContainText('of 241');
              await add.click();
              await expect(card).toContainText('of 242');
            } else if (options.type === 'network') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Node 11');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Node 12');
            } else if (options.type === 'chord') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Region 6');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Region 7');
            } else if (options.type === 'pack' || options.type === 'icicle') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Group 4');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Group 5');
            } else if (options.type === 'timeline') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Milestone 7');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Milestone 8');
            } else if (options.type === 'marimekko') {
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Region 4');
              await add.click();
              await expect(card.locator('.structure-label').last()).toContainText('Region 5');
            } else if (options.type === 'contour') {
              await add.click();
              await expect(card).toContainText('of 181');
              await add.click();
              await expect(card).toContainText('of 182');
            } else if (options.type === 'venn') {
              await add.click();
              await expect(card.locator('table tbody tr')).toHaveCount(7);
            } else if (options.type === 'ohlc') {
              await add.click();
              await expect(card.locator('table tbody tr')).toHaveCount(10);
              await add.click();
              await expect(card.locator('table tbody tr')).toHaveCount(10);
            } else
              for (const color of colors.slice(count, count + 2)) {
                await add.click();
                await expect.poll(() => svg.innerHTML()).toContain(color);
              }
            const added = await svg.innerHTML();
            await randomize.click();
            await expect.poll(() => svg.innerHTML()).not.toEqual(added);
            if (example.category === 'Heatmap' || options.type === 'map') {
              const swatches = options.type === 'calendar' ? 5 : 6;
              await expect(svg.locator('rect[height="10"]')).toHaveCount(swatches);
            } else if (options.type === 'bullet' || options.type === 'violin') {
              expect(await svg.innerHTML()).toContain(colors[0]!);
            } else if (options.type === 'hexbin' || options.type === 'contour') {
              await expect(svg.locator('path[d$=" Z"]')).not.toHaveCount(0);
            } else if (options.type === 'ohlc') {
              expect(await svg.innerHTML()).toContain('#16a34a');
            } else if (
              options.type === 'parallel' ||
              options.type === 'timeline' ||
              options.type === 'marimekko' ||
              options.type === 'venn'
            ) {
              const html = await svg.innerHTML();
              for (const color of colors.slice(0, count)) expect(html).toContain(color);
            } else if (options.series?.some((s) => s.type === 'errorBar')) {
              const html = await svg.innerHTML();
              for (const color of [colors[0]!, '#1e293b', ...colors.slice(2, count + 2)])
                expect(html).toContain(color);
            } else
              for (const color of colors.slice(0, count + 2))
                expect(await svg.innerHTML()).toContain(color);
            await card.getByRole('button', { name: 'Reset', exact: true }).click();
            await expect.poll(restored).toBe(true);
            await before.dispose();
            await expect(card.locator('.error')).toBeEmpty();
            await card.getByRole('button', { name: 'Close example' }).click();
            await expect(page.getByRole('dialog')).toHaveCount(0);
          });
        }
        expect(errors).toEqual([]);
      },
    );

  test('keeps live data and curve settings when promoting a single line to multiple series', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForChartsReady(page);
    const card = await expand(page, 'line-area');
    await card.getByRole('button', { name: 'View code' }).click();
    await card.getByLabel('Curve').selectOption('step');
    await card.getByRole('button', { name: 'Randomize data' }).click();
    const code = card.locator('code');
    const values = (await code.textContent())!.match(/data: \[([^\]]+)\]/)![1]!.replace(/\s/g, '');
    await card.getByRole('button', { name: 'Add dataset' }).click();
    expect((await code.textContent())!.replace(/\s/g, '')).toContain(values);
    expect((await code.textContent())!.match(/step: "after"/g)).toHaveLength(2);
    await card.getByLabel('Curve').selectOption('smooth');
    expect((await code.textContent())!.match(/smooth: true/g)).toHaveLength(2);
    await expect(code).not.toContainText('step:');
  });

  test('switches between pie and donut with rounded corners, live source and a cycling palette', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/');
    await waitForChartsReady(page);
    const card = await expand(page, 'donut-devices');
    const radius = card.getByRole('slider', { name: 'Corner radius' });
    const shape = card.getByRole('group', { name: 'Chart shape' });
    const pie = shape.getByRole('button', { name: 'Pie' });
    const donut = shape.getByRole('button', { name: 'Donut' });
    await expect(donut).toHaveAttribute('aria-pressed', 'true');
    expect(await page.locator('#inspect').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await radius.fill('16');
    await expect(card.locator('output')).toHaveText('16 px');
    await card.locator('[data-action="view"]').click();
    const slices = card.locator(chartSvg + ' path[fill-rule="evenodd"]');
    const arcs = async () => (await slices.first().getAttribute('d'))?.match(/A /g)?.length;
    await expect.poll(arcs).toBe(6);
    await pie.click();
    await expect.poll(arcs).toBe(3);
    await expect(pie).toHaveAttribute('aria-pressed', 'true');
    await card.getByRole('button', { name: 'View code' }).click();
    await expect(card.locator('code')).toContainText('innerRadius: 0');
    await expect(card.locator('code')).toContainText('borderRadius: 16');
    await donut.click();
    await expect.poll(arcs).toBe(6);
    await expect(card.locator('code')).toContainText('innerRadius: "60%"');
    for (let i = 3; i < 11; i++) await card.getByRole('button', { name: 'Add dataset' }).click();
    await expect(slices).toHaveCount(11);
    await expect(slices.nth(9)).toHaveAttribute('fill', '#A3A3A3');
    await expect(slices.nth(10)).toHaveAttribute('fill', '#5AA5FF');
    await expect(card.locator('table tbody tr')).toHaveCount(11);
    await pie.click();
    await card.getByRole('button', { name: 'Reset' }).click();
    await expect(donut).toHaveAttribute('aria-pressed', 'true');
    await expect(radius).toHaveValue('0');
    await expect(slices).toHaveCount(3);
    await expect.poll(arcs).toBe(2);
    await expect(card.locator('code')).not.toContainText('borderRadius');
  });

  test('keeps the light scheme and resizes filtered SVG and Canvas on narrow screens', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await waitForChartsReady(page);
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await expect(page.locator('.card').first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const select = page.getByLabel('Chart type', { exact: true });
    await select.selectOption('Pie');
    await page.locator('[data-mode="svg"]').click();
    await expect(page.locator('#donut-devices ' + chartSvg)).toBeVisible();
    await select.selectOption('All');
    await expect(page.locator(chartSvg + ':visible')).toHaveCount(examples.length);

    for (const width of [320, 768, 1280]) {
      await page.setViewportSize({ width, height: 860 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
      await expect
        .poll(() =>
          page.locator(chartSvg).evaluateAll((svgs) =>
            svgs.every((svg) => {
              const bounds = svg.getBoundingClientRect();
              return (
                bounds.width > 200 &&
                Math.abs(Number(svg.getAttribute('width')) - bounds.width) < 0.1
              );
            }),
          ),
        )
        .toBe(true);
    }
    await page.locator('[data-mode="canvas"]').click();
    await expect(page.locator('.stage canvas:visible')).toHaveCount(examples.length);
    const area = page.locator('#line-area');
    const box = (await area.locator('canvas').boundingBox())!;
    await area.locator('summary').click();
    for (const scale of [2, 4, 6]) {
      await expect(area.locator(`[data-scale="${scale}"] span`)).toHaveText(
        `${Math.round(box.width * scale)} × ${Math.round(box.height * scale)}`,
      );
    }
    await page.keyboard.press('Escape');
    await expect(area.locator('.formats')).toBeHidden();
  });
});

test('scatter resolves one point under the pointer, selects by keyboard and hides a dataset', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await waitForChartsReady(page);
  const card = await expand(page, 'multiple-scatter');
  const host = card.locator('.stage-layer').first();
  await expect(host).toHaveAttribute('aria-label', 'Scatter chart');
  await expect(host.locator('table tbody tr')).toHaveCount(36);
  const [x, y] = await svgMarkCenter(card, 'path[fill="#F06565"]');
  const [lx, ly] = await svgMarkCenter(card, 'rect[width="10"][height="10"]', 1);
  const box = (await host.boundingBox())!;
  await page.mouse.move(box.x + x, box.y + y);
  await expect(card).toHaveAttribute('data-hover', 'van:0');
  const tip = host.locator('[aria-hidden="true"]').last();
  await expect(tip).toBeVisible();
  await expect(tip).toContainText('Van');
  await expect(tip).toContainText('22');
  await expect(tip).not.toContainText('Bike');
  await page.mouse.click(box.x + x, box.y + y);
  await expect(card).toHaveAttribute('data-click', 'van:0');
  await page.mouse.click(box.x + lx, box.y + ly);
  await expect(host.locator('table tbody tr')).toHaveCount(18);
  await host.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(card).toHaveAttribute('data-click', 'bike:0');
  await expect(host.locator('[aria-live="polite"]')).toContainText('selected');
  await card.locator('[data-action="view"]').click();
  await expect(card.locator(chartSvg + ' path[fill="#F06565"]')).toHaveCount(0);
  await expect(card.locator(chartSvg + ' circle[stroke-width="2"]')).toHaveCount(1);
});

test.describe('Priority 2 playground controls, editing, and exports', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await waitForChartsReady(page);
  });

  test('downloads work inside expanded dialog and Escape closes menu without closing dialog', async ({
    page,
  }) => {
    const card = await expand(page, 'line-area');
    const details = card.locator('details.download');

    // Escape closes the open download menu while keeping the modal open.
    await details.locator('summary').click();
    await expect(details.locator('.formats')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(details.locator('.formats')).toBeHidden();
    await expect(page.getByRole('dialog')).toBeVisible();

    // JSON, SVG, and PNG 2x buttons are clickable (not occluded by sticky table headers).
    for (const [selector, ext] of [
      ['[data-action="json"]', '.json'],
      ['[data-action="svg"]', '.svg'],
      ['[data-scale="2"]', '.png'],
    ] as const) {
      await details.locator('summary').click();
      const [dl] = await Promise.all([
        page.waitForEvent('download'),
        details.locator(selector).click(),
      ]);
      expect(dl.suggestedFilename().endsWith(ext)).toBe(true);
    }
  });

  test('hexbin and contour CSV/JSON exports omit mismatched raw input coordinates', async ({
    page,
  }) => {
    for (const slug of ['hexbin-density', 'contour-density']) {
      const card = await expand(page, slug);
      const details = card.locator('details.download');
      await details.locator('summary').click();
      const [jsonDl] = await Promise.all([
        page.waitForEvent('download'),
        details.locator('[data-action="json"]').click(),
      ]);
      const stream = await jsonDl.createReadStream();
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(chunk as Buffer);
      const rows = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>[];
      expect(rows.length).toBeGreaterThan(0);
      expect(rows[0]).not.toHaveProperty('x');
      expect(rows[0]).not.toHaveProperty('y');
      expect(rows[0]).toHaveProperty('value');
      await card.getByRole('button', { name: 'Close example' }).click();
    }
  });

  test('dumbbell supports multi-series editing and horizontal grid toggling', async ({ page }) => {
    const card = await expand(page, 'dumbbell-comparison');
    await card.getByRole('button', { name: 'Add dataset' }).click();
    await expect(card.locator('.table-scroll th')).toContainText([
      'Series 2 · Start',
      'Series 2 · End',
    ]);
    await card.getByRole('button', { name: 'Remove dataset' }).click();
    await expect(card.locator('.table-scroll th')).not.toContainText(['Series 2 · Start']);

    await card.getByRole('tab', { name: 'Display' }).click();
    await card.getByRole('button', { name: 'Show SVG' }).click();
    const gridSwitch = card.getByRole('switch', { name: 'Grid lines' });
    await gridSwitch.uncheck();
    await gridSwitch.check();
    await card.getByRole('tab', { name: 'Code' }).click();
    await expect(card.getByLabel('Chart code')).toHaveValue(/x: \{[\s\S]*grid: true/);
  });

  test('error bars header delete targets the exact series and pins Mean', async ({ page }) => {
    const card = await expand(page, 'error-bars');
    await expect(card.locator('.table-scroll th button.delete')).toHaveCount(0);
    await card.getByRole('button', { name: 'Add dataset' }).click();
    await card.getByRole('button', { name: 'Add dataset' }).click();
    await expect(card.locator('.table-scroll th')).toContainText(['Series 3', 'Series 4']);
    await card.getByRole('button', { name: 'Remove Series 3' }).click();
    await expect(card.locator('.table-scroll th')).not.toContainText(['Series 3']);
    await expect(card.locator('.table-scroll th')).toContainText(['Series 4']);
  });

  test('parallel coordinates randomize stays within per-dimension bounds', async ({ page }) => {
    const card = await expand(page, 'parallel-coordinates');
    await card.getByRole('button', { name: 'Randomize data' }).click();
    const rows = card.locator('.table-scroll tbody tr');
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const vals = await rows
        .nth(i)
        .locator('input.numeric')
        .evaluateAll((els) => els.map((e) => Number((e as HTMLInputElement).value)));
      expect(vals[0]!).toBeGreaterThanOrEqual(15);
      expect(vals[0]!).toBeLessThanOrEqual(45);
      expect(vals[1]!).toBeGreaterThanOrEqual(100);
      expect(vals[1]!).toBeLessThanOrEqual(320);
      expect(vals[2]!).toBeGreaterThanOrEqual(2000);
      expect(vals[2]!).toBeLessThanOrEqual(5000);
      expect(vals[3]!).toBeGreaterThanOrEqual(5);
      expect(vals[3]!).toBeLessThanOrEqual(11);
    }
  });

  test('live streaming preserves buffer count across Display option toggles', async ({ page }) => {
    const card = await expand(page, 'live-streaming');
    const reading = card.locator('.stream-reading');
    await expect(reading).toHaveText('24 / 60 pts');
    await card.getByRole('button', { name: '+10' }).click();
    await expect(reading).toHaveText('34 / 60 pts');
    await card.getByRole('tab', { name: 'Display' }).click();
    await card.getByRole('switch', { name: 'Grid lines' }).click();
    await expect(reading).toHaveText('34 / 60 pts');
    await card.getByRole('button', { name: '+10' }).click();
    await expect(reading).toHaveText('44 / 60 pts');
  });

  test('legend switch reflects default visibility and hides when unsupported', async ({ page }) => {
    for (const slug of ['gantt-roadmap', 'streamgraph-traffic', 'waffle-share']) {
      const card = await expand(page, slug);
      await card.getByRole('tab', { name: 'Display' }).click();
      await expect(card.getByRole('switch', { name: 'Legend' })).toBeChecked();
      await card.getByRole('button', { name: 'Close example' }).click();
    }
    for (const slug of ['chord-diagram', 'venn-overlap', 'contour-density', 'radial-bar']) {
      const card = await expand(page, slug);
      await card.getByRole('tab', { name: 'Display' }).click();
      await expect(card.getByRole('switch', { name: 'Legend' })).toHaveCount(0);
      await card.getByRole('button', { name: 'Close example' }).click();
    }
  });

  test('palette tab edits colorRange and candle colors and restores defaults', async ({ page }) => {
    for (const slug of ['hexbin-density', 'contour-density', 'candlestick', 'ohlc-bars']) {
      const card = await expand(page, slug);
      await card.getByRole('button', { name: 'Show SVG' }).click();
      await card.getByRole('tab', { name: 'Palette' }).click();
      const before = await card.locator(chartSvg).evaluate((s) => s.innerHTML);
      const firstHex = card.getByLabel('Hex color 1', { exact: true });
      await firstHex.fill('#112233');
      await expect.poll(() => card.locator(chartSvg).evaluate((s) => s.innerHTML)).not.toBe(before);
      await card.getByRole('button', { name: 'Restore palette' }).click();
      await card.getByRole('button', { name: 'Close example' }).click();
    }
  });

  test('code tab keeps elided arrays working after editing a boundary point', async ({ page }) => {
    const card = await expand(page, 'dense-zoom');
    await card.getByRole('tab', { name: 'Code' }).click();
    const code = card.getByLabel('Chart code');
    const src = await code.inputValue();
    // Edit the 6th point (head.at(-1)) right before "// ... 4,992 more points".
    const firstEdit = src.replace(/\[5, [^\]]+\]/, '[5, 99.5]');
    expect(firstEdit).not.toBe(src);
    await code.fill(firstEdit);
    await code.press('Control+Enter');
    await expect(card.locator('.code-status')).toContainText('Live preview');

    // A second edit anywhere in the options must still resolve the omitted middle.
    const secondEdit = firstEdit.replace('animation: false', 'animation: true');
    await code.fill(secondEdit);
    await code.press('Control+Enter');
    await expect(card.locator('.code-status')).toContainText('Live preview');
    await expect(code).toHaveAttribute('aria-invalid', 'false');
  });

  test('canonical funnel series renders an editable Data table without [object Object]', async ({
    page,
  }) => {
    const card = await expand(page, 'funnel');
    await card.getByRole('tab', { name: 'Code' }).click();
    const code = card.getByLabel('Chart code');
    await code.fill(
      `{ series: [{ type: 'funnel', id: 'f', data: [{ name: 'A', value: 10 }, { name: 'B', value: 5 }] }] }`,
    );
    await code.press('Control+Enter');
    await expect(card.locator('.code-status')).toContainText('Live preview');
    await card.getByRole('tab', { name: 'Data' }).click();
    await expect(card.locator('.table-scroll tbody tr')).toHaveCount(2);
    const val = await card
      .locator('.table-scroll tbody tr')
      .first()
      .locator('input')
      .first()
      .inputValue();
    expect(val).toBe('A');
  });
});
