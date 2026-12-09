import { expect, test, type Page } from './test';
import { openControl } from './edit-panel';
import { tiles } from './library';
import { fileNameOf, fixtureJpegs, GOOGLE_HOST, openPlayground, savedInThisBrowser, servePlayground, welcomedBrowser } from './playground';

/**
 * /playground: the sample set opens in the Edit view with no account,
 * keeps the visitor's changes in this browser, asks for Google Drive
 * instead of importing, and talks to no Google host. The set is the
 * fixture served by `page.route` (playground.ts), never the checkout's own.
 */

// A browser that has been to the site and through the welcome: the tests of a first visit start empty (below).
test.use({ actionTimeout: 15_000, storageState: async ({ baseURL }, use) => use(welcomedBrowser(baseURL ?? '')) });

/** Every host the page asked for something. */
function watchHosts(page: Page): Set<string> {
  const hosts = new Set<string>();
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http')) hosts.add(url.hostname);
  });
  return hosts;
}

/** Types Exposure into its readout: one history step. */
async function setExposure(page: Page, value: string): Promise<void> {
  await openControl(page, 'Exposure');
  const readout = page.getByLabel('Exposure value', { exact: true });
  await expect(readout).toBeEnabled({ timeout: 30_000 });
  await readout.fill(value);
  await readout.press('Enter');
}

/** The grid's photos, in their order, by file name. */
async function tileNames(page: Page): Promise<string[]> {
  return tiles(page).evaluateAll((els) => els.map((el) => (el.getAttribute('aria-label') ?? '').split(',')[0] ?? ''));
}

/** Opens a grid tile's photo with its Edit button. */
async function editTile(page: Page, id: string): Promise<void> {
  const tile = tiles(page).filter({ has: page.getByRole('button', { name: `Edit ${fileNameOf(id)}` }) });
  await tile.hover();
  await tile.getByRole('button', { name: /^Edit / }).click();
  await page.waitForFunction((name) => document.title.startsWith(`${name} – Edit`), fileNameOf(id));
}

const history = (page: Page) => page.getByTestId('history-list');
const ownPhotos = (page: Page) => page.getByRole('dialog', { name: 'Use your own photos' });
const welcome = (page: Page) => page.getByRole('dialog', { name: 'Welcome to the playground!' });

test.describe('a browser new to the site', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the first open welcomes the visitor over the editor, once', async ({ page }) => {
    const jpegs = await fixtureJpegs(page);
    await servePlayground(page, ['first', 'second'], jpegs);
    await openPlayground(page, 'first');
    await expect(welcome(page)).toBeVisible();
    await expect(welcome(page)).toContainText('This is a set of raw photos you can use to try out the tool.');
    await expect(welcome(page).getByRole('button', { name: "Let's go!" })).toBeFocused();
    await welcome(page).getByRole('button', { name: "Let's go!" }).click();
    await expect(welcome(page)).toHaveCount(0);
    // Focus goes back to the Edit view, not to the page's body.
    expect(await page.evaluate(() => document.activeElement !== document.body && document.activeElement !== null)).toBe(true);

    await page.reload();
    await page.waitForFunction((name) => document.title.startsWith(`${name} – Edit`), fileNameOf('first'));
    await expect(history(page)).toBeVisible({ timeout: 30_000 });
    await expect(welcome(page)).toHaveCount(0);
  });

  test('the front page opens the playground the first time, the start screen after, and its link goes back', async ({ page }) => {
    const jpegs = await fixtureJpegs(page);
    await servePlayground(page, ['first', 'second'], jpegs);
    await page.goto('/');
    await page.waitForFunction((name) => document.title.startsWith(`${name} – Edit`), fileNameOf('first'), { timeout: 30_000 });
    expect(new URL(page.url()).pathname).toBe('/playground');
    await expect(welcome(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(welcome(page)).toHaveCount(0);
    // Replaced, not pushed: Back leaves the site (the blank page the test began on), never to the front page and back here.
    await page.goBack();
    expect(page.url()).toBe('about:blank');

    // The second visit: the start screen, with the way back in.
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Photonamous' })).toBeVisible({ timeout: 15_000 });
    expect(new URL(page.url()).pathname).toBe('/');
    await page.getByRole('link', { name: 'Or try it in the playground' }).click();
    await page.waitForFunction((name) => document.title.startsWith(`${name} – Edit`), fileNameOf('first'), { timeout: 30_000 });
    await expect(welcome(page)).toHaveCount(0);
  });
});

test('opens the set’s first photo in the Edit view, with no account and no Google host', async ({ page }) => {
  const hosts = watchHosts(page);
  const jpegs = await fixtureJpegs(page);
  const served = await servePlayground(page, ['first', 'second', 'third'], jpegs);
  await openPlayground(page, 'first');
  await expect(page.getByText('Playground: sample photos')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kept in this browser' })).toBeVisible();
  // No account to leave.
  await expect(page.getByRole('button', { name: 'Close this library' })).toHaveCount(0);
  // The original is downloaded for the photo opened, not for the others.
  await expect.poll(() => served.originals.includes('first')).toBe(true);
  expect(served.originals.filter((id) => id !== 'first')).toEqual([]);
  expect([...hosts].filter((host) => GOOGLE_HOST.test(host))).toEqual([]);
});

test('Import photos and dropped photos ask for Google Drive: Not now stays, Connect goes to the start screen', async ({ page }) => {
  const jpegs = await fixtureJpegs(page);
  await servePlayground(page, ['first', 'second'], jpegs);
  await openPlayground(page, 'first');

  await page.getByRole('button', { name: 'Import photos' }).click();
  await expect(ownPhotos(page)).toBeVisible();
  await expect(ownPhotos(page).getByRole('button', { name: 'Connect Google Drive' })).toBeFocused();
  await ownPhotos(page).getByRole('button', { name: 'Not now' }).click();
  await expect(ownPhotos(page)).toHaveCount(0);

  // Photos dropped on the window: the same dialog, never the import sheet.
  await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'mine.jpg', { type: 'image/jpeg' }));
    for (const type of ['dragenter', 'dragover', 'drop']) window.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }));
  });
  await expect(ownPhotos(page)).toBeVisible();
  await expect(page.getByRole('dialog', { name: /^Import/ })).toHaveCount(0);

  await ownPhotos(page).getByRole('button', { name: 'Connect Google Drive' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  // The start screen, with `?connect` taken out of the address once read.
  await expect(page.getByRole('heading', { name: 'Photonamous' })).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
});

test('an edit survives a reload, and Start over clears it', async ({ page }) => {
  test.setTimeout(120_000);
  const jpegs = await fixtureJpegs(page);
  await servePlayground(page, ['first', 'second'], jpegs);
  await openPlayground(page, 'first');
  await setExposure(page, '0.83');
  await expect(history(page).getByRole('button', { name: 'Exposure +0.83' })).toBeVisible();

  // Committed in this browser before the reload: a reload in the same instant drops a write still under way, in any library.
  await expect.poll(() => savedInThisBrowser(page, '0.83')).toBe(true);
  await page.reload();
  await page.waitForFunction((name) => document.title.startsWith(`${name} – Edit`), fileNameOf('first'));
  await expect(history(page).getByRole('button', { name: 'Exposure +0.83' })).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Kept in this browser' }).click();
  await page.getByRole('button', { name: 'Start over' }).click();
  const confirm = page.getByRole('dialog', { name: 'Start over?' });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Delete my changes' }).click();
  await page.waitForFunction((name) => document.title.startsWith(`${name} – Edit`), fileNameOf('first'), { timeout: 30_000 });
  // As a new visitor finds it: the welcome again, and the photo as it came.
  await expect(welcome(page)).toBeVisible({ timeout: 30_000 });
  await welcome(page).getByRole('button', { name: "Let's go!" }).click();
  await expect(history(page).getByRole('button')).toHaveText(['Original'], { timeout: 30_000 });
});

test('?photo= opens that photo; Library is the set’s grid, in its order, and back', async ({ page }) => {
  const jpegs = await fixtureJpegs(page);
  await servePlayground(page, ['first', 'second', 'third'], jpegs);
  await openPlayground(page, 'third', '?photo=third');

  await page.getByRole('button', { name: 'Back to the library' }).click();
  await expect(tiles(page)).toHaveCount(3);
  expect(await tileNames(page)).toEqual(['first.jpg', 'second.jpg', 'third.jpg']);
  // The visitor imported nothing: no imports listed.
  await expect(page.getByRole('navigation', { name: 'Library' }).getByText('Recent imports')).toHaveCount(0);

  await editTile(page, 'second');
});

test('a new set reaches a browser that holds the old one: new photos in, removed ones out, changes kept', async ({ page }) => {
  test.setTimeout(120_000);
  const jpegs = await fixtureJpegs(page);
  await servePlayground(page, ['first', 'second', 'third'], jpegs);
  await openPlayground(page, 'first');
  await page.getByRole('button', { name: 'Back to the library' }).click();
  await expect(tiles(page)).toHaveCount(3);
  // A rating on a photo that stays in the set.
  await editTile(page, 'second');
  await setExposure(page, '0.57');
  await expect(history(page).getByRole('button', { name: 'Exposure +0.57' })).toBeVisible();

  await expect.poll(() => savedInThisBrowser(page, '0.57')).toBe(true);
  // The site publishes a new set: the first photo gone, a fourth added.
  await servePlayground(page, ['second', 'third', 'fourth'], jpegs);
  await openPlayground(page, 'second');
  await expect(history(page).getByRole('button', { name: 'Exposure +0.57' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Back to the library' }).click();
  await expect(tiles(page)).toHaveCount(3);
  // In the new set's order: the added photo takes its place after the one before it.
  expect(await tileNames(page)).toEqual(['second.jpg', 'third.jpg', 'fourth.jpg']);
});
