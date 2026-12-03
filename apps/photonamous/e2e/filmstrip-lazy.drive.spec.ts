import { BLOB_BODY_SKIP, expect, test, type Locator, type Page } from './test';
import { openSeededLibrary, type SeededLibrary, type ThumbnailWatch } from './seeded-drive';

/**
 * The Edit view's filmstrip loads lazily, as the grid does. A thousand
 * photos in the fake Drive (seeded-drive.ts), and a watch on the page's
 * thumbnail reads: opening the Edit view reads only the strip's tiles in
 * and near its view, those in view first, though the grid behind it has a
 * view of its own; scrolling the strip brings the next ones in; and a tile
 * that scrolls away before its turn is not read at all.
 */

test.skip(BLOB_BODY_SKIP.skip, BLOB_BODY_SKIP.reason);
test.use({ actionTimeout: 15_000 });

const COUNT = 1000;
/** The most thumbnail reads the app has under way at once (app/preview-cache.ts THUMBNAIL_READS). */
const READS_AT_ONCE = 6;

interface Strip {
  /** The photos (their places in the library) of the tiles at least partly inside the strip. */
  readonly inView: number[];
  /** The span of tiles within half the strip's width of it (app/use-strip-window.ts NEAR_MARGIN), both ends inclusive. */
  readonly near: { readonly first: number; readonly last: number };
  /** Tiles in view that show no picture yet. */
  readonly missing: number;
  readonly tiles: number;
}

function stripState(strip: Locator, library: SeededLibrary): Promise<Strip> {
  return strip.evaluate((nav, names) => {
    const box = nav.getBoundingClientRect();
    const margin = box.width / 2;
    const inView: number[] = [];
    const near: number[] = [];
    let missing = 0;
    const tiles = [...nav.querySelectorAll<HTMLButtonElement>('button')];
    for (const button of tiles) {
      const index = names.indexOf(button.title);
      const r = button.getBoundingClientRect();
      if (r.right >= box.left - margin && r.left <= box.right + margin) near.push(index);
      if (r.right <= box.left || r.left >= box.right) continue;
      inView.push(index);
      const img = button.querySelector('img');
      if (!(img && img.complete && img.naturalWidth > 0)) missing += 1;
    }
    return { inView, near: { first: Math.min(...near), last: Math.max(...near) }, missing, tiles: tiles.length };
  }, library.names);
}

/** Waits until every tile in the strip's view shows its picture. */
async function stripComplete(strip: Locator, library: SeededLibrary, timeout = 30_000): Promise<Strip> {
  await expect.poll(async () => (await stripState(strip, library)).missing, { timeout }).toBe(0);
  return stripState(strip, library);
}

async function scrollStripTo(strip: Locator, fraction: number): Promise<void> {
  await strip.evaluate((el, f) => {
    el.scrollLeft = Math.round((el.scrollWidth - el.clientWidth) * f);
  }, fraction);
}

/** The grid's tiles at least partly in its view: their names, and whether each shows its picture. */
function gridInView(grid: Locator): Promise<{ readonly names: string[]; readonly complete: boolean }> {
  return grid.evaluate((el) => {
    const view = el.getBoundingClientRect();
    const cells = [...el.querySelectorAll<HTMLElement>('[role="gridcell"][data-item-id]')].filter((cell) => {
      const r = cell.getBoundingClientRect();
      return r.bottom > view.top && r.top < view.bottom;
    });
    const shows = (cell: HTMLElement) => {
      const img = cell.querySelector('img');
      return img !== null && img.complete && img.naturalWidth > 0;
    };
    return { names: cells.map((cell) => cell.title), complete: cells.length > 0 && cells.every(shows) };
  });
}

/**
 * Scrolls the grid to the middle of the library, lets its reads finish,
 * and opens the first photo in view there in the Edit view. The filmstrip,
 * and how many thumbnail reads had been made before it opened.
 */
async function openEditInTheMiddle(page: Page, grid: Locator, watch: ThumbnailWatch): Promise<{ strip: Locator; before: number }> {
  await grid.evaluate((el) => {
    el.scrollTop = Math.round(el.scrollHeight / 2);
  });
  await expect.poll(async () => (await gridInView(grid)).complete, { timeout: 30_000 }).toBe(true);
  await watch.quiet();
  const before = watch.reads.length;
  const first = (await gridInView(grid)).names[0] ?? '';
  await page.locator(`[role="gridcell"][title="${first}"]`).click();
  await page.keyboard.press('Enter');
  const strip = page.getByRole('navigation', { name: 'Filmstrip' });
  await expect(strip.getByRole('button', { name: first, exact: true })).toHaveAttribute('aria-current', 'true', { timeout: 30_000 });
  return { strip, before };
}

const between = (index: number, span: { first: number; last: number }) => index >= span.first - 1 && index <= span.last + 1;

test('the filmstrip reads only the thumbnails in and near its view, those in view first, and scrolling brings the next ones in', async ({ page }) => {
  test.setTimeout(240_000);
  const { grid, library, watch } = await openSeededLibrary(page, COUNT);
  await expect(grid.locator('img').first()).toBeVisible({ timeout: 30_000 });
  const { strip, before } = await openEditInTheMiddle(page, grid, watch);
  // The strip holds every photo, but only the ones near its view are in the page (Filmstrip's window).
  await expect(strip.locator('li[aria-setsize]').first()).toHaveAttribute('aria-setsize', String(COUNT));
  expect(await strip.getByRole('button').count()).toBeLessThan(COUNT);

  // Opening: the tiles in view show their pictures, and nothing was read beyond the strip's margin (the grid's reads included).
  const opened = await stripComplete(strip, library);
  await watch.quiet();
  const atOpen = watch.reads.length;
  const middle = opened.inView[0] ?? -1;
  expect(middle).toBeGreaterThan(300);
  const opening = watch.reads.slice(before).map((r) => r.index);
  for (const index of opening) expect(between(index, opened.near), `photo ${index} is near the view`).toBe(true);
  // A tile with no picture yet keeps its name and its box: the last one in the page, well past the read margin.
  const far = strip.getByRole('button').last();
  const farName = (await far.getAttribute('title')) ?? '';
  expect(library.names.indexOf(farName)).toBeGreaterThan(opened.near.last + 1);
  await expect(far).toContainText(farName);
  await expect(far.locator('img')).toHaveCount(0);

  // Drive holds its answers while the strip moves on: the reads it starts are the tiles now in view, not the margin's,
  // placed by the strip's own view and not by the grid's behind it; six at a time.
  watch.hold();
  await scrollStripTo(strip, 0.8);
  await expect.poll(() => watch.open(), { timeout: 30_000 }).toBe(READS_AT_ONCE);
  await page.waitForTimeout(1000);
  const moved = await stripState(strip, library);
  const started = watch.reads.slice(atOpen).map((r) => r.index);
  expect(started).toHaveLength(READS_AT_ONCE);
  for (const index of started) expect(moved.inView, `photo ${index} is in view`).toContain(index);

  // Drive answers: the view fills in, then its margin, and nothing further.
  watch.letGo();
  await stripComplete(strip, library);
  await watch.quiet();
  const scrolled = watch.reads.slice(atOpen).map((r) => r.index);
  for (const index of scrolled) expect(between(index, moved.near), `photo ${index} is near the view`).toBe(true);
  expect(new Set(scrolled).size).toBeGreaterThanOrEqual(moved.inView.length);
  expect(scrolled.length).toBeLessThanOrEqual(moved.near.last - moved.near.first + 3);
  expect(watch.peak()).toBeLessThanOrEqual(READS_AT_ONCE);
});

test('a tile that leaves the filmstrip’s view before its turn is never read', async ({ page }) => {
  test.setTimeout(240_000);
  const { grid, library, watch } = await openSeededLibrary(page, COUNT);
  await expect(grid.locator('img').first()).toBeVisible({ timeout: 30_000 });
  const { strip } = await openEditInTheMiddle(page, grid, watch);
  await stripComplete(strip, library);
  await watch.quiet();
  const before = watch.reads.length;

  // Held, the strip scrolls to where nothing has been read: six reads begin there, the rest of its view waits.
  watch.hold();
  await scrollStripTo(strip, 0.3);
  await expect.poll(() => watch.open(), { timeout: 30_000 }).toBe(READS_AT_ONCE);
  const passed = await stripState(strip, library);
  // On to the end before Drive answers anything.
  await scrollStripTo(strip, 1);
  await page.waitForTimeout(1000);
  watch.letGo();

  const end = await stripComplete(strip, library);
  await watch.quiet();
  expect(end.inView).toContain(COUNT - 1);
  const reads = watch.reads.slice(before).map((r) => r.index);
  // Of the view it passed, only the six reads already under way were made; everything else read is at the end.
  const fromPassed = reads.filter((index) => between(index, passed.near));
  expect(fromPassed).toHaveLength(READS_AT_ONCE);
  for (const index of reads.filter((i) => !between(i, passed.near))) expect(between(index, end.near), `photo ${index} is near the end`).toBe(true);
  expect(watch.peak()).toBeLessThanOrEqual(READS_AT_ONCE);
});
