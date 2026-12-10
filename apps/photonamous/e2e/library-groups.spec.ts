import { expect, test, type Locator, type Page } from './test';
import { withExif } from './exif';
import { filterButton, filterRow, generatedJpeg, importFiles, openFilterPanel, tickFilter, tiles } from './library';

/**
 * The gallery's groups and its filter panel, wired through the browser
 * (what is grouped, and the label rules, are unit-tested in
 * src/library): sections with headers in the grid, the arrows across a
 * section's end, tabs and their More menu, the Groups as switch, the
 * Filter button's words, and on a phone the bar, its drawer and the jump
 * chips. Twelve photos over six months, newest first: March 2025 has four,
 * February two (the X100VI's), January three, then one each for December,
 * November and October 2024.
 */

test.use({ actionTimeout: 15_000 });

const PHOTOS = [
  { name: 'm03-a.jpg', at: '2025-03-20' },
  { name: 'm03-b.jpg', at: '2025-03-15' },
  { name: 'm03-c.jpg', at: '2025-03-10' },
  { name: 'm03-d.jpg', at: '2025-03-05' },
  { name: 'm02-a.jpg', at: '2025-02-20', model: 'X100VI' },
  { name: 'm02-b.jpg', at: '2025-02-10', model: 'X100VI' },
  { name: 'm01-a.jpg', at: '2025-01-20' },
  { name: 'm01-b.jpg', at: '2025-01-15' },
  { name: 'm01-c.jpg', at: '2025-01-10' },
  { name: 'm12.jpg', at: '2024-12-10' },
  { name: 'm11.jpg', at: '2024-11-10' },
  { name: 'm10.jpg', at: '2024-10-10' },
];

const cell = (page: Page, name: string) => page.locator(`[role="gridcell"][title="${name}"]`);
const grid = (page: Page) => page.getByRole('grid', { name: 'Photos' });

async function openLibrary(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible({ timeout: 15_000 });
  const files = [];
  for (const [i, p] of PHOTOS.entries()) {
    const jpeg = await generatedJpeg(page, i * 30, 160, 120);
    files.push({ name: p.name, buffer: withExif(jpeg, { capturedAt: `${p.at}T10:00:00`, make: 'FUJIFILM', model: p.model ?? 'X-T5' }) });
  }
  await importFiles(page, files);
  await page.getByRole('navigation', { name: 'Library' }).getByRole('button', { name: /^All photos/ }).click();
  await expect(tiles(page)).toHaveCount(PHOTOS.length);
}

/** Groups the grid from a wide window's Group menu ("Month", "No groups"…). */
async function groupBy(page: Page, choice: string): Promise<void> {
  await filterRow(page).getByRole('button', { name: /^Group/ }).click();
  await page.getByRole('menu', { name: 'Group by' }).getByRole('menuitemradio', { name: choice, exact: true }).click();
  await expect(page.getByRole('menu', { name: 'Group by' })).toHaveCount(0);
}

/** The tiles' titles row by row, as the grid draws them (a section's header row has no tiles). */
function drawnRows(page: Page): Promise<string[][]> {
  return grid(page).evaluate((el) =>
    [...el.querySelectorAll('[role="row"]')]
      .map((row) => [...row.querySelectorAll<HTMLElement>('[role="gridcell"][title]')].map((c) => c.title))
      .filter((row) => row.length > 0),
  );
}

async function expectKeyMovesTo(page: Page, from: string, key: string, to: string): Promise<void> {
  await cell(page, from).click();
  await expect(cell(page, from)).toBeFocused();
  await page.keyboard.press(key);
  await expect(cell(page, to)).toBeFocused();
  await expect(cell(page, to)).toHaveAttribute('aria-selected', 'true');
}

function section(page: Page, title: string): Locator {
  return grid(page).getByRole('rowgroup').filter({ has: page.getByRole('heading', { level: 2, name: title }) });
}

test('grouped by month: a section per month with its header, Select all, a pinned header, and the arrows across', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibrary(page);
  await expect(filterRow(page).getByRole('button', { name: /^Group/ })).toHaveAccessibleName('Group');
  await groupBy(page, 'Month');
  await expect(filterRow(page).getByRole('button', { name: /^Group/ })).toHaveAccessibleName(/^Group ?Month$/);

  // A header per month, newest first, each with its count; the grid counts its header rows as rows.
  await expect(grid(page).getByRole('heading', { level: 2 })).toHaveText(['March 2025', 'February 2025', 'January 2025', 'December 2024', 'November 2024', 'October 2024']);
  await expect(section(page, 'March 2025').getByText('4 photos', { exact: true })).toBeVisible();
  await expect(section(page, 'February 2025').getByText('2 photos', { exact: true })).toBeVisible();
  const rows = await drawnRows(page);
  expect(rows.flat()).toEqual(PHOTOS.map((p) => p.name));
  // Each section starts on a row of its own.
  for (const first of ['m03-a.jpg', 'm02-a.jpg', 'm01-a.jpg', 'm12.jpg', 'm11.jpg', 'm10.jpg']) expect(rows.some((row) => row[0] === first)).toBe(true);
  await expect(grid(page)).toHaveAttribute('aria-rowcount', String(rows.length + 6));

  // Select all in a header selects that section's photos alone.
  await cell(page, 'm10.jpg').click();
  await section(page, 'January 2025').getByRole('button', { name: 'Select all 3 in January 2025' }).click();
  await expect(page.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(3);
  for (const name of ['m01-a.jpg', 'm01-b.jpg', 'm01-c.jpg']) await expect(cell(page, name)).toHaveAttribute('aria-selected', 'true');

  // The arrows go on across a section's end: Right from its last photo to the next one's first, Left back.
  await expectKeyMovesTo(page, 'm03-d.jpg', 'ArrowRight', 'm02-a.jpg');
  await expectKeyMovesTo(page, 'm02-a.jpg', 'ArrowLeft', 'm03-d.jpg');
  // Down from a section's last row is the next section's first row; Up from a first row, the section before's last row.
  // In the same column, or the last photo of a row too short for it.
  const rowOf = (name: string) => rows.findIndex((row) => row.includes(name));
  const below = (name: string) => {
    const next = rows[rowOf(name) + 1] ?? [];
    return next[Math.min(rows[rowOf(name)]?.indexOf(name) ?? 0, next.length - 1)] ?? '';
  };
  const above = (name: string) => {
    const before = rows[rowOf(name) - 1] ?? [];
    return before[Math.min(rows[rowOf(name)]?.indexOf(name) ?? 0, before.length - 1)] ?? '';
  };
  await expectKeyMovesTo(page, 'm03-d.jpg', 'ArrowDown', below('m03-d.jpg'));
  expect(['m02-a.jpg', 'm02-b.jpg']).toContain(below('m03-d.jpg'));
  await expectKeyMovesTo(page, 'm02-b.jpg', 'ArrowDown', below('m02-b.jpg'));
  expect(below('m02-b.jpg')).toMatch(/^m01-/);
  await expectKeyMovesTo(page, 'm01-a.jpg', 'ArrowUp', above('m01-a.jpg'));
  expect(above('m01-a.jpg')).toMatch(/^m02-/);
  await expectKeyMovesTo(page, 'm02-a.jpg', 'ArrowUp', above('m02-a.jpg'));
  expect(above('m02-a.jpg')).toMatch(/^m03-/);

  // Big tiles: the grid scrolls, and the header of the section in view stays pinned at the top.
  await page.getByRole('slider', { name: 'Thumbnail size' }).fill('360');
  await grid(page).evaluate((el) => el.scrollTo(0, 160));
  const gridTop = (await grid(page).boundingBox())?.y ?? 0;
  const marchHead = page.getByRole('row').filter({ has: page.getByRole('heading', { level: 2, name: 'March 2025' }) });
  await expect.poll(async () => Math.abs(((await marchHead.boundingBox())?.y ?? -100) - gridTop)).toBeLessThan(2);
  await expect(cell(page, 'm03-a.jpg')).not.toBeInViewport({ ratio: 1 });
});

test('groups as tabs: All, a group alone, the More menu at a narrow width, and back to sections', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibrary(page);
  // No grouping, no Groups as.
  const groupsAs = page.getByRole('radiogroup', { name: 'Groups as' });
  await expect(groupsAs).toHaveCount(0);
  await groupBy(page, 'Month');
  await expect(groupsAs.getByRole('radio', { name: 'Sections' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('tablist', { name: 'Groups' })).toHaveCount(0);

  await groupsAs.getByRole('radio', { name: 'Tabs' }).click();
  const strip = page.getByRole('tablist', { name: 'Groups' });
  await expect(strip.getByRole('tab').first()).toHaveAccessibleName(/^All ?12$/);
  await expect(strip.getByRole('tab', { selected: true })).toHaveAccessibleName(/^All/);
  // All: every photo, in its sections.
  await expect(tiles(page)).toHaveCount(PHOTOS.length);
  await expect(grid(page).getByRole('heading', { level: 2 })).toHaveCount(6);

  // A group's tab ("Feb 2025", heard as February 2025): its photos alone, no headers in the grid, and its count and Select all under the strip.
  await strip.getByRole('tab', { name: /^February 2025/ }).click();
  await expect(tiles(page)).toHaveCount(2);
  await expect(grid(page).getByRole('heading', { level: 2 })).toHaveCount(0);
  await page.getByRole('button', { name: 'Select all 2 in February 2025' }).click();
  await expect(page.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(2);
  await strip.getByRole('tab', { name: /^All/ }).click();
  await expect(tiles(page)).toHaveCount(PHOTOS.length);

  // Narrow: the tabs that do not fit are in N more, at the strip's end.
  await page.setViewportSize({ width: 800, height: 800 });
  const more = page.getByRole('button', { name: /^\d+ more$/ });
  await expect(more).toBeVisible();
  const hidden = Number(((await more.textContent()) ?? '').replace(/\D.*$/, ''));
  const shownTabs = await strip.getByRole('tab').count();
  expect(hidden).toBeGreaterThan(0);
  expect(shownTabs - 1 + hidden).toBe(6);
  await more.click();
  const menu = page.getByRole('menu', { name: 'More groups' });
  await expect(menu.getByRole('menuitemradio')).toHaveCount(hidden);
  // The last group, picked from the menu, takes the last tab's place: N stays the same.
  await menu.getByRole('menuitemradio', { name: /^October 2024/ }).click();
  await expect(menu).toHaveCount(0);
  await expect(strip.getByRole('tab').last()).toHaveAccessibleName(/^October 2024/);
  await expect(strip.getByRole('tab').last()).toHaveAttribute('aria-selected', 'true');
  await expect(strip.getByRole('tab')).toHaveCount(shownTabs);
  await expect(more).toHaveText(new RegExp(`^${hidden} more`));
  await expect(tiles(page)).toHaveCount(1);
  await expect(cell(page, 'm10.jpg')).toBeVisible();

  // Back to sections: the strip goes, and every photo is back under its header.
  await page.setViewportSize({ width: 1280, height: 800 });
  await groupsAs.getByRole('radio', { name: 'Sections' }).click();
  await expect(strip).toHaveCount(0);
  await expect(tiles(page)).toHaveCount(PHOTOS.length);
  await expect(grid(page).getByRole('heading', { level: 2 })).toHaveCount(6);
});

test('the Filter button says what is set: one value, N selected, N filters; Clear all', async ({ page }) => {
  test.setTimeout(120_000);
  await openLibrary(page);
  await expect(filterButton(page)).toHaveAccessibleName('Filter');
  const panel = await openFilterPanel(page);
  const clear = panel.getByRole('button', { name: 'Clear all filters' });
  await expect(clear).toHaveAttribute('aria-disabled', 'true');

  // One value: its name.
  await tickFilter(panel, 'Camera', /^X100VI/);
  await expect(filterButton(page)).toHaveAccessibleName('Filter: Camera, X100VI');
  await expect(filterButton(page)).toHaveText(/^X100VI/);
  await expect(tiles(page)).toHaveCount(2);
  // Two values of one kind: "2 selected", on the button and the kind's tab.
  await tickFilter(panel, 'Camera', /^X-T5/);
  await expect(filterButton(page)).toHaveAccessibleName('Filter: Camera, 2 selected');
  await expect(panel.getByRole('tab', { name: /^Camera ?2 selected$/ })).toBeVisible();
  await expect(tiles(page)).toHaveCount(PHOTOS.length);
  // Two kinds: "2 filters".
  await tickFilter(panel, 'Edits', /^Not edited/);
  await expect(filterButton(page)).toHaveAccessibleName('Filter: 2 filters');
  await expect(filterButton(page)).toHaveText(/^2 filters/);

  // Clear all clears every kind and keeps the panel open, then is off.
  await expect(clear).not.toHaveAttribute('aria-disabled', 'true');
  await clear.click();
  await expect(panel).toBeVisible();
  await expect(clear).toHaveAttribute('aria-disabled', 'true');
  await expect(filterButton(page)).toHaveAccessibleName('Filter');
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(0);
});

/**
 * The filter panel sits against the narrow Filter button, which is all
 * the width it gets unless it asks for more: it must be as wide as its two
 * panes, every row of the chosen kind showing its name and its count
 * inside it, with the details panel beside the grid or not.
 */
test('the filter panel shows every row whole, the details panel open and closed', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openLibrary(page);
  const details = page.getByRole('complementary', { name: 'Details' });
  for (const isOpen of [false, true]) {
    if ((await details.isVisible()) !== isOpen) await page.getByRole('button', { name: /^Details/ }).click();
    await expect(details).toBeVisible({ visible: isOpen });
    const panel = await openFilterPanel(page);
    // A filter set, as when the panel is opened to change one.
    await tickFilter(panel, 'Edits', /^Not edited/);
    for (const kind of ['Rating', 'Edits', 'Camera']) {
      await panel.getByRole('tab', { name: new RegExp(`^${kind}`) }).click();
      const rows = panel.getByRole('tabpanel').locator('label');
      expect(await rows.count()).toBeGreaterThan(1);
      const problems = await panel.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const out: string[] = [];
        for (const row of el.querySelectorAll('[role="tabpanel"] label')) {
          const name = row.querySelector('input + span');
          const count = row.lastElementChild;
          for (const [what, part] of [['name', name], ['count', count]] as const) {
            if (!(part instanceof HTMLElement)) {
              out.push(`${row.textContent}: no ${what}`);
              continue;
            }
            const r = part.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (r.width < 1 || r.left < box.left || r.right > box.right) out.push(`${part.textContent}: ${what} outside the panel`);
            else if (part.scrollWidth > part.clientWidth + 1) out.push(`${part.textContent}: ${what} cut off`);
            else if (hit === null || !part.contains(hit)) out.push(`${part.textContent}: ${what} covered`);
          }
        }
        return out;
      });
      expect(problems, `${kind}, details ${isOpen ? 'open' : 'closed'}`).toEqual([]);
    }
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  }
});

test.describe('on a phone', () => {
  test('the bar opens the drawer on its tab, the tabs switch in place, and a pressed chip is marked', async ({ page }) => {
    test.setTimeout(180_000);
    await openLibrary(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const bar = page.getByRole('group', { name: 'Filter, group and order' });
    await expect(bar.getByRole('button')).toHaveText(['Filter', 'Group', /^Order: Date.*Newest first$/]);
    await expect(page.getByRole('navigation', { name: 'Jump to a group' })).toHaveCount(0);

    // Group opens the drawer on its tab; a grouping is picked there.
    await bar.getByRole('button', { name: /^Group/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Filter, group and order' });
    const tabs = drawer.getByRole('tablist', { name: 'Filter, group and order' });
    await expect(tabs.getByRole('tab', { selected: true })).toHaveAccessibleName(/^Group ?No groups$/);
    await drawer.getByRole('radiogroup', { name: 'Group by' }).getByRole('radio', { name: 'Month' }).click();
    await expect(tabs.getByRole('tab', { selected: true })).toHaveAccessibleName(/^Group ?By month$/);

    // The tabs switch without closing it: Order lists the orders, the chosen one with its two directions.
    await tabs.getByRole('tab', { name: /^Order/ }).click();
    const orders = drawer.getByRole('radiogroup', { name: 'Order by' });
    await expect(orders.getByRole('radio', { name: /^Date taken/ })).toHaveAttribute('aria-checked', 'true');
    const directions = drawer.getByRole('group', { name: 'Direction' });
    await expect(directions.getByRole('button', { name: 'Newest first' })).toHaveAttribute('aria-pressed', 'true');
    await directions.getByRole('button', { name: 'Oldest first' }).click();
    await expect(tabs.getByRole('tab', { selected: true })).toHaveAccessibleName(/^Order ?Date.*Oldest first$/);
    await directions.getByRole('button', { name: 'Newest first' }).click();
    // Filter lists the kinds, each with what it is set to.
    await tabs.getByRole('tab', { name: /^Filter/ }).click();
    await expect(drawer.getByRole('button', { name: /^Camera ?Any$/ })).toBeVisible();
    await drawer.getByRole('button', { name: /^Show 12 photos$/ }).click();
    await expect(drawer).toHaveCount(0);
    await expect(bar.getByRole('button', { name: /^Group/ })).toHaveText(/By month$/);

    // A chip per month; the one at the top of the grid is marked. Pressing the last marks it, though its header cannot reach the top.
    const chips = page.getByRole('navigation', { name: 'Jump to a group' }).getByRole('button');
    await expect(chips).toHaveCount(6);
    await expect(chips.first()).toHaveAttribute('aria-current', 'true');
    await chips.last().click();
    await expect(chips.last()).toHaveAttribute('aria-current', 'true');
    await expect(chips.first()).not.toHaveAttribute('aria-current', 'true');
    await expect(grid(page).getByRole('heading', { level: 2, name: 'October 2024' })).toBeInViewport();
    // Scrolled from there, the mark follows the grid again.
    await grid(page).evaluate((el) => el.scrollTo(0, 0));
    await expect(chips.first()).toHaveAttribute('aria-current', 'true');
    await expect(chips.last()).not.toHaveAttribute('aria-current', 'true');
    // A phone always shows sections: no Groups as.
    await expect(page.getByRole('radiogroup', { name: 'Groups as' })).toHaveCount(0);
  });
});
