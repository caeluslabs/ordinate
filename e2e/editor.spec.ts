import { expect, test, type Locator, type Page } from '@playwright/test';
import { examples } from '../apps/playground/src/examples.js';

async function open(page: Page, id: string) {
  const card = page.locator('#' + id);
  await card.getByRole('button', { name: 'Expand chart' }).click();
  const tab = (name: string) => card.getByRole('tab', { name, exact: true }).click();
  const action = (name: string) => card.getByRole('button', { name, exact: true });
  const rows = card.locator('.table-scroll tbody tr');
  const code = card.getByLabel('Chart code');
  const svg = card.locator('.stage-layer > svg');
  return { card, tab, action, rows, code, svg };
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.card[data-rendered-revision]')).toHaveCount(examples.length);
});

// Rounded bars are SVG paths. Square segments are rects, as are the 10px legend swatches.
function bars(svg: Locator, fill: string) {
  return svg.locator(`:is(rect,path)[fill="${fill}"]:not([width="10"][height="10"])`);
}

test('lists all bar variants and preserves horizontal scales when adding a dataset', async ({
  page,
}) => {
  await page.getByRole('button', { name: /^Bar / }).click();
  await expect(page.locator('#grid .card:visible h2')).toHaveText([
    'Grouped bars',
    'Basic bar',
    'Stacked bars',
    'Positive and negative bars',
    'Bullet chart',
  ]);
  const { action, svg, card } = await open(page, 'basic-bars');
  await action('Horizontal').click();
  await action('Show SVG').click();
  const first = bars(svg, '#5AA5FF');
  await expect(first).toHaveCount(5);
  const search = (await first.first().boundingBox())!;
  const email = (await first.last().boundingBox())!;
  expect(search.x).toBeCloseTo(email.x, 1);
  expect(search.y).toBeLessThan(email.y);
  expect(search.width / email.width).toBeCloseTo(420 / 95, 2);
  await action('Add dataset').click();
  await card.getByLabel('Series 2, Search').fill('210');
  const added = bars(svg, '#F06565');
  await expect(added).toHaveCount(5);
  await expect
    .poll(
      async () =>
        (await added.first().boundingBox())!.width / (await first.first().boundingBox())!.width,
    )
    .toBeCloseTo(0.5, 2);
});

test('stacks delivery counts without normalizing monthly totals', async ({ page }) => {
  const { action, svg } = await open(page, 'stacked-bars');
  await action('Show SVG').click();
  const standard = bars(svg, '#5AA5FF');
  const express = bars(svg, '#F06565');
  const pickup = bars(svg, '#FFB454');
  for (const segment of [standard, express, pickup]) await expect(segment).toHaveCount(6);
  const a = (await standard.first().boundingBox())!;
  const b = (await express.first().boundingBox())!;
  const c = (await pickup.first().boundingBox())!;
  expect(a.x).toBeCloseTo(b.x, 1);
  expect(b.x).toBeCloseTo(c.x, 1);
  expect(a.y).toBeCloseTo(b.y + b.height, 1);
  expect(b.y).toBeCloseTo(c.y + c.height, 1);
  const june = (await pickup.last().boundingBox())!;
  expect((a.y + a.height - c.y) / (a.y + a.height - june.y)).toBeCloseTo(141 / 239, 2);
});

test('scales monthly counts to 100%, validates edits and recalculates after removal', async ({
  page,
}) => {
  const { card, svg, action } = await open(page, 'stacked-bars');
  await action('100%').click();
  await action('Show SVG').click();
  await expect(svg.getByText('Share (%)')).toBeVisible();
  const standard = bars(svg, '#5AA5FF');
  const pickup = bars(svg, '#FFB454');
  await expect(pickup).toHaveCount(6);
  const top = (await pickup.first().boundingBox())!.y;
  const bottomBar = (await standard.first().boundingBox())!;
  const total = bottomBar.y + bottomBar.height - top;
  expect((await pickup.last().boundingBox())!.y).toBeCloseTo(top, 1);
  const share = async () => (await standard.first().boundingBox())!.height / total;
  expect(await share()).toBeCloseTo(85 / 141, 2);
  const input = card.getByLabel('Standard, Jan');
  await input.fill('-8');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(await share()).toBeCloseTo(85 / 141, 2);
  await input.fill('28');
  await expect.poll(share).toBeCloseTo(1 / 3, 2);
  await action('Remove Express').click();
  await expect.poll(share).toBeCloseTo(28 / 44, 2);
  await action('Undo').click();
  await expect.poll(share).toBeCloseTo(1 / 3, 2);
  await input.fill('0');
  await card.getByLabel('Express, Jan').fill('0');
  await card.getByLabel('Pickup, Jan').fill('0');
  await expect(pickup).toHaveCount(5);
  await expect(card.locator('.error')).toBeEmpty();
});

test('anchors gains and losses at zero and keeps both signs and gaps when randomized', async ({
  page,
}) => {
  const { action, svg, rows } = await open(page, 'positive-negative-bars');
  await action('Show SVG').click();
  const marks = bars(svg, '#5AA5FF');
  await expect(marks).toHaveCount(8);
  const baseline = (await svg.locator('path[stroke-dasharray]').boundingBox())!;
  const zero = baseline.y + baseline.height / 2;
  const gain = (await marks.first().boundingBox())!;
  const loss = (await marks.nth(2).boundingBox())!;
  expect(gain.y + gain.height).toBeCloseTo(zero, 1);
  expect(loss.y).toBeCloseTo(zero, 1);
  await rows.first().locator('.numeric').fill('');
  // Exercise the fallback when the random generator draws only positive values.
  await page.evaluate(() => {
    Math.random = () => 0.9;
  });
  await action('Randomize data').click();
  const data = await rows
    .locator('input.numeric')
    .evaluateAll((cells) => cells.map((el) => (el as HTMLInputElement).value));
  expect(data[0]).toBe('');
  expect(data.some((value) => Number(value) < 0)).toBe(true);
  expect(data.some((value) => Number(value) > 0)).toBe(true);
  await expect(marks).toHaveCount(7);
});

test('short examples expose real gaps and aligned stacked datasets with editable values', async ({
  page,
}) => {
  const gaps = await open(page, 'isolated-points');
  await expect(gaps.rows).toHaveCount(12);
  const missing = gaps.rows.nth(4).locator('input.numeric');
  await expect(missing).toHaveValue('');
  await gaps.action('Show SVG').click();
  const markers = gaps.svg.locator('circle[fill="#5AA5FF"]');
  await expect(markers).toHaveCount(10);
  await missing.fill('21');
  await expect(markers).toHaveCount(11);
  await missing.fill('');
  await expect(markers).toHaveCount(10);
  await gaps.action('Randomize data').click();
  await expect(missing).toHaveValue('');
  await gaps.action('Close example').click();
  const stack = await open(page, 'stacked-areas');
  await expect(stack.rows).toHaveCount(12);
  await stack.action('Show SVG').click();
  const upper = stack.svg.locator('path[fill="#F06565"]');
  const original = await upper.getAttribute('d');
  await stack.card.getByLabel('Online, Feb').fill('99');
  await expect(upper).not.toHaveAttribute('d', original!);
  await stack.tab('Code');
  await expect(stack.code).toHaveValue(/32, 99, 40/);
});

for (let start = 0; start < examples.length; start += 4)
  test(
    'table edits, add, remove, undo and reset stay in sync on every example (batch ' +
      (start / 4 + 1) +
      ')',
    async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      for (const example of examples.slice(start, start + 4)) {
        await test.step(example.title, async () => {
          const { card, tab, code, rows, action } = await open(page, example.slug);
          const first = rows.first().locator('input.numeric').first();
          const initial = await first.inputValue();
          await expect(action('Undo')).toBeDisabled();
          await first.fill('34');
          await first.press('Control+z');
          await expect(first).toHaveValue(initial);
          await page.keyboard.press('Control+Shift+z');
          await expect(first).toHaveValue('34');
          await tab('Code');
          const edited = await code.inputValue();
          await action('Add dataset').click();
          const added = await code.inputValue();
          expect(added).not.toEqual(edited);
          await action('Remove dataset').click();
          await action('Undo').click();
          await expect(code).toHaveValue(added);
          await action('Redo').click();
          await tab('Data');
          await expect(first).toHaveValue('34');
          await action('Reset').click();
          await expect(first).toHaveValue(initial);
          await action('Undo').click();
          await expect(first).toHaveValue('34');
          await action('Randomize data').click();
          await expect(action('Redo')).toBeDisabled();
          await expect(card.locator('.error')).toBeEmpty();
          await action('Close example').click();
        });
      }
      expect(errors).toEqual([]);
    },
  );

test('edits shared records and percentages and removes a specific column without losing other data', async ({
  page,
}) => {
  const { card, tab, action, code, rows } = await open(page, 'dual-axis-performance');
  await card.getByLabel('Margin, Jan').fill('53.5');
  await rows.first().locator('input').first().fill('January');
  await action('Add dataset').click();
  await card.getByLabel('Margin 2, January').fill('29');
  await action('Remove Margin').click();
  await tab('Code');
  await expect(code).toHaveValue(/month: "January"/);
  await expect(code).toHaveValue(/margin2: 0.29/);
  await expect(code).not.toHaveValue(/\bmargin:/);
  await action('Undo').click();
  await expect(code).toHaveValue(/margin: 0.535/);
  await tab('Data');
  await expect(card.getByLabel('Margin 2, January')).toHaveValue('29');
});

test('palette edits recolor slices and upcoming datasets, remain scoped, and can be undone', async ({
  page,
}) => {
  const { card, action, tab, svg, code } = await open(page, 'donut-devices');
  await action('Show SVG').click();
  await tab('Palette');
  const hex = card.getByLabel('Hex color 1', { exact: true });
  const slices = svg.locator('path[fill-rule="evenodd"]');
  await hex.fill('bad');
  await expect(hex).toHaveAttribute('aria-invalid', 'true');
  await expect(slices.first()).toHaveAttribute('fill', '#5AA5FF');
  await hex.fill('#122334');
  await expect(slices.first()).toHaveAttribute('fill', '#122334');
  await card.getByLabel('Pick color 4').fill('#334455');
  await action('Add dataset').click();
  await expect(slices.last()).toHaveAttribute('fill', '#334455');
  await action('Restore palette').click();
  await expect(slices.first()).toHaveAttribute('fill', '#5AA5FF');
  await action('Undo').click();
  await tab('Code');
  await expect(code).toHaveValue(/#122334/);
  await expect(code).toHaveValue(/#334455/);
  await tab('Data');
  await action('Remove Mobile').click();
  await expect(slices).toHaveCount(3);
  await expect(code).toBeHidden();
  await action('Remove dataset').click();
  await action('Remove dataset').click();
  await expect(action('Remove dataset')).toBeDisabled();
  await expect(slices).toHaveCount(1);
  await action('Close example').click();
  const other = await open(page, 'line-area');
  await other.tab('Palette');
  await expect(other.card.getByLabel('Hex color 1', { exact: true })).toHaveValue('#5AA5FF');
});

test('scrolls Code with the wheel and keeps highlighting and line numbers aligned', async ({
  page,
}) => {
  const { card, tab, code } = await open(page, 'dual-axis-performance');
  await tab('Code');
  const preview = card.locator('.code-area pre');
  const numbers = card.locator('.code-area .numbers');
  await code.hover();
  await page.mouse.wheel(0, 800);
  await expect.poll(() => code.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const top = await code.evaluate((el) => el.scrollTop);
  await expect(preview).toHaveJSProperty('scrollTop', top);
  await expect(numbers).toHaveJSProperty('scrollTop', top);

  await code.fill(`// ${'wide line '.repeat(15)}\n${await code.inputValue()}`);
  await code.press('Control+Enter');
  await code.hover();
  await page.mouse.wheel(240, 0);
  await expect.poll(() => code.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect(preview).toHaveJSProperty('scrollLeft', await code.evaluate((el) => el.scrollLeft));
  await expect(numbers).toHaveJSProperty('scrollLeft', 0);
});

for (let start = 0; start < examples.length; start += 4)
  test(
    'edited examples can be pasted back into Code with their datasets and colors intact (batch ' +
      (start / 4 + 1) +
      ')',
    async ({ page }) => {
      for (const example of examples.slice(start, start + 4)) {
        await test.step(example.title, async () => {
          const { card, action, tab, code, rows } = await open(page, example.slug);
          await action('Add dataset').click();
          await rows.first().locator('.numeric').last().fill('33');
          await tab('Palette');
          await card.getByLabel('Hex color 1', { exact: true }).fill('16a085');
          await tab('Code');
          const source = await code.inputValue();
          await action('Reset').click();
          await expect(code).not.toHaveValue(source);
          await code.fill(source);
          await code.press('Control+Enter');
          await expect(card.locator('.code-status')).toContainText('Live preview');
          await tab('Data');
          await expect(rows.first().locator('.numeric').last()).toHaveValue('33');
          await tab('Palette');
          await expect(card.getByLabel('Hex color 1', { exact: true })).toHaveValue('#16A085');
          await action('Close example').click();
        });
      }
    },
  );

test('code editor maps syntax and chart errors to lines and preserves the last valid preview', async ({
  page,
}) => {
  const { card, action, tab, code, svg, rows } = await open(page, 'line-area');
  await action('Show SVG').click();
  await tab('Code');
  const status = card.locator('.code-status');
  const original = await code.inputValue();
  const valid = original.replace('95, 148', '451, 148').replace('smooth: true', 'smooth: false');
  await code.fill(valid);
  await expect(status).toContainText('Live preview');
  await expect(card.getByLabel('Curve')).toHaveValue('linear');
  await expect(svg.locator('path[stroke="#5AA5FF"]')).not.toHaveAttribute('d', / C /);
  const before = await svg.innerHTML();
  for (const [source, line] of [
    ['{\n  type: "line",\n  data: [1, 2, }\n}', 3],
    ['{\n type: "line",\n data: [1,2],\n smooth: "yes"\n}', 4],
    ['{\n type:"pie", data:[1,2],\n style:{ borderRadius:-1 }\n}', 3],
    ['{\n type:"line",\n data:[1,2],\n palette:["not-a-color"]\n}', 4],
    ['{\n type:"bar",\n data: [1, alert(1)]\n}', 3],
  ] as const) {
    await code.fill(source);
    await expect(status).toContainText('Line ' + line + ',');
    await expect(card.locator('.code-line.fault')).toHaveCount(1);
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    expect(await svg.innerHTML()).toEqual(before);
  }
  await action('Revert').click();
  await expect(code).toHaveValue(valid);
  await tab('Data');
  await expect(rows.first().locator('.numeric')).toHaveValue('451');
  await action('Undo').click();
  await expect(rows.first().locator('.numeric')).toHaveValue('95');
  await tab('Code');
  await code.fill("{type: 'bar', labels: ['A','B'], data: [32, 44]}");
  await expect(status).toContainText('Live preview');
  await tab('Data');
  await expect(rows).toHaveCount(2);
  await action('Add dataset').click();
  await expect(rows.first().locator('.numeric')).toHaveCount(2);
  await tab('Code');
  await code.fill("{type: 'pie', labels: ['A','B'], data: [4, 6]}");
  await expect(status).toContainText('Live preview');
  await tab('Data');
  await action('Add dataset').click();
  await expect(rows).toHaveCount(3);
  await action('Remove A').click();
  await expect(rows.first().locator('.numeric')).toHaveValue('6');
});

test('Basic line changes x spacing without losing edited values, dates or run names', async ({
  page,
}) => {
  await expect(page.locator('#grid .card')).toHaveCount(examples.length);
  await page.getByRole('searchbox').fill('time axis');
  await expect(page.locator('#grid .card:visible')).toHaveId('basic-line');
  const { action, rows, svg, card, tab } = await open(page, 'basic-line');
  await expect(action('Category')).toHaveAttribute('aria-pressed', 'true');
  await action('Show SVG').click();
  const marks = svg.locator('circle[fill="#5AA5FF"]');
  const gapRatio = () =>
    marks.evaluateAll((nodes) => {
      const xs = nodes.map((n) => Number(n.getAttribute('cx')));
      return (xs[1]! - xs[0]!) / (xs[2]! - xs[1]!);
    });
  await expect(marks).toHaveCount(7);
  await expect.poll(gapRatio).toBeCloseTo(1, 2);
  const label = rows.first().locator('input').first();
  const value = rows.first().locator('.numeric').first();
  await label.fill('Baseline');
  await value.fill('31');
  await action('Add dataset').click();
  await action('Time').click();
  // The first two elapsed intervals are 29h 43m and 10h.
  await expect.poll(gapRatio).toBeCloseTo((29 * 60 + 43) / 600, 2);
  await expect(value).toHaveValue('31');
  await expect(svg.locator('circle[fill="#F06565"]')).toHaveCount(7);
  await label.fill('2026-01-01T03:00');
  await action('Category').click();
  await expect(label).toHaveValue('Baseline');
  await expect.poll(gapRatio).toBeCloseTo(1, 2);
  await action('Undo').click();
  await expect(action('Time')).toHaveAttribute('aria-pressed', 'true');
  await expect(label).toHaveValue('2026-01-01T03:00');
  await tab('Display');
  await card.getByRole('slider', { name: 'Data points' }).fill('15');
  await action('Category').click();
  await tab('Data');
  await expect(rows.last().locator('input').first()).toHaveValue('Run 15');
  await action('Time').click();
  await expect(rows).toHaveCount(15);
  await expect(label).toHaveValue('2026-01-01T03:00');
  await action('Reset').click();
  await expect(action('Category')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(7);
  await expect(label).toHaveValue('Run 1');
  await expect(card.locator('.error')).toBeEmpty();
});

test('preserves UTC points, rejects invalid cells and keeps the editor within narrow screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 810 });
  const { card, rows, tab, code, action } = await open(page, 'basic-line');
  await action('Time').click();
  const input = rows.nth(1).locator('input[type=datetime-local]');
  await input.fill('2026-01-02T12:12');
  await rows.nth(1).locator('.numeric').fill('abc');
  await expect(card.locator('.field-error:visible')).toContainText('finite number');
  await tab('Code');
  await expect(code).toHaveValue(new RegExp(String(Date.UTC(2026, 0, 2, 12, 12))));
  await code.fill((await code.inputValue()).replace('14, 20, 16', '14, 45, 16'));
  await expect(card.locator('.code-status')).toContainText('Live preview');
  await tab('Data');
  await expect(rows.nth(1).locator('.numeric')).toHaveValue('45');
  await action('Add dataset').click();
  for (const name of ['Data', 'Display', 'Palette', 'Code']) {
    await tab(name);
    expect(await page.locator('#inspect').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  }
});

test('finds chart variations and updates multi-line curves and fills in the preview and code', async ({
  page,
}) => {
  const search = page.getByRole('searchbox');
  await search.fill('100% stacked');
  await expect(page.locator('#grid .card:visible h2')).toHaveText([
    'Stacked bars',
    'Stacked areas',
  ]);
  await search.fill('multiple lines');
  const { card, action, svg, tab, code } = await open(page, 'multiple-lines');
  await action('Show SVG').click();
  const fills = svg.locator('path[fill]:not([fill="none"])');
  await expect(fills).toHaveCount(0);
  await card.getByLabel('Area fill').check();
  await expect(fills).toHaveCount(3);
  await card.getByLabel('Curve').selectOption('smooth');
  await expect(svg.locator('path[stroke="#5AA5FF"]').first()).toHaveAttribute('d', / C /);
  await tab('Code');
  expect((await code.inputValue()).match(/smooth: true/g)).toHaveLength(3);
  await card.getByLabel('Area fill').uncheck();
  await expect(fills).toHaveCount(0);
  await action('Undo').click();
  await expect(fills).toHaveCount(3);
  await expect(card.getByLabel('Area fill')).toBeChecked();
});

test('rotates percentage stacks, keeping the right labels, grid and normalized shares', async ({
  page,
}) => {
  const { card, tab, action, svg, code } = await open(page, 'stacked-bars');
  await action('100%').click();
  await action('Horizontal').click();
  await action('Show SVG').click();
  const first = bars(svg, '#5AA5FF');
  const last = bars(svg, '#FFB454');
  await expect(last).toHaveCount(6);
  const a = (await first.first().boundingBox())!;
  const b = (await last.first().boundingBox())!;
  const c = (await last.last().boundingBox())!;
  expect(b.x + b.width).toBeCloseTo(c.x + c.width, 1);
  expect(a.width / (b.x + b.width - a.x)).toBeCloseTo(85 / 141, 2);
  await tab('Code');
  await expect(code).toHaveValue(/x: \{[^}]*title: "Share \(%\)"/);
  await action('Add dataset').click();
  expect((await code.inputValue()).match(/orientation: "horizontal"/g)).toHaveLength(4);
  expect((await code.inputValue()).match(/stackMode: "percent"/g)).toHaveLength(4);
  await action('Vertical').click();
  await expect(code).toHaveValue(/y: \{[^}]*title: "Share \(%\)"/);
  await action('Normal').click();
  await expect(svg.getByText('Share (%)')).toHaveCount(0);
  await expect(card.locator('.error')).toBeEmpty();
});

test('applies percentage stacking to areas and rejects negative data without damaging the chart', async ({
  page,
}) => {
  const { card, action, svg, rows } = await open(page, 'stacked-areas');
  const value = rows.first().locator('.numeric').first();
  await value.fill('-2');
  await action('100%').click();
  await expect(action('Normal')).toHaveAttribute('aria-pressed', 'true');
  await expect(card.locator('.error')).toContainText('non-negative');
  await value.fill('32');
  await action('100%').click();
  await action('Show SVG').click();
  await expect(svg.getByText('Share (%)')).toBeVisible();
  const top = svg.locator('circle[fill="#F06565"]');
  await expect(top).toHaveCount(12);
  const heights = await top.evaluateAll((items) => items.map((item) => item.getAttribute('cy')));
  expect(new Set(heights).size).toBe(1);
  await action('Undo').click();
  await expect(svg.getByText('Share (%)')).toHaveCount(0);
  await expect(card.locator('.error')).toBeEmpty();
});

test('changes display settings and bar radius with undo, reset and live export', async ({
  page,
}) => {
  const { card, action, tab, svg, code } = await open(page, 'grouped-bars');
  await tab('Display');
  await action('Show SVG').click();
  await expect(svg.getByText('2025')).toBeVisible();
  await card.getByRole('switch', { name: 'Legend' }).uncheck();
  await expect(svg.getByText('2025')).toHaveCount(0);
  await card.getByRole('switch', { name: 'Grid lines' }).uncheck();
  await card.getByRole('switch', { name: 'Animation' }).uncheck();
  await card.getByRole('slider', { name: 'Corner radius' }).fill('0');
  await expect(svg.locator('rect[fill="#5AA5FF"]')).toHaveCount(4);
  await tab('Code');
  await expect(code).toHaveValue(/animation: false/);
  await expect(code).toHaveValue(/grid: false/);
  await action('Undo').click();
  await expect(svg.locator('path[fill="#5AA5FF"]')).toHaveCount(4);
  await action('Reset').click();
  await expect(svg.getByText('2025')).toBeVisible();
  await tab('Display');
  for (const name of ['Legend', 'Grid lines', 'Animation'])
    await expect(card.getByRole('switch', { name })).toBeChecked();
  await action('Horizontal').click();
  const bar = (await bars(svg, '#5AA5FF').first().boundingBox())!;
  expect(bar.width).toBeGreaterThan(bar.height);
});

for (let start = 0; start < examples.length; start += 4)
  test(
    'restores hidden rows after resizing, adding and removing datasets on every chart (batch ' +
      (start / 4 + 1) +
      ')',
    async ({ page }) => {
      for (const example of examples.slice(start, start + 4)) {
        await test.step(example.title, async () => {
          const { card, action, rows, tab } = await open(page, example.slug);
          const count = await rows.count();
          const points = card.getByRole('slider', { name: 'Data points' });
          if (
            ['Pie', 'Hierarchy', 'Flow', 'Geo'].includes(example.category) ||
            [
              'bullet-kpis',
              'calendar-heatmap',
              'gantt-roadmap',
              'parallel-coordinates',
              'product-timeline',
              'streamgraph-traffic',
            ].includes(example.slug)
          ) {
            await tab('Display');
            await expect(points).toHaveCount(0);
            await expect(card.getByRole('switch', { name: 'Grid lines' })).toHaveCount(0);
          } else if (
            ['dense-zoom', 'violin-distributions', 'hexbin-density', 'contour-density'].includes(
              example.slug,
            )
          ) {
            await tab('Display');
            await expect(points).toHaveCount(0);
          } else {
            await rows.last().locator('.numeric').first().fill('33');
            await tab('Display');
            await expect(points).toHaveValue(String(count));
            const minimum = example.category === 'Radar' ? 3 : 2;
            await points.fill(String(minimum));
            await tab('Data');
            await expect(rows).toHaveCount(minimum);
            await action('Add dataset').click();
            await tab('Display');
            await points.fill(String(count));
            await tab('Data');
            await expect(rows).toHaveCount(count);
            await expect(rows.last().locator('.numeric').first()).toHaveValue('33');
            await expect(rows.last().locator('.numeric').last()).not.toHaveValue('');
            await action('Remove dataset').click();
            await expect(card.locator('.error')).toBeEmpty();
          }
          await action('Close example').click();
        });
      }
    },
  );

test('extends the basic line and keeps data synchronized when points are hidden', async ({
  page,
}) => {
  const { card, tab, rows, action, svg, code } = await open(page, 'basic-line');
  await tab('Display');
  const slider = card.getByRole('slider', { name: 'Data points' });
  await slider.fill('15');
  await action('Show SVG').click();
  const marks = svg.locator('circle[fill="#5AA5FF"]');
  await expect(marks).toHaveCount(15);
  await tab('Data');
  await rows.last().locator('.numeric').fill('89');
  await tab('Display');
  await slider.fill('3');
  await tab('Code');
  await expect(code).not.toHaveValue(/Run 15/);
  await expect(marks).toHaveCount(3);
  await action('Undo').click();
  await expect(marks).toHaveCount(15);
  await tab('Data');
  await expect(card.getByLabel('Response time (ms), Run 15')).toHaveValue('89');
  await action('Reset').click();
  await expect(rows).toHaveCount(7);
});

test('area opacity changes the fill in Canvas and SVG without fading the line or its markers', async ({
  page,
}) => {
  const { card, tab, action, svg, code } = await open(page, 'line-area');
  await tab('Display');
  const opacity = card.getByRole('slider', { name: 'Area opacity' });
  await expect(opacity).toHaveValue('14');
  const canvas = card.locator('canvas');
  // Inside the filled region, well below the line. Count solid palette pixels so
  // the test is independent of which gridlines and tick labels are present.
  const solidPixels = () =>
    canvas.evaluate((node: HTMLCanvasElement) => {
      const image = node
        .getContext('2d')!
        .getImageData(Math.floor(node.width * 0.53), Math.floor(node.height * 0.75), 8, 8).data;
      let solid = 0;
      for (let i = 0; i < image.length; i += 4) {
        if (image[i] === 90 && image[i + 1] === 165 && image[i + 2] === 255 && image[i + 3] === 255)
          solid++;
      }
      return solid;
    });
  await opacity.fill('100');
  await expect.poll(solidPixels).toBe(64);
  await opacity.fill('0');
  await expect.poll(solidPixels).toBe(0);
  await action('Show SVG').click();
  const fill = svg.locator('path[fill="#5AA5FF"]');
  await expect(fill).toHaveAttribute('opacity', '0');
  await expect(svg.locator('path[stroke="#5AA5FF"]')).toHaveCSS('opacity', '1');
  await expect(svg.locator('circle[fill="#5AA5FF"]')).toHaveCount(12);
  await action('Undo').click();
  await expect(opacity).toHaveValue('100');
  await expect(fill).toHaveAttribute('opacity', '1');
  await action('Redo').click();
  await expect(opacity).toHaveValue('0');
  await opacity.fill('57');
  await tab('Code');
  await expect(code).toHaveValue(/area: \{ style: \{ opacity: 0.57 \} \}/);
  await action('Reset').click();
  await expect(fill).toHaveAttribute('opacity', '0.14');
});

test('stacked areas retain opacity through percentage stacking, new datasets and fill toggles', async ({
  page,
}) => {
  const { card, tab, action, svg } = await open(page, 'stacked-areas');
  await tab('Display');
  const opacity = card.getByRole('slider', { name: 'Area opacity' });
  await expect(opacity).toHaveAttribute('aria-valuetext', '42%');
  await opacity.fill('67');
  await action('100%').click();
  await action('Add dataset').click();
  await action('Show SVG').click();
  const filled = svg.locator('path[opacity="0.67"]');
  await expect(filled).toHaveCount(3);
  const toggle = card.getByRole('switch', { name: 'Area fill' });
  await toggle.uncheck();
  await expect(opacity).toBeHidden();
  await expect(filled).toHaveCount(0);
  await toggle.check();
  await expect(opacity).toHaveValue('67');
  await expect(filled).toHaveCount(3);
  await action('Reset').click();
  await expect(opacity).toHaveValue('42');
});

test('area opacity follows Code, preserves custom colors and only edits filled lines', async ({
  page,
}) => {
  const { card, tab, action, code, svg } = await open(page, 'basic-line');
  await tab('Display');
  const opacity = card.getByRole('slider', { name: 'Area opacity' });
  await expect(opacity).toHaveCount(0);
  await card.getByRole('switch', { name: 'Area fill' }).check();
  await expect(opacity).toHaveValue('14');
  await tab('Code');
  await code.fill(`{labels:['A','B','C'],series:[
    {type:'line', data:[1,4,2],area:{style:{fill:'#118855',opacity:0.31}}},
    {type:'line', data:[2,3,5],area:true},
    {type:'line', data:[1,2,3]}
  ]}`);
  await expect(card.locator('.code-status')).toContainText('Live preview');
  await tab('Display');
  await expect(opacity).toHaveAttribute('aria-valuetext', 'Mixed');
  await opacity.fill('78');
  await action('Show SVG').click();
  await expect(svg.locator('path[opacity="0.78"]')).toHaveCount(2);
  await expect(svg.locator('path[fill="#118855"]')).toHaveAttribute('opacity', '0.78');
  await action('Undo').click();
  await expect(svg.locator('path[fill="#118855"]')).toHaveAttribute('opacity', '0.31');
  await expect(svg.locator('path[opacity="0.15"]')).toHaveCount(1);
});

test('scatter edits independent X and Y values and restores shape, radius and opacity', async ({
  page,
}) => {
  await page.getByRole('button', { name: /^Scatter / }).click();
  await expect(page.locator('#grid .card:visible h2')).toHaveText([
    'Basic scatter',
    'Multiple scatter',
    'Bubble',
    'Hexbin chart',
  ]);
  const { card, tab, action, svg, code } = await open(page, 'multiple-scatter');
  await action('Show SVG').click();
  const bike = svg.locator('circle[fill="#5AA5FF"]').nth(1);
  const van = svg.locator('path[fill="#F06565"]').first();
  const x = await bike.getAttribute('cx');
  const y = await bike.getAttribute('cy');
  const path = await van.getAttribute('d');
  const xCell = card.getByLabel('Bike, X 2', { exact: true });
  await xCell.fill('3.5');
  await expect(bike).not.toHaveAttribute('cx', x!);
  await expect(bike).toHaveAttribute('cy', y!);
  await expect(van).toHaveAttribute('d', path!);
  const yCell = card.getByLabel('Bike, Y 2', { exact: true });
  await yCell.fill('');
  await expect(yCell).toHaveAttribute('aria-invalid', 'true');
  await yCell.fill('16');
  await expect(bike).not.toHaveAttribute('cy', y!);
  await expect(van).toHaveAttribute('d', path!);
  await tab('Display');
  await card.getByLabel('Point radius').fill('8');
  await card.getByLabel('Point opacity').fill('44');
  await expect(bike).toHaveAttribute('r', '8');
  await expect(van).toHaveAttribute('opacity', '0.44');
  const shape = card.getByLabel('Point shape');
  await expect(shape).toHaveValue('mixed');
  await shape.selectOption('square');
  await expect(svg.locator('path[fill="#5AA5FF"]')).toHaveCount(18);
  await expect(van).toHaveAttribute('d', /H.*V/);
  await action('Undo').click();
  await expect(shape).toHaveValue('mixed');
  await expect(bike).toBeVisible();
  await tab('Code');
  await expect(code).toHaveValue(/\[3\.5, 16\]/);
  await expect(code).toHaveValue(/opacity: 0\.44/);
  await tab('Data');
  await action('Remove Bike').click();
  await expect(card.getByLabel('Van, X 1', { exact: true })).toHaveValue('0.7');
  await expect(card.locator('.error')).toBeEmpty();
});

test('scatter accepts pasted series without IDs or shared row counts', async ({ page }) => {
  const { card, tab, code, rows, action, svg } = await open(page, 'basic-scatter');
  await tab('Code');
  await code.fill(
    "{series:[{type:'scatter',data:[[1,3]]},{type:'scatter',data:[[2,4],[4,2],[5,6]]}]}",
  );
  await expect(card.locator('.code-status')).toContainText('Live preview');
  await tab('Data');
  await expect(rows).toHaveCount(3);
  await expect(rows.last().locator('input')).toHaveCount(2);
  await rows.last().locator('input').last().fill('12');
  await action('Add dataset').click();
  await action('Show SVG').click();
  await expect(svg.locator('circle')).toHaveCount(7);
  await card.getByLabel('Point shape').selectOption('diamond');
  await expect(svg.locator('path[fill="#FFB454"]')).toHaveCount(3);
  await tab('Code');
  await expect(code).toHaveValue(/\[5, 12\]/);
  await expect(card.locator('.error')).toBeEmpty();
});

test('bubble size edits preserve area ratios, dataset colors and undo', async ({ page }) => {
  const { card, action, svg, tab } = await open(page, 'bubble');
  await action('Show SVG').click();
  const points = svg.locator('circle[fill="#5AA5FF"]');
  await expect(points.first()).toHaveAttribute('r', '6');
  const size = card.getByLabel('Leads, Size 1', { exact: true });
  await size.fill('-1');
  await expect(size).toHaveAttribute('aria-invalid', 'true');
  await size.fill('0');
  await expect(points).toHaveCount(9);
  await size.fill('24');
  await expect(points.first()).toHaveAttribute('r', '12');
  await tab('Display');
  await card.getByLabel('Max radius').fill('27');
  await expect(points.first()).toHaveAttribute('r', '18');
  await tab('Data');
  await action('Add dataset').click();
  const added = svg.locator('circle[fill="#F06565"]');
  await expect(added).toHaveCount(10);
  await action('Remove Leads').click();
  await expect(size).toHaveCount(0);
  await action('Undo').click();
  await expect(size).toHaveValue('24');
  await expect(added).toHaveCount(10);
  await expect(card.locator('.error')).toBeEmpty();
});

test('custom bubbles keep record metadata during size edits', async ({ page }) => {
  const { card, code, rows, tab } = await open(page, 'bubble');
  await tab('Code');
  await code.fill(
    "{type:'scatter',id:'s',encode:{x:'x',y:'y',size:'n'},data:[{x:1,y:2,n:3},{x:2,y:3,n:4,note:'keep me'}]}",
  );
  await expect(card.locator('.code-status')).toContainText('Live preview');
  await tab('Data');
  await rows.last().locator('.numeric').last().fill('17');
  await tab('Display');
  await expect(card.getByRole('slider', { name: 'Data points' })).toHaveCount(0);
  await tab('Code');
  await expect(code).toHaveValue(/n: 17/);
  await expect(code).toHaveValue(/keep me/);
});

test('radar edits scores and controls shared scale, fill, grid, and undo', async ({ page }) => {
  const { card, action, svg, tab, code } = await open(page, 'radar');
  await action('Show SVG').click();
  const vertex = svg.locator('circle[fill="#5AA5FF"]').first();
  const cy = await vertex.getAttribute('cy');
  const score = card.getByLabel('Atlas, Quality');
  await score.fill('101');
  await expect(score).toHaveAttribute('aria-invalid', 'true');
  await score.fill('55');
  await expect(vertex).not.toHaveAttribute('cy', cy!);
  await expect(svg.locator('path[stroke="#5AA5FF"]')).toHaveAttribute('d', /Z$/);
  await tab('Display');
  const max = card.getByLabel('Scale maximum');
  const previous = await vertex.getAttribute('cy');
  await max.fill('120');
  await max.press('Tab');
  await expect(vertex).not.toHaveAttribute('cy', previous!);
  await card.getByRole('slider', { name: 'Area opacity' }).fill('32');
  await expect(svg.locator('path[opacity="0.32"]')).toHaveCount(2);
  await card.getByRole('switch', { name: 'Grid lines' }).uncheck();
  await expect(svg.locator('path')).toHaveCount(4);
  await card.getByRole('switch', { name: 'Area fill' }).uncheck();
  await expect(svg.locator('path')).toHaveCount(2);
  await action('Undo').click();
  await expect(svg.locator('path[opacity="0.32"]')).toHaveCount(2);
  await tab('Code');
  await expect(code).toHaveValue(/max: 120/);
  await expect(code).toHaveValue(/grid: false/);
  await expect(card.locator('.error')).toBeEmpty();
});

test('heatmap edits a shared scale, distinguishes missing cells and restores its palette', async ({
  page,
}) => {
  const { card, tab, action, svg } = await open(page, 'heatmap');
  await action('Show SVG').click();
  const cell = card.getByLabel('Thu, 14:00');
  const gap = svg.getByText('—', { exact: true });
  await expect(gap).toHaveCount(1);
  await cell.fill('0');
  await expect(gap).toHaveCount(0);
  await cell.fill('125');
  await expect(svg.getByText('125', { exact: true })).toHaveCount(1);
  await tab('Palette');
  const low = card.getByLabel('Hex color 1', { exact: true });
  const original = await low.inputValue();
  await low.fill('#123456');
  await expect(svg.locator('rect[fill="#123456"]').first()).toBeVisible();
  await action('Restore palette').click();
  await expect(low).toHaveValue(original);
  await tab('Display');
  await expect(card.getByRole('switch', { name: 'Grid lines' })).toHaveCount(0);
  await card.getByRole('switch', { name: 'Legend' }).click();
  await expect(svg.getByText('125', { exact: true })).toHaveCount(0);
  await action('Undo').click();
  await expect(svg.getByText('125', { exact: true })).toHaveCount(1);
});

test('time zoom and pan change the exported view and reset without editing data', async ({
  page,
}) => {
  const { card, action, svg, rows } = await open(page, 'basic-line');
  await action('Time').click();
  const canvas = card.locator('canvas');
  const positions = async () => {
    await action('Show SVG').click();
    const circles = svg.locator('circle[fill="#5AA5FF"]');
    await expect(circles).toHaveCount(7);
    const xs = await circles.evaluateAll((nodes) => nodes.map((n) => Number(n.getAttribute('cx'))));
    await action('Show Canvas').click();
    return xs;
  };
  const initial = await positions();
  const bounds = (await canvas.boundingBox())!;
  const x = bounds.x + bounds.width / 2,
    y = bounds.y + bounds.height / 2;
  const wheel = async (deltaY: number) =>
    canvas.evaluate(
      (el, params) =>
        !el.dispatchEvent(new WheelEvent('wheel', { ...params, bubbles: true, cancelable: true })),
      { clientX: x, clientY: y, deltaY },
    );
  expect(await wheel(100)).toBe(false);
  expect(await wheel(-400)).toBe(true);
  const zoomed = await positions();
  expect(zoomed[6]! - zoomed[0]!).toBeGreaterThan(initial[6]! - initial[0]!);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 65, y, { steps: 4 });
  await page.mouse.up();
  const moved = await positions();
  expect(moved[3]! - zoomed[3]!).toBeCloseTo(65, 0);
  await action('Reset zoom').click();
  expect(await positions()).toEqual(initial);
  await card.locator('.stage-layer').first().press('+');
  expect((await positions())[0]).toBeLessThan(initial[0]!);
  await card.locator('.stage-layer').first().press('0');
  expect(await positions()).toEqual(initial);
  await expect(rows).toHaveCount(7);
  await action('Category').click();
  expect(await wheel(-400)).toBe(false);
  await expect(action('Reset zoom')).toHaveCount(0);
});

test('live streaming appends single and batch points within the ring buffer window', async ({
  page,
}) => {
  await page.getByRole('searchbox').fill('live stream');
  await expect(page.locator('#grid .card:visible')).toHaveId('live-streaming');
  const { card, tab, code, action, svg } = await open(page, 'live-streaming');
  const reading = card.locator('.stream-reading');
  await expect(reading).toHaveText('24 / 60 pts');
  await tab('Code');
  await expect(code).toHaveValue(/stream: \{ maxPoints: 60 \}/);

  await action('Show SVG').click();
  const initialSvg = await svg.innerHTML();
  await card.getByRole('button', { name: '+1', exact: true }).click();
  await expect(reading).toHaveText('25 / 60 pts');
  await expect.poll(() => svg.innerHTML()).not.toEqual(initialSvg);

  await card.getByRole('button', { name: '+10', exact: true }).click();
  await expect(reading).toHaveText('35 / 60 pts');
  for (let i = 0; i < 3; i++) await card.getByRole('button', { name: '+10', exact: true }).click();
  await expect(reading).toHaveText('60 / 60 pts');

  const rev = Number(await card.getAttribute('data-rendered-revision'));
  await action('Start stream').click();
  await expect(action('Pause stream')).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(async () => Number(await card.getAttribute('data-rendered-revision')))
    .toBeGreaterThan(rev);
  await action('Pause stream').click();
  await expect(action('Start stream')).toHaveAttribute('aria-pressed', 'false');

  await tab('Display');
  const windowInput = card.getByLabel('Stream window');
  await windowInput.fill('40');
  await windowInput.press('Tab');
  await tab('Code');
  await expect(code).toHaveValue(/maxPoints: 40/);

  await action('Reset').click();
  await expect(reading).toHaveText('24 / 60 pts');
  await expect(code).toHaveValue(/maxPoints: 60/);
  await expect(card.locator('.error')).toBeEmpty();
});

test('dense zoom presets navigate a 5,000-point signal and reset cleanly', async ({ page }) => {
  await page.getByRole('searchbox').fill('dense');
  await expect(page.locator('#grid .card:visible')).toHaveId('dense-zoom');
  const { card, tab, code, action, svg, rows } = await open(page, 'dense-zoom');
  await expect(rows).toHaveCount(40);
  await expect(card.locator('.data-note')).toContainText('1–40 of 5000');
  const reading = card.locator('.zoom-reading');
  await expect(reading).toHaveText('Full view');

  await action('Show SVG').click();
  // Reused elements may acquire attributes in a different order after a zoom.
  const initialSvg = await svg.evaluateHandle((node) => node.cloneNode(true));
  const restored = () => svg.evaluate((node, initial) => node.isEqualNode(initial), initialSvg);
  await expect(svg.locator('circle[fill="#5AA5FF"]')).toHaveCount(0);

  await action('Spike 1').click();
  await expect(reading).toContainText('1,150');
  await expect(reading).toContainText('1,400');
  await expect.poll(restored).toBe(false);

  await action('Deep 500×').click();
  await expect(reading).toContainText('1,245');
  await expect(svg.locator('circle[fill="#5AA5FF"]')).not.toHaveCount(0);

  await action('Reset zoom').click();
  await expect(reading).toHaveText('Full view');
  await expect.poll(restored).toBe(true);
  await initialSvg.dispose();

  await tab('Code');
  const source = await code.inputValue();
  expect(source).toContain('// ... 4,992 more points');
  expect(source.length).toBeLessThan(1500);
  await code.fill(source.replace('title: "Amplitude"', 'title: "Volts"'));
  await code.press('Control+Enter');
  await expect(card.locator('.code-status')).toContainText('Live preview');
  await expect(svg.getByText('Volts')).toBeVisible();
  await tab('Data');
  await expect(card.locator('.data-note')).toContainText('1–40 of 5000');
  await expect(card.locator('.error')).toBeEmpty();
});

for (const slug of ['treemap', 'sunburst', 'sankey']) {
  test(slug + ' renders in both modes and accepts edits in Code', async ({ page }) => {
    const { card, tab, action, code, svg } = await open(page, slug);
    await expect(card.locator('.stage-layer > canvas')).toBeVisible();
    await action('Show SVG').click();
    await expect(svg).toBeVisible();
    const mark = slug === 'treemap' ? 'rect[fill="#5AA5FF"]' : 'path[fill="#5AA5FF"]';
    await expect(svg.locator(mark).first()).toBeVisible();
    await tab('Code');
    const original = await code.inputValue();
    const value = slug === 'sankey' ? '45' : '42';
    expect(original).toContain(value);
    const before = await svg.innerHTML();
    await code.fill(original.replace(value, '72'));
    await expect.poll(() => svg.innerHTML()).not.toBe(before);
    await expect(card.locator('.error')).toBeEmpty();
    await action('Reset').click();
    await expect(code).toHaveValue(original);
  });
}

for (const slug of ['treemap', 'sunburst', 'sankey']) {
  test(
    slug + ' edits weights and removes complete branches or flows down to one',
    async ({ page }) => {
      const { card, action, rows, tab, code } = await open(page, slug);
      const flow = slug === 'sankey';
      const first = rows.first().locator('.numeric');
      await expect(rows).toHaveCount(flow ? 4 : 7);
      await expect(rows.first()).toContainText(flow ? 'Solar → Grid' : 'Digital › Web');
      await first.fill(flow ? '0' : '-1');
      await expect(first).toHaveAttribute('aria-invalid', 'true');
      await first.fill('24');
      await tab('Code');
      const original = await code.inputValue();
      await action('Add dataset').click();
      await expect(code).toHaveValue(flow ? /Node 6/ : /Group 4/);
      await action('Remove dataset').click();
      await expect(code).toHaveValue(original);
      for (let i = 0; i < (flow ? 3 : 2); i++) await action('Remove dataset').click();
      await expect(action('Remove dataset')).toBeDisabled();
      await expect(code).not.toHaveValue(flow ? /Wind|Homes|Industry/ : /Retail|Services/);
      await action('Add dataset').click();
      await action('Randomize data').click();
      await tab('Data');
      await expect(rows).toHaveCount(flow ? 2 : 4);
      await expect(card.locator('.error')).toBeEmpty();
    },
  );
}

test('sunburst keeps all division and product labels readable in the card and dialog', async ({
  page,
}) => {
  const card = page.locator('#sunburst');
  await page.locator('[data-mode=svg]').click();
  const labels = card.locator('.stage-layer svg text');
  const verify = async () => {
    await expect(labels).toHaveCount(10);
    for (const name of ['Services', 'Support', 'Training']) {
      await expect(card.locator('.stage-layer').getByText(name, { exact: true })).toBeVisible();
    }
    const boxes = await labels.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().toJSON()),
    );
    for (const [i, box] of boxes.entries()) {
      for (const other of boxes.slice(i + 1)) {
        expect(
          box.right <= other.left ||
            box.left >= other.right ||
            box.bottom <= other.top ||
            box.top >= other.bottom,
        ).toBe(true);
      }
    }
  };
  await verify();
  await card.getByRole('button', { name: 'Expand chart' }).click();
  await verify();
});
