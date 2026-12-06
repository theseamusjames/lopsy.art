import { expect, test, type Page } from './test';
import { openControl } from './edit-panel';
import {
  fullSizeLoads,
  HOLD_WORKING_IMAGE,
  imageStats,
  isAtFullSize,
  openGeneratedImage,
  openHarness,
  previewCount,
  waitForFullSize,
  waitForPreview,
  waitForReady,
} from './harness';
import { generatedJpeg, importFiles, tiles } from './library';
import { isScreenCurrent } from './screen-pictures';

/**
 * The Edit view shows a photo at its full size without being asked: the
 * working image is the first view, and a moment after the photo is ready
 * (src/edit/EditView/use-full-size.ts) the full size replaces it, with no
 * zoom and the picture where it was. A photo that is left before then asks
 * for nothing, leaving a photo ends a load under way, and a phone-sized
 * window keeps the working image until it is zoomed into, its previews
 * included (src/edit/EditView/use-previews.ts).
 *
 * The photos are JPEGs larger than a working image (2048 px on the long
 * edge in these windows). A development build's `?full-size-delay=N`
 * (src/engine/develop-override.ts) sets the moment, where a test has
 * something to do before it. A camera file's own test is in
 * edit-raf.spec.ts, the held working image's in edit-view.spec.ts.
 */

interface ViewState {
  readonly zoom: number;
  readonly panX: number;
  readonly panY: number;
  readonly isFit: boolean;
  readonly image: { width: number; height: number } | null;
  readonly document: { width: number; height: number };
}

async function viewState(page: Page): Promise<ViewState> {
  return page.evaluate(() => {
    const engine = window.__photonamousScreenEngine;
    if (!engine) throw new Error('no screen engine (a development build is needed)');
    return { ...engine.view(), image: engine.imageSize(), document: engine.documentSize() };
  });
}

/**
 * Straighten's angle that keeps less than 2048 px of a 4000 × 3000 photo's
 * 2048 px working image (about 1917 px on the long edge), and more than
 * 2048 px of its full size (about 3744 px).
 */
const SMALL_STRAIGHTEN = '3';

/** What `actWhenReady` saw as it acted: the loads until then, and the view and image it left. */
interface ActedWhenReady {
  readonly loads: { started: number; loaded: number };
  readonly isAtFullSize: boolean;
  readonly view: { zoom: number; panX: number; panY: number; isFit: boolean };
  readonly image: { width: number; height: number } | null;
}

type ReadyAction =
  /** The view at `zoom` of the photo's own size, its centre panned by (panX, panY) CSS pixels. */
  | { readonly kind: 'view'; readonly zoom: number; readonly panX: number; readonly panY: number }
  /** The other photo in the filmstrip, clicked. */
  | { readonly kind: 'next' };

/**
 * Does `action` the moment the Edit view says its photo is ready
 * (`data-status`), in the same task, and keeps what it saw for
 * `actedWhenReady`. The full size is asked for a moment after that
 * (use-full-size.ts); acting in the same task is before then however slow
 * the machine, where a test that waits for the status and then acts over
 * the protocol may be seconds later (on CI's SwiftShader it was, and the
 * full size had come). Call it before the photo is opened.
 */
async function actWhenReady(page: Page, action: ReadyAction): Promise<void> {
  await page.evaluate((action) => {
    const holder = window as unknown as { __actedWhenReady?: ActedWhenReady | { error: string } };
    delete holder.__actedWhenReady;
    const observer = new MutationObserver(() => {
      if (document.querySelector('[data-testid="edit-view"]')?.getAttribute('data-status') !== 'ready') return;
      observer.disconnect();
      const engine = window.__photonamousScreenEngine;
      if (!engine) {
        holder.__actedWhenReady = { error: 'no screen engine (a development build is needed)' };
        return;
      }
      const loads = engine.fullSizeLoads();
      const isAtFullSize = engine.isSettled();
      if (action.kind === 'view') engine.setView(action.zoom, action.panX, action.panY);
      else {
        const other = document.querySelector<HTMLButtonElement>('nav[aria-label="Filmstrip"] button:not([aria-current="true"])');
        if (!other) {
          holder.__actedWhenReady = { error: 'no other photo in the filmstrip' };
          return;
        }
        other.click();
      }
      holder.__actedWhenReady = { loads, isAtFullSize, view: { ...engine.view() }, image: engine.imageSize() };
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-status'] });
  }, action);
}

/** What `actWhenReady` saw, once the photo has been ready (polled: the page goes on with its work meanwhile). */
async function actedWhenReady(page: Page, timeout = 120_000): Promise<ActedWhenReady> {
  const handle = await page.waitForFunction(
    () => (window as unknown as { __actedWhenReady?: ActedWhenReady | { error: string } }).__actedWhenReady ?? null,
    undefined,
    { timeout },
  );
  const acted = (await handle.jsonValue()) as ActedWhenReady | { error: string };
  if ('error' in acted) throw new Error(acted.error);
  return acted;
}

/** The Edit panel with Straighten's section open, as a person who has opened it. */
async function showStraighten(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('photonamous.edit-tools-open', JSON.stringify({ framing: true }));
    localStorage.setItem('photonamous.edit-group', 'framing');
  });
}

/** Types Straighten's angle, and answers the index of the preview recorded for that edit once it is. */
async function straighten(page: Page, angle: string, timeout?: number): Promise<number> {
  const count = await previewCount(page);
  await openControl(page, 'Angle');
  const box = page.getByLabel('Angle value', { exact: true });
  await box.scrollIntoViewIfNeeded();
  await box.fill(angle);
  await box.press('Enter');
  await waitForPreview(page, count, timeout);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
  return count;
}

test('a photo opened in the Edit view reaches its full size without zooming, fitted as it was', async ({ page }) => {
  await openHarness(page);
  await openGeneratedImage(page, 6000, 4000);
  await waitForReady(page);
  const zoom = page.getByTestId('zoom-readout');
  const fit = await zoom.inputValue();
  expect(Number(fit.replace('%', ''))).toBeLessThan(40);

  await waitForFullSize(page, 60_000);
  const full = await viewState(page);
  expect(full.image).toEqual({ width: 6000, height: 4000 });
  expect(full.document).toEqual({ width: 6000, height: 4000 });
  expect(full.isFit).toBe(true);
  expect([full.panX, full.panY]).toEqual([0, 0]);
  await expect(zoom).toHaveValue(fit);
  // Once, and said as any full-size load is.
  expect(await fullSizeLoads(page)).toEqual({ started: 1, loaded: 1 });
  await expect(page.getByTestId('edit-status')).toHaveText('Full resolution loaded');
  // Nothing more is asked for by zooming in.
  await page.getByRole('button', { name: 'Full', exact: true }).click();
  await expect(zoom).toHaveValue('100%');
  await expect(page.getByTestId('loading-badge')).toHaveCount(0);
  expect(await fullSizeLoads(page)).toEqual({ started: 1, loaded: 1 });
});

test('a view chosen before the full size comes is kept when it does', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openHarness(page);
  // On the working image, below 50 % (which would ask for the full size): zoomed a little and moved away from
  // the centre, as the photo becomes ready, so before the full size is asked for by itself.
  await actWhenReady(page, { kind: 'view', zoom: 0.45, panX: -300, panY: -200 });
  await openGeneratedImage(page, 6000, 4000);
  await waitForReady(page);
  const acted = await actedWhenReady(page);
  expect(acted.loads).toEqual({ started: 0, loaded: 0 });
  expect(acted.isAtFullSize).toBe(false);
  expect(acted.image?.width ?? 0).toBeLessThan(6000);
  const chosen = acted.view;
  expect(chosen.isFit).toBe(false);
  expect([Math.round(chosen.panX), Math.round(chosen.panY)]).toEqual([-300, -200]);
  const zoom = page.getByTestId('zoom-readout');

  // By itself: the same percentage of the photo, the same part of it at the stage's centre.
  await waitForFullSize(page, 60_000);
  const full = await viewState(page);
  expect(full.image).toEqual({ width: 6000, height: 4000 });
  await expect(zoom).toHaveValue('45%');
  expect(full.isFit).toBe(false);
  expect(Math.abs(full.panX - chosen.panX)).toBeLessThan(1);
  expect(Math.abs(full.panY - chosen.panY)).toBeLessThan(1);
  expect(await fullSizeLoads(page)).toEqual({ started: 1, loaded: 1 });
});

test('a photo left before its full size is asked for starts no load, and the next photo loads its own', async ({ page }) => {
  test.setTimeout(240_000);
  // Each original takes five seconds to come, as from Google Drive, and the full size is asked for three
  // seconds after a photo is ready: the photo left behind would start its load while the next is still read.
  await page.goto('/?full-size-delay=3000&original-delay=5000');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  await importFiles(page, [
    { name: 'first.jpg', buffer: await generatedJpeg(page, 120, 3000, 2000) },
    { name: 'second.jpg', buffer: await generatedJpeg(page, 280, 2800, 2100) },
  ]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(tiles(page)).toHaveCount(2);
  // The import's previews are in place: a step along the filmstrip waits for previews that are not.
  for (const tile of await tiles(page).all()) await expect(tile).toHaveAttribute('data-preview-hash', /.+/, { timeout: 60_000 });

  // On to the next photo from the filmstrip as soon as the first is ready, before its full size is asked for.
  await actWhenReady(page, { kind: 'next' });
  const tile = page.locator('[data-asset-id]', { has: page.getByRole('button', { name: 'Edit first.jpg' }) });
  await tile.hover();
  await tile.getByRole('button', { name: 'Edit first.jpg' }).click();
  const edit = page.getByTestId('edit-view');
  expect((await actedWhenReady(page)).loads).toEqual({ started: 0, loaded: 0 });
  await expect(edit.getByRole('heading', { name: 'second.jpg' })).toBeVisible();
  await expect(edit).toHaveAttribute('data-status', 'loading');

  // Its original has come, later than the first photo's load would have started: none did.
  await waitForReady(page, 120_000);
  expect(await fullSizeLoads(page)).toEqual({ started: 0, loaded: 0 });
  await expect(edit.getByTestId('loading-badge')).toHaveCount(0);

  // The photo that stays reaches its own full size.
  await waitForFullSize(page, 60_000);
  expect((await viewState(page)).image).toEqual({ width: 2800, height: 2100 });
  expect(await fullSizeLoads(page)).toEqual({ started: 1, loaded: 1 });
});

test('leaving a photo ends its full-size load, before the next photo’s original has come', async ({ page }) => {
  test.setTimeout(240_000);
  // Held on the working image, so the load starts when the test asks; each original takes four seconds to come.
  await page.goto(`/?${HOLD_WORKING_IMAGE}&original-delay=4000`);
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  await importFiles(page, [
    { name: 'first.jpg', buffer: await generatedJpeg(page, 120, 6000, 4000) },
    { name: 'second.jpg', buffer: await generatedJpeg(page, 280, 2800, 2100) },
  ]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(tiles(page)).toHaveCount(2);
  // The import's previews are in place: a step along the filmstrip waits for previews that are not.
  for (const tile of await tiles(page).all()) await expect(tile).toHaveAttribute('data-preview-hash', /.+/, { timeout: 60_000 });

  const tile = page.locator('[data-asset-id]', { has: page.getByRole('button', { name: 'Edit first.jpg' }) });
  await tile.hover();
  await tile.getByRole('button', { name: 'Edit first.jpg' }).click();
  await waitForReady(page, 120_000);
  const edit = page.getByTestId('edit-view');
  await expect(edit.getByRole('heading', { name: 'first.jpg' })).toBeVisible();

  // Zoomed to 100 %, which starts the load, and on to the other photo in the same breath.
  const atSwitch = await page.evaluate(() => {
    const engine = window.__photonamousScreenEngine;
    const other = document.querySelector<HTMLButtonElement>('nav[aria-label="Filmstrip"] button:not([aria-current="true"])');
    if (!engine || !other) throw new Error('no screen engine, or no other photo in the filmstrip');
    engine.setView(1, 0, 0);
    const loads = engine.fullSizeLoads();
    other.click();
    return loads;
  });
  expect(atSwitch).toEqual({ started: 1, loaded: 0 });
  await expect(edit.getByRole('heading', { name: 'second.jpg' })).toBeVisible();
  await expect(edit).toHaveAttribute('data-status', 'loading');
  await expect(edit.getByTestId('loading-badge').filter({ hasText: 'Loading full resolution…' })).toHaveCount(0);

  // The next photo's original came four seconds later: the load left behind had long been ended, and replaced nothing.
  await waitForReady(page, 120_000);
  expect(await fullSizeLoads(page)).toEqual({ started: 1, loaded: 0 });
  expect((await viewState(page)).image?.width ?? 0).toBeLessThan(2800);
});

test('the previews of a photo straightened smaller than a working image are made from its full size, on their own engine', async ({ page }) => {
  test.setTimeout(180_000);
  await showStraighten(page);
  // Held on the working image: the screen's engine never loads the full size here.
  await openHarness(page, { fullSize: 'held' });
  await openGeneratedImage(page, 4000, 3000);
  await waitForReady(page);
  await waitForPreview(page, 0);
  expect(await fullSizeLoads(page)).toEqual({ started: 0, loaded: 0 });

  const index = await straighten(page, SMALL_STRAIGHTEN, 120_000);
  // The previews are rendered on the export renderer's engine (D2), which loads the full size for them: the screen's
  // engine keeps its working image, smaller than a preview's 2048 px once straightened.
  expect(await fullSizeLoads(page)).toEqual({ started: 0, loaded: 0 });
  expect(await isAtFullSize(page)).toBe(false);
  const state = await viewState(page);
  expect(Math.max(state.document.width, state.document.height)).toBeLessThan(2048);
  const preview = await imageStats(page, { kind: 'preview', index, which: 'screen' });
  expect(Math.max(preview.width, preview.height)).toBe(2048);
});

test.describe('in a phone-sized window', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a photo stays on its working image until it is zoomed into', async ({ page }) => {
    await openHarness(page);
    await openGeneratedImage(page, 4000, 3000);
    await waitForReady(page);
    // Well past the moment a desktop window asks for the full size.
    await page.waitForTimeout(2000);
    expect(await isAtFullSize(page)).toBe(false);
    expect(await fullSizeLoads(page)).toEqual({ started: 0, loaded: 0 });
    expect((await viewState(page)).image?.width ?? 0).toBeLessThan(4000);
    await expect(page.getByTestId('loading-badge')).toHaveCount(0);

    // Zoomed to 100 %: the full size loads, as it always has.
    await page.evaluate(() => window.__photonamousScreenEngine?.setView(1, 0, 0));
    await waitForFullSize(page, 60_000);
    expect((await viewState(page)).image).toEqual({ width: 4000, height: 3000 });
    expect(await fullSizeLoads(page)).toEqual({ started: 1, loaded: 1 });
  });

  test('the previews of a photo straightened smaller than its working image are made from that image', async ({ page }) => {
    await showStraighten(page);
    await openHarness(page);
    await openGeneratedImage(page, 4000, 3000);
    await waitForReady(page);
    await waitForPreview(page, 0);
    const edit = page.getByTestId('edit-view');
    await edit.getByRole('group', { name: 'Panels' }).getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(edit.locator('[data-drawer]')).toHaveAttribute('aria-label', 'Edit');

    // A desktop window's preview would load the full size here: the document is under 2048 px on its long edge.
    const index = await straighten(page, SMALL_STRAIGHTEN);
    expect(await fullSizeLoads(page)).toEqual({ started: 0, loaded: 0 });
    expect(await isAtFullSize(page)).toBe(false);
    const state = await viewState(page);
    expect(state.image?.width ?? 0).toBeLessThan(4000);
    expect(Math.max(state.document.width, state.document.height)).toBeLessThan(2048);
    // At most the document's size: a preview is never enlarged.
    const preview = await imageStats(page, { kind: 'preview', index, which: 'screen' });
    expect(preview.width).toBeLessThanOrEqual(state.document.width);
    expect(preview.height).toBeLessThanOrEqual(state.document.height);
    expect(Math.max(preview.width, preview.height)).toBeLessThan(2048);
  });
});
