import { mkdirSync } from 'node:fs';
import { clickFocusesButtons, expect, test, type Locator, type Page } from './test';
import { axeViolations, type AxeViolation } from './axe';
import { visitedOnly } from './visited';
import { isChromium } from './gpu-args';
import { generatedJpeg, importStrip, toast } from './library';
import { maskPanel, newMask } from './masks';

/**
 * The mobile layout (src/app/mobile.ts: a window at most 760 px wide, or
 * at most 500 px tall), at two phones held upright and one on its side.
 * Each test walks the app as a person does on a phone and runs axe-core
 * where it stops: the header's menu, the gallery's drawers and pinned size
 * bar, the selected photo's Edit button, and the Edit view's menu and
 * drawers. Each walk leaves a picture of every view it stops at in
 * test-results/mobile-layout/<width>x<height>/.
 */

const PHONES = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const NAMES = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg', 'g.jpg'];
const SHOTS = 'test-results/mobile-layout';

// From empty storage (the suite's own opens every Edit section): on a phone the sections start open by themselves.
// Empty storage but for the visit: the front page is the start screen, not a first visit's playground.
test.use({ actionTimeout: 15_000, storageState: async ({ baseURL }, use) => use(visitedOnly(baseURL ?? '')) });

interface Found extends AxeViolation {
  readonly state: string;
}

function cell(page: Page, name: string): Locator {
  return page.locator(`[role="gridcell"][title="${name}"]`);
}

/** The page never scrolls sideways: nothing is wider than the window. */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

/** Controls that stick out past the window's edges, where nothing could reach them. */
async function cutOffControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll('button, a[href], input, select, textarea, [role="gridcell"]'))) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      if (r.right > window.innerWidth + 1 || r.left < -1) out.push(el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName);
    }
    return out;
  });
}

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number; right: number; bottom: number }> {
  const b = await locator.boundingBox();
  if (!b) throw new Error('not on screen');
  return { ...b, right: b.x + b.width, bottom: b.y + b.height };
}

/** A drawer slides in: its place is measured once it has come to rest. */
async function atRest(locator: Locator): Promise<void> {
  await locator.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
}

async function windowSize(page: Page): Promise<{ width: number; height: number }> {
  return page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
}

/** Opens a library in this browser and imports the photos through the header's menu. */
async function openLibraryWithPhotos(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  const files = [];
  for (const [i, name] of NAMES.entries()) files.push({ name, mimeType: 'image/jpeg', buffer: await generatedJpeg(page, i * 50, 600, 400) });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /Choose photos/ }).click();
  await (await chooser).setFiles(files);
  await page.getByRole('button', { name: new RegExp(`^Import ${NAMES.length} photo`) }).click();
  await expect(importStrip(page)).toHaveCount(0, { timeout: 60_000 });
  await expect(toast(page, new RegExp(`^Imported ${NAMES.length} photo`))).toBeVisible();
  // The toast would be in every picture, and over the foot of the screen, which is what is looked at here.
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  const drawer = await openGalleryDrawer(page, 'Order');
  await drawer.getByRole('radiogroup', { name: 'Order by' }).getByRole('radio', { name: 'File name' }).click();
  await drawer.getByRole('button', { name: /^Show \d+ photos$/ }).click();
  await expect(drawer).toHaveCount(0);
  await expect(cell(page, 'a.jpg')).toBeVisible();
}

/** The bar of Filter, Group and Order over the size bar, at the foot of the photos. */
function galleryBar(page: Page): Locator {
  return page.getByRole('group', { name: 'Filter, group and order' });
}

/** Opens the drawer of Filter, Group and Order from one of the bar's buttons; it opens on that button's tab. */
async function openGalleryDrawer(page: Page, which: 'Filter' | 'Group' | 'Order'): Promise<Locator> {
  await galleryBar(page).getByRole('button', { name: new RegExp(`^${which}`) }).click();
  const drawer = page.getByRole('dialog', { name: 'Filter, group and order' });
  await expect(drawer.getByRole('tab', { name: new RegExp(`^${which}`), selected: true })).toBeVisible();
  await atRest(drawer);
  return drawer;
}

/** The drawer over the library with the sidebar's lists, opened from the button before the search field. */
async function openPlaces(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  const places = page.getByRole('dialog', { name: 'Library' });
  await expect(places).toBeFocused();
  await atRest(places);
  return places;
}

for (const size of PHONES) {
  const at = `${size.width} × ${size.height}`;
  const isUpright = size.height > size.width;
  const shots = `${SHOTS}/${size.width}x${size.height}`;

  test.describe(`at ${at}`, () => {
    test.use({ viewport: size });

    const found: Found[] = [];
    /** axe-core on the page as it stands; what it finds is reported once, when the walk ends. */
    async function scan(page: Page, state: string): Promise<void> {
      for (const v of await axeViolations(page)) found.push({ state, ...v });
    }
    async function picture(page: Page, name: string): Promise<void> {
      mkdirSync(shots, { recursive: true });
      // Sliding drawers come to rest first.
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${shots}/${name}.png` });
    }

    test('the header is one row with a menu, and has no shortcut list', async ({ page }) => {
      test.setTimeout(180_000);
      await page.goto('/');
      await page.getByRole('button', { name: /This browser/ }).click();
      await expect(page.getByText('Your library is empty')).toBeVisible();

      const header = page.getByRole('banner');
      expect((await box(header)).height).toBeLessThanOrEqual(50);
      await expect(header.getByRole('button', { name: /Import photos/ })).toHaveCount(0);
      await expect(header.getByRole('button', { name: 'Keyboard shortcuts' })).toHaveCount(0);
      await expect(header.getByRole('button', { name: 'Settings' })).toHaveCount(0);
      await expect(header.getByRole('button', { name: 'Saved' })).toBeVisible();
      await expectNoSidewaysScroll(page);
      expect(await cutOffControls(page)).toEqual([]);

      // One button for the rest: a finger's size, and it says what it opens.
      const trigger = header.getByRole('button', { name: 'Menu', exact: true });
      const triggerBox = await box(trigger);
      expect(Math.min(triggerBox.width, triggerBox.height)).toBeGreaterThanOrEqual(44);
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await trigger.click();
      const menu = page.getByRole('menu', { name: 'Menu' });
      // Each item's words are its title and its detail line. Choose a folder is there where the browser can pick one.
      const items = (await menu.getByRole('menuitem').allTextContents()).filter((text) => !text.startsWith('Choose a folder'));
      expect(items).toHaveLength(4);
      for (const [i, title] of [/^Choose photos…/, /^Export…/, /^Settings/, /^Close this library/].entries()) expect(items[i]).toMatch(title);
      // Focus is on the first item; nothing to export yet.
      await expect(menu.getByRole('menuitem').first()).toBeFocused();
      await expect(menu.getByRole('menuitem', { name: /^Export/ })).toHaveAttribute('aria-disabled', 'true');
      const menuBox = await box(menu);
      const win = await windowSize(page);
      expect(menuBox.x).toBeGreaterThanOrEqual(0);
      expect(menuBox.right).toBeLessThanOrEqual(win.width);
      await scan(page, 'header menu');
      await picture(page, '01-header-menu');

      // Escape closes it and gives focus back; a press outside closes it too.
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect(menu).toBeVisible();
      await page.getByText('Your library is empty').click();
      await expect(menu).toHaveCount(0);

      // Settings opens from it as a dialog that fits, and closing it gives focus back to the button.
      await trigger.click();
      await menu.getByRole('menuitem', { name: /^Settings/ }).click();
      const settings = page.getByRole('dialog', { name: 'Settings' });
      await expect(settings).toBeVisible();
      const settingsBox = await box(settings);
      expect(settingsBox.x).toBeGreaterThanOrEqual(0);
      expect(settingsBox.right).toBeLessThanOrEqual(win.width);
      expect(settingsBox.bottom).toBeLessThanOrEqual(win.height);
      await expectNoSidewaysScroll(page);
      await picture(page, '11-settings');
      await page.keyboard.press('Escape');
      await expect(settings).toHaveCount(0);
      if (clickFocusesButtons) await expect(trigger).toBeFocused();

      // A keyboard still works when one is attached, but there is no shortcut list to open.
      await page.keyboard.press('?');
      await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);

      // The saving panel opens across the window, inside it.
      await header.getByRole('button', { name: 'Saved' }).click();
      const sync = page.getByRole('dialog', { name: 'Saving and storage' });
      const syncBox = await box(sync);
      expect(syncBox.x).toBeGreaterThanOrEqual(0);
      expect(syncBox.right).toBeLessThanOrEqual(win.width);
      await scan(page, 'saving panel');
      await page.keyboard.press('Escape');
      await expect(sync).toHaveCount(0);

      expect(found).toEqual([]);
    });

    test('the gallery: places in a drawer, details in a drawer, the size bar pinned', async ({ page }) => {
      test.setTimeout(240_000);
      await openLibraryWithPhotos(page);
      const win = await windowSize(page);
      await expectNoSidewaysScroll(page);
      expect(await cutOffControls(page)).toEqual([]);

      // No side columns and no status bar: the header, the photos, and the size bar over their foot.
      await expect(page.getByRole('navigation', { name: 'Library' })).toHaveCount(0);
      await expect(page.getByRole('complementary', { name: 'Details' })).toHaveCount(0);
      await expect(page.getByTestId('status-bar')).toHaveCount(0);

      // The Library button is at the left of the search field.
      const libraryButton = page.getByRole('button', { name: 'Library', exact: true });
      const search = page.getByRole('searchbox', { name: 'Find photos' });
      expect((await box(libraryButton)).right).toBeLessThanOrEqual((await box(search)).x);
      expect((await box(libraryButton)).y).toBeLessThan((await box(search)).bottom);
      await expect(libraryButton).toHaveAttribute('aria-expanded', 'false');

      // The bar they are in is one line: the Library button and the search field. No Filter, Group, Order or Save search there.
      const filters = page.getByRole('group', { name: 'Filters' });
      expect((await box(filters)).height).toBeLessThanOrEqual(44);
      await expect(filters.getByRole('button')).toHaveText(['']);
      expect((await box(search)).right).toBeLessThanOrEqual(win.width);

      // Filter, Group and Order are a bar of three over the foot of the photos, each a finger tall, inside the screen.
      const gallery = galleryBar(page);
      await expect(gallery.getByRole('button')).toHaveText(['Filter', 'Group', /^Order: Name.*A to Z$/]);
      for (const control of await gallery.getByRole('button').all()) {
        const b = await box(control);
        expect(b.height).toBeGreaterThanOrEqual(44);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(win.width);
      }

      // Filter opens the drawer from the bottom on its tab, inside the screen; the kinds open in place to their choices.
      const filterButton = gallery.getByRole('button', { name: /^Filter/ });
      const drawer = await openGalleryDrawer(page, 'Filter');
      await expect(filterButton).toHaveAttribute('aria-expanded', 'true');
      const drawerBox = await box(drawer);
      expect(drawerBox.x).toBeGreaterThanOrEqual(0);
      expect(drawerBox.right).toBeLessThanOrEqual(win.width);
      expect(Math.round(drawerBox.bottom)).toBe(win.height);
      const clearAll = drawer.getByRole('button', { name: 'Clear all filters' });
      await expect(clearAll).toHaveAttribute('aria-disabled', 'true');
      const editsKind = drawer.getByRole('button', { name: /^Edits/ });
      await editsKind.click();
      await expect(editsKind).toHaveAttribute('aria-expanded', 'true');
      await drawer.getByRole('checkbox', { name: /^Not edited/ }).check();
      // A filter on: its row and its tab say so, Clear all turns on, and the drawer stays inside the screen.
      await expect(editsKind).toHaveAccessibleName(/^Edits ?Not edited$/);
      await expect(clearAll).not.toHaveAttribute('aria-disabled', 'true');
      const onBox = await box(drawer);
      expect(onBox.x).toBeGreaterThanOrEqual(0);
      expect(onBox.right).toBeLessThanOrEqual(win.width);
      expect(onBox.y).toBeGreaterThanOrEqual(0);
      await scan(page, 'gallery drawer, a filter on');
      await clearAll.click();
      await expect(clearAll).toHaveAttribute('aria-disabled', 'true');
      // Closing it gives focus back to the button that opened it.
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
      await expect(filterButton).toBeFocused();
      await expect(filterButton).toHaveAccessibleName('Filter');

      // It opens the sidebar's lists as a drawer from the left: focus moves in, and the library behind is out of reach.
      let places = await openPlaces(page);
      await expect(libraryButton).toHaveAttribute('aria-expanded', 'true');
      const placesBox = await box(places);
      expect(placesBox.x).toBe(0);
      expect(placesBox.right).toBeLessThan(win.width);
      expect(Math.round(placesBox.height)).toBe(win.height);
      await expect(places.getByRole('navigation', { name: 'Library' })).toBeVisible();
      for (const heading of ['Albums', 'Saved searches', 'Dates', 'Imports', 'Keywords']) await expect(places.getByRole('heading', { name: heading })).toBeAttached();
      expect(await page.getByRole('grid').evaluate((el) => el.closest('[inert]') !== null)).toBe(true);
      const close = places.getByRole('button', { name: 'Close Library' });
      const closeBox = await box(close);
      expect(Math.min(closeBox.width, closeBox.height)).toBeGreaterThanOrEqual(44);
      await scan(page, 'places drawer');

      // Escape closes it and focus goes back to its button; so does a press on the dimmed page, and Close.
      await page.keyboard.press('Escape');
      await expect(places).toHaveCount(0);
      await expect(libraryButton).toBeFocused();
      places = await openPlaces(page);
      await page.mouse.click(win.width - 8, win.height / 2);
      await expect(places).toHaveCount(0);
      places = await openPlaces(page);
      await close.click();
      await expect(places).toHaveCount(0);

      // An album is made there; choosing a place closes the drawer and shows it.
      places = await openPlaces(page);
      await places.getByRole('button', { name: 'New album' }).click();
      await places.getByRole('textbox', { name: 'Album name' }).fill('Keepers');
      await page.keyboard.press('Enter');
      await expect(places).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name: 'Keepers' })).toBeVisible();
      places = await openPlaces(page);
      await scan(page, 'places drawer with an album');
      await places.getByRole('button', { name: /^All photos/ }).click();
      await expect(places).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name: 'All photos' })).toBeVisible();

      // A photo's details: a drawer from the right, closed until asked for.
      await cell(page, 'b.jpg').click();
      await expect(cell(page, 'b.jpg')).toHaveAttribute('aria-selected', 'true');
      await picture(page, '02-gallery');
      const detailsButton = page.getByRole('button', { name: 'Details', exact: true });
      await expect(detailsButton).toHaveAttribute('aria-expanded', 'false');
      await detailsButton.click();
      const details = page.getByRole('dialog', { name: 'Details' });
      await expect(details).toBeFocused();
      await atRest(details);
      const detailsBox = await box(details);
      expect(Math.round(detailsBox.right)).toBe(win.width);
      expect(detailsBox.x).toBeGreaterThan(0);
      await expect(details.getByRole('heading', { name: 'b.jpg' })).toBeVisible();
      await expect(details.getByRole('radiogroup', { name: 'Rating' })).toBeVisible();
      await details.getByRole('checkbox', { name: 'Keepers' }).check();
      await scan(page, 'details drawer');
      await picture(page, '04-details-drawer');
      await page.keyboard.press('Escape');
      await expect(details).toHaveCount(0);
      await expect(detailsButton).toBeFocused();

      // Filtering by the album, from the drawer.
      places = await openPlaces(page);
      await places.getByRole('button', { name: /^Keepers/ }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Keepers' })).toBeVisible();
      await expect(page.getByRole('main').getByText(/^1 photo$/)).toBeVisible();
      await expect(cell(page, 'b.jpg')).toBeVisible();
      await expect(cell(page, 'a.jpg')).toHaveCount(0);
      places = await openPlaces(page);
      await places.getByRole('button', { name: /^All photos/ }).click();
      await expect(cell(page, 'a.jpg')).toBeVisible();

      // Three bars are pinned to the foot of the screen, over the photos, which run under them: the edits, Filter, Group and Order, and under them the size bar.
      const foot = page.getByTestId('grid-foot');
      const footBox = await box(foot);
      expect(Math.round(footBox.bottom)).toBe(win.height);
      expect(footBox.x).toBe(0);
      expect(Math.round(footBox.width)).toBe(win.width);
      expect(await foot.evaluate((el) => getComputedStyle(el).position)).toBe('absolute');
      const bar = foot.locator('[data-view-bar="grid"]');
      const barBox = await box(bar);
      expect(Math.round(barBox.bottom)).toBe(win.height);
      const grid = page.getByRole('grid', { name: 'Photos' });
      expect(Math.round((await box(grid)).bottom)).toBe(win.height);

      // Copy edits, Paste, Presets and Reset are in the upper bar, not at the top: one line, a finger tall.
      await expect(page.getByRole('group', { name: 'Edits' })).toHaveCount(1);
      const editBar = foot.getByRole('group', { name: 'Edits' });
      const editsBox = await box(editBar);
      const galleryBox = await box(foot.getByRole('group', { name: 'Filter, group and order' }));
      expect(editsBox.bottom).toBeLessThanOrEqual(galleryBox.y + 1);
      expect(galleryBox.bottom).toBeLessThanOrEqual(barBox.y + 1);
      for (const name of [/^Copy edits/, /^Paste/, /^Presets/, /^Reset/]) {
        const b = await box(editBar.getByRole('button', { name }));
        expect(b.height).toBeGreaterThanOrEqual(44);
        expect(b.y).toBeGreaterThanOrEqual(editsBox.y - 1);
        expect(b.bottom).toBeLessThanOrEqual(editsBox.bottom + 1);
        expect(b.right).toBeLessThanOrEqual(win.width);
      }
      // The top of the gallery is then one line: the title, Details and More.
      const heading = await box(page.getByRole('heading', { level: 1, name: 'All photos' }));
      expect((await box(detailsButton)).y).toBeLessThan(heading.bottom);
      // Presets opens upwards from there, on screen.
      await cell(page, 'b.jpg').click();
      const presetsButton = editBar.getByRole('button', { name: /^Presets/ });
      await presetsButton.click();
      const presetsMenu = page.getByRole('menu', { name: 'Presets' });
      const presetsBox = await box(presetsMenu);
      expect(presetsBox.bottom).toBeLessThanOrEqual((await box(presetsButton)).y);
      expect(presetsBox.y).toBeGreaterThanOrEqual(0);
      expect(presetsBox.x).toBeGreaterThanOrEqual(0);
      expect(presetsBox.right).toBeLessThanOrEqual(win.width);
      await scan(page, 'presets menu from the foot');
      await page.keyboard.press('Escape');
      await expect(presetsMenu).toHaveCount(0);

      // Scrolled to the end, the last photo is clear of both bars.
      await grid.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await expect.poll(async () => (await box(cell(page, 'g.jpg'))).bottom).toBeLessThanOrEqual(footBox.y + 1);
      // Its slider still sizes the thumbnails, and its buttons are all on screen.
      const slider = bar.getByRole('slider', { name: 'Thumbnail size' });
      expect((await box(slider)).height).toBeGreaterThanOrEqual(44);
      await grid.evaluate((el) => el.scrollTo(0, 0));
      const before = (await box(cell(page, 'a.jpg'))).width;
      await slider.focus();
      await page.keyboard.press('Home');
      await expect.poll(async () => (await box(cell(page, 'a.jpg'))).width).toBeLessThan(before);
      for (const name of [/^Grid/, /^One photo/, /^Two up/, /^Four up/, /^Full screen/]) await expect(bar.getByRole('button', { name })).toBeInViewport();
      await expectNoSidewaysScroll(page);
      expect(await cutOffControls(page)).toEqual([]);
      await scan(page, 'gallery');

      expect(found).toEqual([]);
    });

    test.describe('on a touch screen', () => {
      test.use({ hasTouch: true });

    test('one selected photo shows its Edit button, and an album its own buttons, without a pointer over them', async ({ page }) => {
      test.skip(!isChromium, 'Touch emulation (a screen without hover) is Chromium’s');
      test.setTimeout(180_000);
      await openLibraryWithPhotos(page);
      expect(await page.evaluate(() => matchMedia('(hover: none), (pointer: coarse)').matches)).toBe(true);

      // An album's Rename and Delete are beside its row, not over it under a pointer.
      let places = await openPlaces(page);
      await places.getByRole('button', { name: 'New album' }).tap();
      await places.getByRole('textbox', { name: 'Album name' }).fill('Keepers');
      await page.keyboard.press('Enter');
      await expect(places).toHaveCount(0);
      places = await openPlaces(page);
      const rename = places.getByRole('button', { name: 'Rename Keepers' });
      await expect(rename).toBeVisible();
      expect((await box(rename)).x).toBeGreaterThanOrEqual((await box(places.getByRole('button', { name: /^Keepers/ }))).right - 1);
      await picture(page, '03-places-drawer');
      await places.getByRole('button', { name: /^All photos/ }).tap();
      await expect(places).toHaveCount(0);

      const shows = (name: string) =>
        page.getByRole('button', { name: `Edit ${name}`, exact: true }).evaluate((el) => {
          const style = getComputedStyle(el);
          return style.opacity === '1' && style.pointerEvents !== 'none';
        });
      // Nothing selected, nothing under a pointer: no Edit button.
      await page.mouse.move(1, 1);
      expect(await shows('c.jpg')).toBe(false);

      // One photo selected by a tap: its Edit button is there, a finger's size, and no other photo's is.
      await cell(page, 'c.jpg').tap();
      await expect(cell(page, 'c.jpg')).toHaveAttribute('aria-selected', 'true');
      await page.mouse.move(1, 1);
      expect(await shows('c.jpg')).toBe(true);
      expect(await shows('a.jpg')).toBe(false);
      const edit = page.getByRole('button', { name: 'Edit c.jpg', exact: true });
      expect((await box(edit)).width).toBeGreaterThanOrEqual(40);

      // Several selected: none shows it by being selected (a.jpg is neither focused nor under a pointer).
      await page.keyboard.press('ControlOrMeta+a');
      await expect(cell(page, 'a.jpg')).toHaveAttribute('aria-selected', 'true');
      expect(await shows('a.jpg')).toBe(false);

      // One again (another photo: a second tap on the same one so soon would be a double tap, which opens it large),
      // and its button opens the Edit view on that photo.
      await cell(page, 'd.jpg').tap();
      await expect(cell(page, 'c.jpg')).toHaveAttribute('aria-selected', 'false');
      await page.getByRole('button', { name: 'Edit d.jpg', exact: true }).tap();
      await expect(page.getByTestId('edit-view').getByRole('heading', { level: 1, name: 'd.jpg' })).toBeAttached({ timeout: 60_000 });
    });
    });

    test('the Edit view: a menu along the foot, and a drawer for each of its buttons', async ({ page }) => {
      test.setTimeout(300_000);
      await openLibraryWithPhotos(page);
      await cell(page, 'a.jpg').click();
      await page.getByRole('button', { name: 'Edit a.jpg', exact: true }).click();
      const edit = page.getByTestId('edit-view');
      await expect(edit).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
      const win = await windowSize(page);

      // No status bar, no Edit in Lopsy, no column of sections and no filmstrip along the foot: the photo has the room.
      await expect(page.getByTestId('status-bar')).toHaveCount(0);
      await expect(edit.getByRole('button', { name: 'Edit in Lopsy' })).toHaveCount(0);
      await expect(edit.getByRole('complementary', { name: 'Presets, versions and history' })).toHaveCount(0);
      await expect(edit.getByRole('navigation', { name: 'Filmstrip' })).toHaveCount(0);
      const drawer = edit.locator('[data-drawer]');
      await expect(drawer).toHaveCount(0);

      // The menu: along the foot of the screen upright, at the right edge on its side; four buttons, each a finger's size.
      const menu = edit.getByRole('group', { name: 'Panels' });
      const menuBox = await box(menu);
      if (isUpright) {
        expect(Math.round(menuBox.bottom)).toBe(win.height);
        expect(Math.round(menuBox.width)).toBe(win.width);
      } else {
        expect(Math.round(menuBox.right)).toBe(win.width);
      }
      const sectionsButton = menu.getByRole('button', { name: 'Presets, Versions and History', exact: true });
      const editButton = menu.getByRole('button', { name: 'Edit', exact: true });
      const maskButton = menu.getByRole('button', { name: 'Mask', exact: true });
      const stripButton = menu.getByRole('button', { name: 'Filmstrip', exact: true });
      for (const button of [sectionsButton, editButton, maskButton, stripButton]) {
        const b = await box(button);
        expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
        await expect(button).toHaveAttribute('aria-expanded', 'false');
      }
      const stage = edit.getByRole('group', { name: 'Photo' });
      const roomAlone = await box(stage);
      await expectNoSidewaysScroll(page);
      await scan(page, 'edit view');
      await picture(page, '05-edit');

      // Edit: its drawer slides in under the photo (beside it, on a phone on its side), and takes focus.
      await editButton.click();
      await expect(drawer).toHaveAttribute('aria-label', 'Edit');
      await expect(drawer).toBeFocused();
      await expect(editButton).toHaveAttribute('aria-expanded', 'true');
      await atRest(drawer);
      const drawerBox = await box(drawer);
      const room = await box(stage);
      if (isUpright) {
        expect(drawerBox.y).toBeGreaterThanOrEqual(room.bottom);
        expect(drawerBox.bottom).toBeLessThanOrEqual(menuBox.y + 1);
        expect(room.height).toBeLessThan(roomAlone.height);
      } else {
        expect(drawerBox.x).toBeGreaterThanOrEqual(room.right);
        expect(drawerBox.right).toBeLessThanOrEqual(menuBox.x + 1);
      }
      // The photo above keeps enough room, and all of it is still shown.
      expect(room.height).toBeGreaterThanOrEqual(150);
      expect(room.width).toBeGreaterThanOrEqual(240);
      await expect(edit.getByRole('button', { name: 'Fit', exact: true })).toHaveAttribute('aria-pressed', 'true');

      // The Edit panel's groups are tabs over the drawer, Light first shown.
      const groupTabs = drawer.getByRole('tablist', { name: 'Edit groups' });
      await expect(groupTabs.getByRole('tab')).toHaveText(['Starred', 'Framing', 'Light', 'Color', 'Detail', 'Lens', 'Finish']);
      const groupTab = (name: string) => groupTabs.getByRole('tab', { name, exact: true });
      await expect(groupTab('Light')).toHaveAttribute('aria-selected', 'true');
      // The group's tools are cards, all open, side by side in a row that scrolls (one column on a phone on its side).
      const panel = edit.getByTestId('edit-panel');
      const tone = panel.getByRole('region', { name: 'Tone', exact: true });
      const curves = panel.getByRole('region', { name: 'Curves', exact: true });
      await expect(tone.getByRole('slider', { name: 'Exposure' })).toBeAttached();
      await expect(panel.getByRole('region', { name: 'Vibrance & saturation', exact: true })).toHaveCount(0);
      // Each is an accordion that starts open, whatever was open last on a wide window.
      const toneHeading = panel.getByRole('button', { name: 'Tone', exact: true });
      await expect(toneHeading).toHaveAttribute('aria-expanded', 'true');
      await expect(panel.getByRole('button', { name: 'Curves', exact: true })).toHaveAttribute('aria-expanded', 'true');
      const scroll = await panel.evaluate((el) => ({ wide: el.scrollWidth - el.clientWidth, tall: el.scrollHeight - el.clientHeight }));
      if (isUpright) {
        expect(scroll.wide).toBeGreaterThan(300);
        expect(scroll.tall).toBeLessThanOrEqual(1);
        expect((await box(curves)).x).toBeGreaterThan((await box(tone)).x);
        expect(Math.round((await box(tone)).y)).toBe(Math.round((await box(curves)).y));
        // Each section has a whole card's width for its sliders.
        expect((await box(tone)).width).toBeGreaterThanOrEqual(Math.min(300, win.width * 0.84) - 1);
      } else {
        expect(scroll.tall).toBeGreaterThan(300);
        expect(scroll.wide).toBeLessThanOrEqual(1);
        expect((await box(curves)).y).toBeGreaterThan((await box(tone)).y);
      }

      // Color's tab: its tools in Light's place, the profile in the first card.
      await groupTab('Color').click();
      await expect(groupTab('Color')).toHaveAttribute('aria-selected', 'true');
      const color = panel.getByRole('region', { name: 'Vibrance & saturation', exact: true });
      await expect(color.getByRole('slider', { name: 'Saturation' })).toBeAttached();
      await expect(tone).toHaveCount(0);

      // Under the cards, a dot for each (a phone on its side has them in one column, and no dots): the first is the one in view.
      const dots = drawer.getByRole('group', { name: 'Edit sections' }).getByRole('button');
      if (isUpright) {
        const cards = await panel.evaluate((el) => el.children.length);
        expect(cards).toBeGreaterThanOrEqual(6);
        await expect(dots).toHaveCount(cards);
        await expect(dots.first()).toHaveAttribute('aria-current', 'true');
        await expect(dots.first()).toHaveAccessibleName('Histogram and profile');
        const dot = await box(dots.first());
        expect(Math.min(dot.width, dot.height)).toBeGreaterThanOrEqual(24);
        expect((await box(dots.last())).right).toBeLessThanOrEqual(win.width);
        // A press on a dot brings its card into view, and the dot says so.
        const grading = panel.getByRole('region', { name: 'Color Grading', exact: true });
        await drawer.getByRole('group', { name: 'Edit sections' }).getByRole('button', { name: 'Color Grading', exact: true }).click();
        await expect(grading).toBeInViewport({ ratio: 0.9 });
        await expect(drawer.getByRole('group', { name: 'Edit sections' }).getByRole('button', { name: 'Color Grading', exact: true })).toHaveAttribute('aria-current', 'true');
        await expect(dots.first()).not.toHaveAttribute('aria-current', 'true');
        await picture(page, '06b-color-grading');
      } else {
        await expect(dots).toHaveCount(0);
      }
      // The colour field is a rectangle here, half as tall as it is wide.
      const field = await box(panel.getByRole('region', { name: 'Color Grading', exact: true }).getByTestId('color-field').first());
      expect(field.width / field.height).toBeGreaterThan(1.9);
      expect(field.width / field.height).toBeLessThan(2.1);
      // A section folds by itself, to its heading, and opens again; the others stay as they are.
      const colorHeading = panel.getByRole('button', { name: 'Vibrance & saturation', exact: true });
      await colorHeading.click();
      await expect(colorHeading).toHaveAttribute('aria-expanded', 'false');
      await expect(panel.getByRole('button', { name: 'Color Grading', exact: true })).toHaveAttribute('aria-expanded', 'true');
      await colorHeading.click();
      await expect(colorHeading).toHaveAttribute('aria-expanded', 'true');

      // A slider moves, and the photo is still there to see it on.
      await groupTab('Light').click();
      await expect(toneHeading).toHaveAttribute('aria-expanded', 'true');
      const exposure = tone.getByRole('slider', { name: 'Exposure' });
      await exposure.scrollIntoViewIfNeeded();
      await exposure.focus();
      const exposureBefore = await exposure.inputValue();
      for (let i = 0; i < 30; i++) await page.keyboard.down('ArrowRight');
      await page.keyboard.up('ArrowRight');
      await expect(exposure).not.toHaveValue(exposureBefore);
      await expect(edit.getByTestId('edit-canvas')).toBeInViewport();
      await expectNoSidewaysScroll(page);
      await scan(page, 'edit drawer');
      await picture(page, '06-edit-drawer');

      // A press on the photo leaves the Edit drawer open (Level and the white-balance picker are used there); Escape closes it, with focus back on its button.
      await stage.click({ position: { x: 12, y: 12 } });
      await expect(drawer).toHaveAttribute('aria-label', 'Edit');
      await exposure.focus();
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
      await expect(edit).toBeVisible();
      await expect(editButton).toBeFocused();
      await expect(editButton).toHaveAttribute('aria-expanded', 'false');

      // Mask: a mask is added in its drawer, and stays open through a press on the photo, where a mask is placed.
      await maskButton.click();
      await expect(drawer).toHaveAttribute('aria-label', 'Mask');
      await expect(maskButton).toHaveAttribute('aria-expanded', 'true');
      await newMask(page, 'Linear');
      await expect(maskPanel(page).getByRole('group', { name: 'Mask 1 adjustments' })).toBeVisible();
      // What folds in it starts open too: the mask's Position.
      await expect(maskPanel(page).getByRole('button', { name: 'Position', exact: true })).toHaveAttribute('aria-expanded', 'true');
      await expect(edit.getByTestId('edit-canvas')).toBeInViewport();
      await scan(page, 'mask drawer');
      await picture(page, '07-mask-drawer');
      await stage.click({ position: { x: 12, y: 12 } });
      await expect(drawer).toHaveAttribute('aria-label', 'Mask');

      // The left column's sections: Presets, Versions and History, a card each. The drawer takes the Mask drawer's place.
      await sectionsButton.click();
      await expect(drawer).toHaveAttribute('aria-label', 'Presets, Versions and History');
      await expect(drawer).toBeFocused();
      await atRest(drawer);
      await expect(maskButton).toHaveAttribute('aria-expanded', 'false');
      for (const name of ['Presets', 'Versions', 'History']) await expect(drawer.getByRole('region', { name, exact: true }).getByRole('heading', { name })).toBeAttached();
      const presets = drawer.getByRole('region', { name: 'Presets', exact: true });
      const history = drawer.getByRole('region', { name: 'History', exact: true });
      if (isUpright) expect((await box(history)).x).toBeGreaterThan((await box(presets)).right - 1);
      else expect((await box(history)).y).toBeGreaterThan((await box(presets)).bottom - 1);
      // History has what was just done, newest first.
      const steps = history.getByRole('list', { name: 'History' }).getByRole('button');
      await steps.first().scrollIntoViewIfNeeded();
      await expect(steps).toHaveText([/Linear|[Mm]ask/, /Exposure/, 'Original']);
      if (isUpright) await expect(drawer.getByRole('group', { name: 'Presets, versions and history' }).getByRole('button')).toHaveCount(3);
      await scan(page, 'sections drawer');
      await picture(page, '08-history-drawer');
      // Going back a step from there.
      await steps.nth(1).click();
      await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
      // And forward again, so the mask is back.
      await steps.first().click();
      await expect(steps.first()).toHaveAttribute('aria-current', 'step');
      // A press on the photo closes this drawer.
      await stage.click({ position: { x: 12, y: 12 } });
      await expect(drawer).toHaveCount(0);

      // The Mask drawer again, its mask folded when it was left: the mask is open, not a heading alone.
      await maskButton.click();
      await expect(maskPanel(page).getByRole('group', { name: 'Mask 1 adjustments' })).toBeVisible();
      await maskPanel(page).getByRole('button', { name: 'Mask 1', exact: true }).click();
      await expect(maskPanel(page).getByRole('group', { name: 'Mask 1 adjustments' })).toHaveCount(0);
      await maskButton.click();
      await expect(drawer).toHaveCount(0);
      await maskButton.click();
      await expect(maskPanel(page).getByRole('group', { name: 'Mask 1 adjustments' })).toBeVisible();
      await maskButton.click();
      await expect(drawer).toHaveCount(0);

      // The filmstrip: another photo opens from it, and it stays open for the next.
      await stripButton.click();
      await expect(drawer).toHaveAttribute('aria-label', 'Filmstrip');
      await expect(drawer).toBeFocused();
      await atRest(drawer);
      const strip = drawer.getByRole('navigation', { name: 'Filmstrip' });
      await expect(strip.getByRole('button')).toHaveCount(NAMES.length);
      await expect(strip.getByRole('button', { name: 'a.jpg' })).toHaveAttribute('aria-current', 'true');
      const thumb = await box(strip.getByRole('button', { name: 'a.jpg' }));
      expect(Math.min(thumb.width, thumb.height)).toBeGreaterThanOrEqual(44);
      await scan(page, 'filmstrip drawer');
      await picture(page, '09-filmstrip-drawer');
      await strip.getByRole('button', { name: 'b.jpg' }).click();
      await expect(edit.getByRole('heading', { level: 1, name: 'b.jpg' })).toBeAttached();
      await expect(edit).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
      await expect(strip.getByRole('button', { name: 'b.jpg' })).toHaveAttribute('aria-current', 'true');
      await strip.getByRole('button', { name: 'b.jpg' }).focus();
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
      await expect(edit).toBeVisible();
      await expect(stripButton).toBeFocused();
      await expectNoSidewaysScroll(page);

      // Back to the gallery, with focus in the photos again.
      await edit.getByRole('button', { name: 'Back to the library' }).click();
      await expect(edit).toHaveCount(0);
      await expect(page.getByRole('grid', { name: 'Photos' }).locator(':focus')).toHaveCount(1);
      // The first photo's edit is kept: its tile says so.
      await expect(cell(page, 'a.jpg')).toHaveAttribute('data-edited', 'true');

      expect(found).toEqual([]);
    });

    test('the views that were not redesigned still fit', async ({ page }) => {
      test.setTimeout(240_000);
      await openLibraryWithPhotos(page);
      const win = await windowSize(page);
      const fits = async (dialog: Locator) => {
        const b = await box(dialog);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(win.width);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.bottom).toBeLessThanOrEqual(win.height);
        await expectNoSidewaysScroll(page);
      };
      await cell(page, 'a.jpg').click();

      // Export, from the header's menu, for the selected photo.
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.getByRole('menuitem', { name: /^Export/ }).click();
      const exportDialog = page.getByRole('dialog', { name: /^Export 1 photo/ });
      await fits(exportDialog);
      await expect(exportDialog.getByRole('button', { name: /^Save to / })).toBeInViewport();
      await picture(page, '12-export');
      await page.keyboard.press('Escape');
      await expect(exportDialog).toHaveCount(0);

      // One photo large.
      await page.locator('[data-view-bar="grid"]').getByRole('button', { name: /^One photo/ }).click();
      const single = page.getByRole('region', { name: 'a.jpg' });
      await expect(single.getByRole('button', { name: 'Look closer at a.jpg' })).toBeVisible({ timeout: 30_000 });
      await expectNoSidewaysScroll(page);
      expect(await cutOffControls(page)).toEqual([]);
      for (const name of ['Back', 'Edit', 'Drop']) await expect(single.getByRole('button', { name, exact: true })).toBeInViewport();
      await picture(page, '10-single-view');
      await single.getByRole('button', { name: 'Back', exact: true }).click();

      // Two side by side.
      await page.locator('[data-view-bar="grid"]').getByRole('button', { name: /^Two up/ }).click();
      await expect(page.getByRole('heading', { level: 1, name: /Compar/ })).toBeAttached();
      await expectNoSidewaysScroll(page);
      expect(await cutOffControls(page)).toEqual([]);
      await picture(page, '13-compare');
      await page.keyboard.press('Escape');
      await expect(cell(page, 'a.jpg')).toBeVisible();

      // Crop, in the Edit view: its options stay on screen.
      await cell(page, 'a.jpg').click();
      await page.keyboard.press('Enter');
      const edit = page.getByTestId('edit-view');
      await expect(edit).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
      await edit.getByRole('button', { name: 'Crop', exact: true }).click();
      const apply = edit.getByRole('button', { name: /^(Apply|Done)/ }).first();
      await expect(apply).toBeInViewport();
      await expectNoSidewaysScroll(page);
      await picture(page, '14-crop');
      await page.keyboard.press('Escape');
    });
  });
}
