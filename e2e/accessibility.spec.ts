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
  'docs',
  'docs-narrow',
  'narrow',
  'react-narrow',
  'mobile-dialog',
  'forced-colors',
  'svg',
]) {
  test('accessibility ' + view, async ({ page, browserName }) => {
    if (view.endsWith('narrow') || view === 'mobile-dialog') {
      await page.setViewportSize({ width: 320, height: view === 'mobile-dialog' ? 640 : 700 });
    }
    if (view === 'forced-colors') await page.emulateMedia({ forcedColors: 'active' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(
      view.startsWith('react') ? '/react.html' : view.startsWith('docs') ? '/docs.html' : '/',
    );
    await expect(page.locator('canvas').first()).toBeAttached();
    if (['editor', 'display', 'palette', 'code', 'mobile-dialog', 'forced-colors'].includes(view)) {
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
    if (view === 'docs') {
      await page.getByRole('button', { name: 'Search documentation' }).click();
      await audit(page);
    }
    if (view === 'mobile-dialog') {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
      await page.locator('#grouped-bars [data-tab=display]').click();
      await audit(page);
    }
    if (view === 'forced-colors' && browserName === 'chromium') {
      const displayTab = page.locator('#grouped-bars [data-tab=display]');
      await page.locator('#grouped-bars [data-tab=data]').focus();
      await page.keyboard.press('ArrowRight');
      await expect(displayTab).toBeFocused();
      await expect(displayTab).toHaveCSS('outline-style', 'solid');
      const host = page.locator('#grouped-bars .stage-layer').first();
      await host.focus();
      await expect(host).toHaveCSS('outline-style', 'solid');
      await page.keyboard.press('Tab');
      const legendBtn = host.getByRole('button').first();
      await expect(legendBtn).toBeFocused();
      await expect(legendBtn).toHaveCSS('outline-style', 'solid');
    }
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
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const card = page.locator('#basic-line');
  const canvas = card.locator('canvas');
  await canvas.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  const tip = card.locator('.stage-layer [aria-hidden="true"]').filter({ hasText: /\d/ }).first();
  await expect(tip).toBeVisible();
  const message = await tip.innerText();
  await tip.hover();
  await expect(tip).toHaveText(message, { useInnerText: true });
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

test('live SVG shares pointer targets, keyboard selection and legend controls', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const card = page.locator('#grouped-bars');
  await card.getByRole('button', { name: 'Expand chart' }).click();
  await card.getByRole('button', { name: 'Show SVG' }).click();
  const host = card.locator('.stage-layer');
  const svg = host.locator(':scope > svg');
  await expect(host.locator('canvas')).toHaveCount(0);
  await expect(host).toHaveAccessibleName('Bar chart');
  await expect(svg).toHaveAttribute('aria-hidden', 'true');

  const bar = svg.locator('path[fill="#5AA5FF"]').first();
  const original = await bar.elementHandle();
  await bar.hover();
  await expect(bar).toHaveAttribute('stroke-width', '1.5');
  await expect(host.locator('div[aria-hidden="true"]').filter({ hasText: '85' })).toBeVisible();
  await bar.click();
  await expect(card).toHaveAttribute('data-click', 'y2025:0');
  await card.locator('h2').hover();
  await expect(svg.locator('path[opacity="0.35"]')).toHaveCount(7);
  await host.press('Home');
  const live = host.locator('[aria-live="polite"]');
  await expect(live).toHaveText('2025, Q1: 85, selected (1 of 8)');
  await host.press('Enter');
  await expect(live).toHaveText('2025, Q1: 85 (1 of 8)');
  // Leave keyboard hover so it no longer dims the other seven bars.
  await host.blur();
  await expect(svg.locator('path[opacity="0.35"]')).toHaveCount(0);
  expect(await bar.evaluate((node, old) => node === old, original)).toBe(true);
  await original.dispose();

  const button = host.getByRole('button', { name: '2025' });
  await button.press('Space');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(svg.locator('path[fill="#5AA5FF"]')).toHaveCount(0);
  await card.getByRole('button', { name: 'Show Canvas' }).click();
  await expect(svg).toHaveCount(0);
  await expect(host.locator('canvas')).toBeVisible();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
});

for (const slug of ['grouped-bars', 'donut-devices']) {
  test(
    'live values change once and clear on legend focus in ' + slug,
    async ({ page, browserName }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/?example=' + slug);
      const host = page.locator('#inspect .stage-layer');
      const live = host.locator('[aria-live="polite"]');
      await expect(live).toHaveAttribute('aria-atomic', 'true');
      const writes = await live.evaluateHandle((region) => {
        const messages: string[] = [];
        const observer = new MutationObserver((records) => {
          for (const record of records) messages.push(record.target.textContent ?? '');
        });
        observer.observe(region, { childList: true, characterData: true, subtree: true });
        return messages;
      });
      const bars = slug === 'grouped-bars';
      const first = bars ? '2025, Q1: 85 (1 of 8)' : 'Desktop: 48 (48%) (1 of 3)';
      const second = bars ? '2025, Q2: 110 (2 of 8)' : 'Mobile: 36 (36%) (2 of 3)';
      const last = bars ? '2026, Q4: 175 (8 of 8)' : 'Tablet: 16 (16%) (3 of 3)';
      await host.focus();
      for (const key of ['Home', 'Home', 'ArrowRight', 'End', 'Home', 'Enter', 'Space']) {
        await page.keyboard.press(key);
      }
      await page.keyboard.press(
        browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab',
      );
      const toggle = host.getByRole('button', { name: bars ? '2025' : 'Desktop', exact: true });
      await expect(toggle).toBeFocused();
      await expect(live).toBeEmpty();
      await page.keyboard.press('Space');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await page.keyboard.press('Enter');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(toggle).toBeFocused();
      // Returning to an unchanged point and toggling a legend must not replay its value.
      expect(await writes.jsonValue()).toEqual([
        first,
        second,
        last,
        first,
        first.replace(' (1 of', ', selected (1 of'),
        first,
        '',
      ]);
      await writes.dispose();
    },
  );

  test(
    'keyboard legend hides and restores every item in ' + slug,
    async ({ page, browserName }) => {
      await page.goto('/');
      const card = page.locator('#' + slug);
      await card.getByRole('button', { name: 'Expand chart' }).click();
      const host = card.locator('.stage-layer').first();
      const buttons = host.getByRole('button');
      await expect(buttons.first()).toHaveAttribute('aria-pressed', 'true');
      const names = slug === 'grouped-bars' ? ['2025', '2026'] : ['Desktop', 'Mobile', 'Tablet'];
      await expect(buttons).toHaveCount(names.length);
      await host.focus();
      for (const [i, name] of names.entries()) {
        await page.keyboard.press(
          browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab',
        );
        const button = buttons.nth(i);
        await expect(button).toBeFocused();
        await expect(host.getByRole('button', { name, exact: true, pressed: true })).toBeFocused();
        await page.keyboard.press('Space');
        await expect(host.getByRole('button', { name, exact: true, pressed: false })).toBeFocused();
        await expect(button).toHaveAttribute('aria-pressed', 'false');
        await expect(button).toBeFocused();
      }
      await page.keyboard.press('Enter');
      await expect(buttons.last()).toHaveAttribute('aria-pressed', 'true');
      await expect(card.locator('.error')).toBeEmpty();
    },
  );
}

test('higher contrast colors can be applied and restored', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const card = page.locator('#stacked-bars');
  await card.getByRole('button', { name: 'Expand chart' }).click();
  await card.locator('[data-tab=palette]').click();
  const colors = card.locator('.colors input[type=color]');
  const first = await colors.first().inputValue();
  await card.getByRole('button', { name: 'High contrast on white' }).click();
  await expect(colors.first()).not.toHaveValue(first);
  const palette = await colors.evaluateAll((nodes) =>
    nodes.map((node) => (node as HTMLInputElement).value),
  );
  expect(palette).toHaveLength(10);
  const levels = palette.map((hex) => {
    const [r, g, b] = hex
      .slice(1)
      .match(/../g)!
      .map((pair) => {
        const c = parseInt(pair, 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05;
  });
  for (const [i, level] of levels.entries()) {
    const next = levels[(i + 1) % levels.length]!;
    expect(1.05 / level).toBeGreaterThanOrEqual(4.5);
    expect(Math.max(level, next) / Math.min(level, next)).toBeGreaterThanOrEqual(3);
  }
  // Verify that the tested fills actually touch in the rendered first stack.
  await card.getByRole('button', { name: 'Show SVG' }).click();
  const svg = card.locator('.stage-layer > svg');
  const segments = palette
    .slice(0, 3)
    .map((color) => svg.locator(`:is(rect,path)[fill="${color}" i]:not([width="10"])`).first());
  const boxes = [];
  for (const segment of segments) {
    await expect(segment).toBeVisible();
    boxes.push((await segment.boundingBox())!);
  }
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i]!.x).toBeCloseTo(boxes[0]!.x, 1);
    expect(boxes[i]!.y + boxes[i]!.height).toBeCloseTo(boxes[i - 1]!.y, 1);
  }
  // Compare the composited Canvas interiors to the same three opaque SVG fills.
  const surface = (await svg.boundingBox())!;
  const centers = boxes.map((box) => ({
    x: (box.x + box.width / 2 - surface.x) / surface.width,
    y: (box.y + box.height / 2 - surface.y) / surface.height,
  }));
  await card.getByRole('button', { name: 'Show Canvas' }).click();
  const pixels = await card.locator('canvas').evaluate((canvas: HTMLCanvasElement, points) => {
    const ctx = canvas.getContext('2d')!;
    return points.map(({ x, y }) => {
      const { data } = ctx.getImageData(x * canvas.width, y * canvas.height, 1, 1);
      return '#' + Array.from(data, (v) => v.toString(16).padStart(2, '0')).join('');
    });
  }, centers);
  expect(pixels).toEqual(palette.slice(0, 3).map((color) => color + 'ff'));
  await card.getByRole('button', { name: 'Restore palette' }).click();
  await expect(colors.first()).toHaveValue(first);
});

test('Venn counts remain readable and target the same overlap on SVG and Canvas', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const card = page.locator('#venn-overlap');
  await card.getByRole('button', { name: 'Expand chart' }).click();
  await card.locator('[data-tab=palette]').click();
  await card.getByRole('button', { name: 'High contrast on white' }).click();
  await card.getByRole('button', { name: 'Show SVG' }).click();
  const svg = card.locator('.stage-layer > svg');
  const count = svg.locator('text').filter({ hasText: /^11$/ });
  await expect(count).toHaveAttribute('fill', '#334155');
  const label = await count.evaluate((text) => {
    const rect = text.previousElementSibling!;
    const bounds = rect.getBoundingClientRect();
    const surface = text.closest('svg')!.getBoundingClientRect();
    return {
      fill: rect.getAttribute('fill'),
      x: (bounds.left + 1.5 - surface.left) / surface.width,
      y: (bounds.top + bounds.height / 2 - surface.top) / surface.height,
    };
  });
  expect(label.fill).toBe('#ffffff');
  const bounds = (await count.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(card).toHaveAttribute('data-hover', 'skills:5');
  await card.getByRole('button', { name: 'Show Canvas' }).click();
  const canvas = card.locator('canvas');
  // Sample the padding inside the label, away from glyphs and rounded corners.
  const pixel = await canvas.evaluate(
    (el: HTMLCanvasElement, { x, y }) =>
      Array.from(el.getContext('2d')!.getImageData(x * el.width, y * el.height, 1, 1).data),
    label,
  );
  expect(pixel).toEqual([255, 255, 255, 255]);
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + label.x * box.width, box.y + label.y * box.height);
  await expect(card).toHaveAttribute('data-hover', 'skills:5');
});

test('hover content fits at 320 CSS pixels with enlarged values', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const card = page.locator('#basic-line');
  const canvas = card.locator('canvas');
  await canvas.scrollIntoViewIfNeeded();
  await page.addStyleTag({
    content:
      '#basic-line .stage-layer div[aria-hidden=true] {font-size: 24px !important; max-width: 120px !important;}',
  });
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const tip = card.locator('.stage-layer div[aria-hidden=true]').filter({ hasText: /\d/ }).first();
  await expect(tip).toBeVisible();
  // Measure glyphs separately from the transparent pointer bridge outside the box.
  const overflow = await tip.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let excess = Math.max(-rect.left, rect.right - innerWidth);
    while (walker.nextNode()) {
      range.selectNodeContents(walker.currentNode);
      const text = range.getBoundingClientRect();
      excess = Math.max(
        excess,
        rect.left - text.left,
        text.right - rect.right,
        rect.top - text.top,
        text.bottom - rect.bottom,
      );
    }
    return excess;
  });
  expect(overflow).toBeLessThanOrEqual(1);
  await tip.hover();
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('Chromium exposes legend toggles and live point values to assistive technology', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Native accessibility tree inspection requires CDP');
  await page.goto('/');
  const card = page.locator('#grouped-bars');
  await card.getByRole('button', { name: 'Expand chart' }).click();
  const host = card.locator('.stage-layer').first();
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Accessibility.enable');
    const tree = async () =>
      (await session.send('Accessibility.getFullAXTree')).nodes.filter((n) => !n.ignored);
    await host.focus();
    await host.press('Home');
    const live = host.locator('[aria-live=polite]');
    await expect(live).toHaveText(/85.*\(1 of /);
    const message = await live.innerText();
    await expect
      .poll(async () => {
        const nodes = await tree();
        const text = nodes.find((n) => n.role?.value === 'StaticText' && n.name?.value === message);
        const region = nodes.find((n) => n.nodeId === text?.parentId);
        return region?.properties?.find((p) => p.name === 'live')?.value.value;
      })
      .toBe('polite');
    await page.keyboard.press('Tab');
    const pressed = async () =>
      (await tree())
        .find(
          (n) =>
            n.role?.value === 'button' &&
            n.name?.value === '2025' &&
            n.properties?.some((p) => p.name === 'focused' && p.value.value),
        )
        ?.properties?.find((p) => p.name === 'pressed')?.value.value;
    await expect.poll(pressed).toBe('true');
    await page.keyboard.press('Space');
    await expect.poll(pressed).toBe('false');
    await page.keyboard.press('Enter');
    await expect.poll(pressed).toBe('true');

    // Verify chart host roleDescription, label, and description in AX tree.
    const chartNode = (await tree()).find(
      (n) =>
        (n.role?.value === 'group' || n.role?.value === 'region') &&
        n.properties?.some(
          (p) => p.name.toLowerCase() === 'roledescription' && p.value.value === 'chart',
        ),
    );
    expect(chartNode?.name?.value).toBeTruthy();

    // Verify React Demo 4 exposes semantic table/columnheader/row/cell roles.
    await page.goto('/react.html');
    await page.locator('#demo-hook summary').click();
    await expect(page.locator('#demo-hook table')).toBeVisible();
    await expect
      .poll(async () => {
        const roles = new Set((await tree()).map((n) => n.role?.value));
        return ['table', 'columnheader', 'row', 'cell'].every((r) => roles.has(r));
      })
      .toBe(true);
  } finally {
    await session.detach();
  }
});

test('WCAG 1.4.12 text spacing keeps gallery and expanded dialog accessible without overflow', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('canvas').first()).toBeAttached();
  await page.addStyleTag({
    content: `
      * { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
      p { margin-bottom: 2em !important; }
    `,
  });
  await audit(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.locator('#grouped-bars [data-action=expand]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await audit(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('keyboard drilldown enters a treemap branch with Enter and exits with Backspace', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const card = page.locator('#treemap');
  await card.locator('[data-action=code]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const code = card.getByLabel('Chart code');
  const next = (await code.inputValue()).replace(
    /type:\s*['"]treemap['"]/,
    'type: "treemap", drilldown: true',
  );
  expect(next).toContain('drilldown: true');
  await code.fill(next);
  await expect(card.locator('.error')).toBeEmpty();
  const host = card.locator('.stage-layer').first();
  await host.focus();
  // Wait for debounced code auto-apply before testing keyboard drilldown.
  await expect(async () => {
    await host.press('Home');
    const live = host.locator('[aria-live="polite"]');
    await expect(live).toHaveText(/\(1 of 7\)/);
    await host.press('Enter');
    await host.press('Home');
    await expect(live).toHaveText(/\(1 of 3\)/);
  }).toPass({ timeout: 5000 });
  const live = host.locator('[aria-live="polite"]');
  await host.press('Backspace');
  await host.press('Home');
  await expect(live).toHaveText(/\(1 of 7\)/);
});

test('data editor retains focus inside the dialog when deleting rows or slices', async ({
  page,
}) => {
  await page.goto('/');
  for (const slug of ['grouped-bars', 'donut-devices']) {
    const card = page.locator('#' + slug);
    await card.getByRole('button', { name: 'Expand chart' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const firstDelete = dialog.locator('.table-scroll button.delete').first();
    await firstDelete.focus();
    await page.keyboard.press('Enter');
    const staysInDialog = await page.evaluate(() => {
      const dlg = document.querySelector('dialog[open]');
      const active = document.activeElement;
      return Boolean(dlg && active && active !== document.body && dlg.contains(active));
    });
    expect(staysInDialog).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});

test('representative chart families expose clean live keyboard announcements', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const expected: ReadonlyArray<[string, RegExp]> = [
    ['hexbin-density', /^Bin 1: \d+ \(1 of \d+\)$/],
    ['contour-density', /^Level 1: .+ \(1 of \d+\)$/],
    ['sankey', /: .+ \(1 of \d+\)$/],
    ['heatmap', /: .+ \(1 of \d+\)$/],
    ['gantt-roadmap', /: .+ \(1 of \d+\)$/],
  ];
  for (const [slug, pattern] of expected) {
    const card = page.locator('#' + slug);
    await card.getByRole('button', { name: 'Expand chart' }).click();
    const host = card.locator('.stage-layer').first();
    await host.focus();
    await host.press('Home');
    const live = host.locator('[aria-live="polite"]');
    await expect(live).toHaveText(pattern);
    const text = await live.innerText();
    expect(text).not.toMatch(/\b(?:undefined|NaN)\b|\[object /);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  }
});

test('accessibility of archived documentation', async ({ page }) => {
  await page.goto('/docs.html?version=0.16.0');
  await expect(page.locator('h1')).toHaveText('Ordinate v0.16.0');
  await audit(page);
});
