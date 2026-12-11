import { expect, test, type Locator, type Page } from '@playwright/test';

const chartSvg = '.stage-layer > svg';

/** A mounted canvas is not necessarily rendered; wait for the first committed revision. */
async function waitForChartsReady(page: Page, settleAnimation = false): Promise<void> {
  await expect(page.locator('.card')).toHaveCount(7);
  await expect(page.locator('.card canvas')).toHaveCount(7);
  await expect(page.locator('.card[data-rendered-revision]')).toHaveCount(7);
  // The rendered event is a commit signal, not an animation-completion event.
  // Keep the original enter-animation margin for live animated Canvas probes.
  if (settleAnimation) await page.waitForTimeout(650);
}

/** Reads the pixel bounding center of a rendered SVG shape relative to the card's stage-frame. */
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
  test('renders all 7 public-entry charts on DPR-scaled Canvas with zero console/page errors', async ({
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
    expect(headings).toEqual([
      'End-to-end Line + Area (shorthand)',
      'Dual-Axis Business Performance (canonical)',
      'Grouped Bars (automatic dodge + selection & states)',
      'Donut Chart (polar arc + single selection)',
      'Dense Stacked Areas (shared boundaries)',
      'Dense Line (isolated valid points)',
      'Time Axis (explicit epoch bounds)',
    ]);

    // Every canvas is mounted at 2x DPR (880x560 backing pixels) and has non-uniform drawn pixels.
    const stats = await page.locator('.card canvas').evaluateAll((canvases) =>
      canvases.map((node) => {
        const c = node as HTMLCanvasElement;
        const ctx = c.getContext('2d');
        if (!ctx) return { w: 0, h: 0, distinct: 0 };
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        const colors = new Set<number>();
        for (let i = 0; i < data.length; i += 64) {
          colors.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
          if (colors.size > 12) break;
        }
        return { w: c.width, h: c.height, distinct: colors.size };
      }),
    );
    for (const s of stats) {
      expect(s.w).toBe(880);
      expect(s.h).toBe(560);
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

    const lineCard = page.locator('.card').nth(0);
    const curveBtn = lineCard.locator('[data-action="curve"]');
    const viewBtn = lineCard.locator('[data-action="view"]');

    await viewBtn.click();
    const readPaths = () =>
      lineCard.locator('svg path').evaluateAll((els) => els.map((e) => e.getAttribute('d') ?? ''));

    expect(await curveBtn.textContent()).toBe('Curve: smooth');
    expect((await readPaths()).some((d) => d.includes(' C '))).toBe(true);

    // Regression test for shorthand `series` null-reset (patch.ts)
    await curveBtn.click();
    await expect(curveBtn).toHaveText('Curve: step');
    await expect
      .poll(async () => {
        const paths = await readPaths();
        const hasSteps = paths.some((d) => (d.match(/ L /g) ?? []).length >= 10);
        return hasSteps && !paths.some((d) => d.includes(' C '));
      })
      .toBe(true);
    const stepPaths = await readPaths();
    expect(stepPaths.some((d) => d.includes(' C '))).toBe(false);
    expect(stepPaths.some((d) => (d.match(/ L /g) ?? []).length >= 10)).toBe(true);

    await curveBtn.click();
    await expect(curveBtn).toHaveText('Curve: linear');
    await expect.poll(readPaths).not.toEqual(stepPaths);
    const linearPaths = await readPaths();
    expect(linearPaths.some((d) => d.includes(' C '))).toBe(false);
    expect(linearPaths).not.toEqual(stepPaths);

    await curveBtn.click();
    await expect(curveBtn).toHaveText('Curve: smooth');
    await expect.poll(async () => (await readPaths()).some((d) => d.includes(' C '))).toBe(true);
    expect(errors).toEqual([]);
  });

  test('renders hover tooltips, crosshair guide, multi/single selection, and legend toggling', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForChartsReady(page, true);

    // Dual-axis card: hover plot center -> axis guide + tooltip visible inside bounds
    const dualCard = page.locator('.card').nth(1);
    const dualHost = dualCard.locator('.stage-layer').first();
    const dualBox = (await dualHost.boundingBox())!;
    await page.mouse.move(dualBox.x + 220, dualBox.y + 140);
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
    const barCard = page.locator('.card').nth(2);
    const barHost = barCard.locator('.stage-layer').first();
    const [b0x, b0y] = await svgMarkCenter(barCard, 'path[fill]:not([fill="none"])', 0);
    const [b1x, b1y] = await svgMarkCenter(barCard, 'path[fill]:not([fill="none"])', 1);
    const barBox = (await barHost.boundingBox())!;

    await page.mouse.click(barBox.x + b0x, barBox.y + b0y);
    await expect(page.locator('#readout')).toContainText('Clicked: series=y2025');
    await page.mouse.click(barBox.x + b1x, barBox.y + b1y);
    // Export flushes pending selection updates.

    // Inspect exported SVG while 2 of 8 bars are selected -> remaining 6 dimmed (opacity="0.35")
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

    // Donut single selection + deselect
    const donutCard = page.locator('.card').nth(3);
    const donutHost = donutCard.locator('.stage-layer').first();
    const donutBox = (await donutHost.boundingBox())!;
    // Desktop slice (48%) starts at 12 o'clock and sweeps right -> probe ~3 o'clock on the ring
    await page.mouse.click(donutBox.x + 295, donutBox.y + 150);
    await expect(page.locator('#readout')).toContainText('Clicked: series=devices');
    await donutCard.locator('[data-action="view"]').click();
    await expect(donutCard.locator('svg path[fill-rule="evenodd"][opacity="0.45"]')).toHaveCount(2);
    await donutCard.locator('[data-action="view"]').click();
    await page.mouse.click(donutBox.x + 295, donutBox.y + 150);
    await donutCard.locator('[data-action="view"]').click();
    await expect(donutCard.locator('svg path[fill-rule="evenodd"][opacity="0.45"]')).toHaveCount(0);
  });

  test('toggles all Canvas/SVG views without layout shift and exports real PNG & SVG files', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForChartsReady(page);

    const toggleAll = page.locator('#toggle-all-view');
    const firstCanvasBox = (await page.locator('.card canvas').first().boundingBox())!;

    await toggleAll.click();
    await expect(toggleAll).toHaveText('View all Canvas');
    await expect(page.locator(chartSvg)).toHaveCount(7);

    const firstSvgBox = (await page.locator(chartSvg).first().boundingBox())!;
    expect(firstSvgBox).toEqual(firstCanvasBox);

    const dualSvg = await page
      .locator('.card')
      .nth(1)
      .locator(chartSvg)
      .evaluate((el) => el.outerHTML);
    expect(dualSvg).toContain('dominant-baseline="alphabetic"');
    expect(dualSvg).toContain('transform="rotate(-90 ');
    expect(dualSvg).toContain('transform="rotate(90 ');

    await toggleAll.click();
    await expect(toggleAll).toHaveText('View all SVG');

    // Trigger SVG and PNG downloads via real Canvas.toBlob()
    const lineCard = page.locator('.card').first();
    const [svgDownload] = await Promise.all([
      page.waitForEvent('download'),
      lineCard.locator('[data-action="svg"]').click(),
    ]);
    expect(svgDownload.suggestedFilename()).toBe('line-area.svg');

    const [pngDownload] = await Promise.all([
      page.waitForEvent('download'),
      lineCard.locator('[data-action="png"]').click(),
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

    const hosts = page.locator('.card .stage-layer:first-child');
    await expect(hosts.nth(0)).toHaveAttribute('role', 'img');
    await expect(hosts.nth(0)).toHaveAttribute('aria-roledescription', 'chart');
    await expect(hosts.nth(0)).toHaveAttribute('tabindex', '0');
    await expect(hosts.nth(1)).toHaveAttribute('role', 'img');

    const barHost = hosts.nth(2);
    await expect(barHost).toHaveAttribute('role', 'region');
    await expect(barHost).toHaveAttribute('aria-label', 'Quarterly comparison');
    await expect(barHost.locator('table caption')).toHaveText('Quarterly comparison');
    await expect(barHost.locator('table tbody tr')).toHaveCount(8);

    const donutHost = hosts.nth(3);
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

    const barCard = page.locator('.card').nth(2);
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
          cssWidth: c.style.width,
          cssHeight: c.style.height,
          distinctColors: colors.size,
        };
      });

    expect(await readCanvasMetrics()).toMatchObject({
      dpr: 2,
      width: 880,
      height: 560,
      cssWidth: '440px',
      cssHeight: '280px',
    });

    const cdp = await page.context().newCDPSession(page);

    // Decrease DPR 2 -> 1 without changing the 440x280 chart container dimensions
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1124,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await expect
      .poll(readCanvasMetrics)
      .toMatchObject({ dpr: 1, width: 440, height: 280, cssWidth: '440px', cssHeight: '280px' });
    expect((await readCanvasMetrics()).distinctColors).toBeGreaterThan(5);

    // Increase DPR 1 -> 3 without changing the 440x280 chart container dimensions
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1128,
      height: 900,
      deviceScaleFactor: 3,
      mobile: false,
    });
    await expect
      .poll(readCanvasMetrics)
      .toMatchObject({ dpr: 3, width: 1320, height: 840, cssWidth: '440px', cssHeight: '280px' });
    expect((await readCanvasMetrics()).distinctColors).toBeGreaterThan(5);

    // CSS-coordinate hit testing remains accurate at 3x DPR
    const barBox = (await barHost.boundingBox())!;
    expect(barBox.width).toBe(440);
    expect(barBox.height).toBe(280);
    await page.mouse.click(barBox.x + b0x, barBox.y + b0y);
    await expect(page.locator('#readout')).toContainText('Clicked: series=y2025');
  });

  test('retains rounded-bar hover but rejects corner clicks (#43)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await waitForChartsReady(page);
    const card = page.locator('.card').nth(2);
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
    const readout = page.locator('#readout');
    const revision = Number(await card.getAttribute('data-rendered-revision'));
    await page.mouse.move(x, y);
    await expect(readout).toContainText('Hover: series=y2025, index=0');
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
      await expect(readout).toContainText('Hover: series=y2025, index=0');
    }
    await page.mouse.click(x, y);
    await expect(readout).toContainText('Hover: series=y2025, index=0');
    await page.mouse.click(
      hostBox.x + bar.x - svgBox.x + bar.width / 2,
      hostBox.y + bar.y - svgBox.y + bar.height / 2,
    );
    await expect(readout).toContainText('Clicked: series=y2025');
  });

  test('preserves stacked-area geometry (#44, #46)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await waitForChartsReady(page);
    const card = page.locator('.card').nth(4);
    await card.locator('[data-action="view"]').click();
    const svg = card.locator(chartSvg);
    const lower = svg.locator('path[stroke="#2563eb"]');
    const upper = svg.locator('path[fill="#f97316"]');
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
    const base = svg.locator('path[fill="#2563eb"]');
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
    const card = page.locator('.card').nth(5);
    await card.scrollIntoViewIfNeeded();
    const view = card.locator('[data-action="view"]');
    await view.click();
    const svg = card.locator(chartSvg);
    await expect(svg.locator('circle[fill="#2563eb"]')).toHaveCount(3);
    await expect(svg.locator('path[stroke="#2563eb"]')).toHaveCount(2);
    await view.click();

    const [x, y] = await svgMarkCenter(card, 'circle[fill="#2563eb"]', 1);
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
    expect(pixel).toEqual([37, 99, 235, 255]);

    const box = (await host.boundingBox())!;
    await page.mouse.click(box.x + x, box.y + y);
    await expect(page.locator('#readout')).toContainText('Clicked: series=isolated, key=499');
    await host.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await expect(page.locator('#readout')).toContainText('Clicked: series=isolated, key=0');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page.locator('#readout')).toContainText('Clicked: series=isolated, key=999');
  });

  test('preserves numeric time bounds in SVG and Canvas interaction (#47)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.goto('/');
    await waitForChartsReady(page);
    const card = page.locator('.card').nth(6);
    await card.scrollIntoViewIfNeeded();
    const view = card.locator('[data-action="view"]');
    await view.click();
    const svg = card.locator(chartSvg);
    const circles = svg.locator('circle[fill="#2563eb"]');
    await expect(circles).toHaveCount(3);
    const xs = await circles.evaluateAll((nodes) => nodes.map((n) => Number(n.getAttribute('cx'))));
    const grid = svg.locator('path[stroke="#e2e8f0"]');
    const paths = await grid.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('d') ?? ''));
    const segments = paths.map((d) => d.match(/-?[\d.]+/g)?.map(Number) ?? []);
    const horizontal = segments.find((v) => v.length === 4 && v[1] === v[3]);
    expect(horizontal).toBeDefined();
    const left = horizontal![0]!;
    const right = horizontal![2]!;
    expect(xs[0]).toBeCloseTo(left, 2);
    expect(xs[1]).toBeCloseTo((left + right) / 2, 1);
    expect(xs[2]).toBeCloseTo(right, 2);
    await view.click();

    const [x, y] = await svgMarkCenter(card, 'circle[fill="#2563eb"]', 1);
    const host = card.locator('.stage-layer').first();
    const box = (await host.boundingBox())!;
    await page.mouse.click(box.x + x, box.y + y);
    await expect(page.locator('#readout')).toContainText('Clicked: series=time, key=1');
  });
});
