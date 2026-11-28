import { BLOB_BODY_SKIP, expect, test, type Locator, type Page } from './test';
import { gisStubInitScript, routeFakeDrive } from '../../../packages/photos-core/src/storage/google-drive/playwright-fake-drive';
import { seedDriveLibrary, thumbnailJpegs, watchThumbnailReads, type SeededLibrary, type ThumbnailWatch } from './seeded-drive';

/**
 * The grid of a large library loads lazily. A thousand photos in the fake
 * Drive (seeded-drive.ts), and a watch on the page's thumbnail reads:
 * only the tiles in view and the margin around it are drawn and read, a
 * few at a time and the ones in view first; a fast scroll reads few of the
 * photos it passes and the ones it stops on promptly; and selecting with
 * the keyboard, selecting all, dragging to an album, ordering and
 * searching reach photos whose tiles were never drawn.
 */

test.skip(BLOB_BODY_SKIP.skip, BLOB_BODY_SKIP.reason);
test.use({ actionTimeout: 15_000 });

const COUNT = 1000;
/** The most thumbnail reads the app has under way at once (app/preview-cache.ts THUMBNAIL_READS). */
const READS_AT_ONCE = 6;

interface Opened {
  readonly grid: Locator;
  readonly library: SeededLibrary;
  readonly watch: ThumbnailWatch;
}

/** Signs in to a Drive that already holds the library; with `held`, Drive does not answer thumbnail reads until `watch.letGo()`. */
async function openSeeded(page: Page, options: { latencyMs?: number; held?: boolean } = {}): Promise<Opened> {
  const drive = await routeFakeDrive(page.context());
  await page.addInitScript(gisStubInitScript());
  await page.goto('/');
  const library = await seedDriveLibrary(drive, await thumbnailJpegs(page, 12), COUNT);
  const watch = await watchThumbnailReads(page.context(), library, options.latencyMs ?? 0);
  if (options.held) watch.hold();
  await page.getByRole('button', { name: 'Try it now' }).click();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  const grid = page.getByRole('grid', { name: 'Photos' });
  await expect(grid.getByRole('gridcell').first()).toBeVisible({ timeout: 60_000 });
  return { grid, library, watch };
}

function tile(page: Page, name: string): Locator {
  return page.locator(`[role="gridcell"][title="${name}"]`);
}

/** The "1,000 photos · 12 selected" line under the grid's title. */
function countLine(page: Page): Locator {
  return page.locator('h1 + span').first();
}

interface Drawn {
  /** Tiles in the page. */
  readonly tiles: number;
  /** Those at least partly inside the grid's viewport, by name, in order. */
  readonly inView: string[];
  /** Whether every tile in view shows its picture. */
  readonly complete: boolean;
  readonly columns: number;
  readonly rowCount: number;
  readonly scrollTop: number;
  readonly scrollHeight: number;
}

function drawn(grid: Locator): Promise<Drawn> {
  return grid.evaluate((el) => {
    const view = el.getBoundingClientRect();
    const cells = [...el.querySelectorAll<HTMLElement>('[role="gridcell"][data-item-id]')];
    const inView = cells.filter((cell) => {
      const r = cell.getBoundingClientRect();
      return r.bottom > view.top && r.top < view.bottom;
    });
    const shows = (cell: HTMLElement) => {
      const img = cell.querySelector('img');
      return img !== null && img.complete && img.naturalWidth > 0;
    };
    return {
      tiles: cells.length,
      inView: inView.map((cell) => cell.title),
      complete: inView.length > 0 && inView.every(shows),
      columns: Number(el.getAttribute('aria-colcount')),
      rowCount: Number(el.getAttribute('aria-rowcount')),
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
    };
  });
}

/** Waits until every tile in view shows its picture. */
async function viewComplete(grid: Locator, timeout = 30_000): Promise<Drawn> {
  await expect.poll(async () => (await drawn(grid)).complete, { timeout }).toBe(true);
  return drawn(grid);
}

const indexOf = (library: SeededLibrary, name: string) => library.names.indexOf(name);

test('a library of a thousand photos opens reading only the thumbnails in and near view, a few at a time', async ({ page }) => {
  test.setTimeout(180_000);
  const { grid, library, watch } = await openSeeded(page, { held: true });

  // Drive has answered no thumbnail yet. The app has asked for six and holds the rest back: the first six in view.
  await expect.poll(() => watch.open(), { timeout: 30_000 }).toBe(READS_AT_ONCE);
  await page.waitForTimeout(1500);
  expect(watch.reads.map((r) => r.index).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);

  // Meanwhile the whole library is there to scroll through and count, with only the tiles near the view in the page...
  await expect(countLine(page)).toHaveText(/^1,000 photos/);
  const waiting = await drawn(grid);
  expect(waiting.rowCount).toBe(Math.ceil(COUNT / waiting.columns));
  expect(waiting.scrollHeight).toBeGreaterThan(waiting.rowCount * 100);
  expect(waiting.tiles).toBeLessThan(80);
  expect(waiting.inView[0]).toBe('photo-0001.jpg');

  // ...and a tile with no picture yet has its name, and a placeholder in the picture's shape (4:3 here).
  const unread = tile(page, 'photo-0010.jpg');
  await expect(unread).toHaveAttribute('aria-label', /^photo-0010\.jpg/);
  await expect(unread.locator('img')).toHaveCount(0);
  const box = await unread.locator('[data-tall]').boundingBox();
  if (!box) throw new Error('The tile has no placeholder');
  expect(box.width / box.height).toBeCloseTo(4 / 3, 1);

  // Drive answers. The first screen fills in, and then the margin: one read for each tile drawn, and none for any other photo.
  watch.letGo();
  const first = await viewComplete(grid);
  await watch.quiet();
  const settled = await drawn(grid);
  expect(settled.scrollTop).toBe(0);
  const read = watch.reads.map((r) => r.index);
  expect([...read].sort((a, b) => a - b)).toEqual(Array.from({ length: settled.tiles }, (_, i) => i));
  // The tiles in view were read before the margin's.
  const inView = first.inView.map((name) => indexOf(library, name));
  expect(read.slice(0, inView.length).sort((a, b) => a - b)).toEqual(inView);
  expect(watch.peak()).toBe(READS_AT_ONCE);
});

test('a fast scroll reads few of the photos it passes, and the ones it stops on promptly', async ({ page }) => {
  test.setTimeout(180_000);
  const { grid, library, watch } = await openSeeded(page, { latencyMs: 100 });
  await viewComplete(grid);
  await watch.quiet();
  const atOpen = watch.reads.length;

  // 300 px a frame, three quarters of the way down: every row on the way is drawn for a frame or two.
  const passed = await grid.evaluate(
    (el) =>
      new Promise<number>((resolve) => {
        const to = Math.round((el.scrollHeight - el.clientHeight) * 0.75);
        const seen = new Set<string>();
        const step = () => {
          for (const cell of el.querySelectorAll<HTMLElement>('[role="gridcell"][data-item-id]')) seen.add(cell.title);
          if (el.scrollTop >= to) return resolve(seen.size);
          el.scrollTop = Math.min(to, el.scrollTop + 300);
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
  expect(passed).toBeGreaterThan(500);

  // The tiles it stopped on are drawn in seconds, not after a read for every photo passed.
  const stopped = await viewComplete(grid, 15_000);
  expect(indexOf(library, stopped.inView[0] ?? '')).toBeGreaterThan(600);
  await watch.quiet();
  const scrolling = watch.reads.slice(atOpen);
  expect(scrolling.length).toBeLessThan(150);
  expect(watch.peak()).toBeLessThanOrEqual(READS_AT_ONCE);
  // Every tile now in the page was read, the margin included.
  const after = await drawn(grid);
  expect(new Set(watch.reads.map((r) => r.index)).size).toBeGreaterThanOrEqual(atOpen + after.tiles);

  // Back at the top, the thumbnails read at the start are still here: nothing is read twice.
  const before = watch.reads.length;
  await grid.evaluate((el) => {
    el.scrollTop = 0;
  });
  await viewComplete(grid);
  await watch.quiet();
  expect(watch.reads.length).toBe(before);
});

test('keyboard selection, select all and a drag to an album reach photos whose tiles were never drawn', async ({ page }) => {
  test.setTimeout(240_000);
  const { grid, watch } = await openSeeded(page);
  const sidebar = page.getByRole('navigation', { name: 'Library' });
  await sidebar.getByRole('button', { name: 'New album' }).click();
  await page.getByRole('textbox', { name: 'Album name' }).fill('Everything');
  await page.keyboard.press('Enter');
  await sidebar.getByRole('button', { name: /^All photos/ }).click();
  const top = await viewComplete(grid);
  const columns = top.columns;

  // Shift+End from the first photo: all thousand, though only the first and the last screens were ever drawn.
  await tile(page, 'photo-0001.jpg').click();
  await page.keyboard.press('Shift+End');
  await expect(countLine(page)).toHaveText(/1,000 selected/);
  await expect(tile(page, 'photo-1000.jpg')).toBeFocused();
  await expect(tile(page, 'photo-1000.jpg')).toHaveAttribute('aria-selected', 'true');
  await viewComplete(grid);
  await watch.quiet();
  expect(watch.reads.length).toBeLessThan(120);

  // Home: the first photo alone again, back in view.
  await page.keyboard.press('Home');
  await expect(tile(page, 'photo-0001.jpg')).toBeFocused();
  await expect(countLine(page)).toHaveText(/· 1 selected/);
  expect((await drawn(grid)).scrollTop).toBe(0);

  // Shift+Down grows the selection a row at a time; Page Down moves on by screens, each landing on a tile drawn for it.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
  await expect(countLine(page)).toHaveText(new RegExp(`· ${3 * columns + 1} selected`));
  for (let i = 0; i < 6; i++) await page.keyboard.press('PageDown');
  const focused = grid.locator('[role="gridcell"]:focus');
  await expect(focused).toHaveAttribute('aria-selected', 'true');
  await expect(countLine(page)).toHaveText(/· 1 selected/);
  const far = await focused.getAttribute('title');
  expect(far).not.toBeNull();
  expect((await drawn(grid)).inView).toContain(far);

  // The arrows walk on from there, and Shift+click reaches back to a tile that is in view from one that no longer is.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  const anchor = await grid.locator('[role="gridcell"]:focus').getAttribute('title');
  await grid.evaluate((el) => {
    el.scrollTop += 4000;
  });
  const lower = await viewComplete(grid);
  const target = lower.inView[columns] ?? '';
  expect(lower.inView).not.toContain(anchor);
  await tile(page, target).click({ modifiers: ['Shift'] });
  const span = Number(target.slice(6, 10)) - Number((anchor ?? '').slice(6, 10)) + 1;
  expect(span).toBeGreaterThan(40);
  await expect(countLine(page)).toHaveText(new RegExp(`· ${span} selected`));

  // Select all, and drag any tile to the album: every photo goes, drawn or not.
  await page.keyboard.press('ControlOrMeta+a');
  await expect(countLine(page)).toHaveText(/1,000 selected/);
  const album = sidebar.getByRole('button', { name: /^Everything/ });
  await tile(page, target).dragTo(album);
  await expect(album).toContainText('1,000', { timeout: 30_000 });
  await album.click();
  await expect(countLine(page)).toHaveText(/^1,000 photos/);
  // The album opens on the photo that has the focus, where the grid was; its first photo is a key away.
  await expect(tile(page, target)).toBeVisible();
  await tile(page, target).click();
  await page.keyboard.press('Home');
  await expect(tile(page, 'photo-0001.jpg')).toBeFocused();
});

test('ordering, searching and a new tile size show the right tiles at once', async ({ page }) => {
  test.setTimeout(180_000);
  const { grid, watch } = await openSeeded(page);
  await viewComplete(grid);

  // Oldest first: the last photo leads, with its picture, and the first is nowhere in the page.
  await page.getByRole('button', { name: /^Newest first/ }).click();
  await expect(grid.getByRole('gridcell').first()).toHaveAttribute('title', 'photo-1000.jpg');
  await expect(tile(page, 'photo-0001.jpg')).toHaveCount(0);
  await viewComplete(grid);
  await page.getByRole('button', { name: /^Oldest first/ }).click();
  await expect(grid.getByRole('gridcell').first()).toHaveAttribute('title', 'photo-0001.jpg');

  // A search for a photo far down the library: its tile alone, drawn and read at once.
  await watch.quiet();
  const before = watch.reads.length;
  await page.getByRole('searchbox', { name: 'Find photos' }).fill('photo-0777');
  await expect(grid.getByRole('gridcell')).toHaveCount(1);
  await expect(tile(page, 'photo-0777.jpg')).toBeVisible();
  await viewComplete(grid);
  await watch.quiet();
  expect(watch.reads.length).toBe(before + 1);
  await page.getByRole('searchbox', { name: 'Find photos' }).fill('');
  await expect(countLine(page)).toHaveText(/^1,000 photos/);

  // Smaller tiles in the middle of the library: the photo at the top of the view stays in view, and the new rows fill in.
  await grid.evaluate((el) => {
    el.scrollTop = 20_000;
  });
  const middle = await viewComplete(grid);
  const kept = middle.inView[middle.columns] ?? '';
  await page.getByRole('slider', { name: 'Thumbnail size' }).fill('110');
  await expect.poll(async () => (await drawn(grid)).columns).toBeGreaterThan(middle.columns);
  const smaller = await viewComplete(grid);
  expect(smaller.inView).toContain(kept);
  expect(smaller.rowCount).toBe(Math.ceil(COUNT / smaller.columns));
});
