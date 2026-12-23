import type { Route } from '@playwright/test';
import { BLOB_BODY_SKIP, expect, test, type Page } from './test';
import { gisStubInitScript, routeFakeDrive } from '../../../packages/photos-core/test-support/playwright-fake-drive';
import type { FakeDrive } from '../../../packages/photos-core/test-support/fake-drive';
import { generatedJpeg, importFiles, shownCount, tiles } from './library';

/**
 * Previews following an edit from the grid, on the fake Drive: what each
 * tile says while the background renders run (only the one rendering and
 * the next say "Updating"; the rest are out of date; a failure says so),
 * and a token that runs out sets the renders aside instead of holding the
 * queue, the Saving and storage panel says they wait for sign-in, and one
 * Reconnect brings them all up to date.
 *
 * With PREVIEW_REFRESH_SHOTS=<folder> it saves a picture of each state
 * there; with PREVIEW_REFRESH_FIFTY=1 the second test runs on fifty photos
 * and writes what it measured (states over time, scrolling) beside them.
 */

const MINUTE = 60_000;
const SHOTS = process.env.PREVIEW_REFRESH_SHOTS;
const FIFTY = process.env.PREVIEW_REFRESH_FIFTY === '1';

test.skip(BLOB_BODY_SKIP.skip, BLOB_BODY_SKIP.reason);

async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it now' }).click();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible({ timeout: 30_000 });
}

/** The hour is up: Drive refuses the token in use, and Google's next grant is `next`. */
async function tokenRunsOut(page: Page, drive: FakeDrive, used: string, next: string): Promise<void> {
  drive.revokeToken(used);
  drive.addToken(next);
  await page.evaluate((value) => Reflect.set(Reflect.get(window, '__lopsyGisStub') as object, 'token', value), next);
  await page.clock.setSystemTime(new Date(Date.now() + 61 * MINUTE));
}

/** Empties the device's cache of originals, so a render reads each original from Drive. */
async function forgetOriginalsOnDevice(page: Page): Promise<void> {
  const removed = await page.evaluate(async () => {
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]>; keys(): AsyncIterable<string> };
    const root = (await navigator.storage.getDirectory()) as Dir;
    let count = 0;
    for await (const [, handle] of root.entries()) {
      if (handle.kind !== 'directory') continue;
      const originals = await (handle as Dir).getDirectoryHandle('originals').catch(() => null);
      if (!originals) continue;
      const names: string[] = [];
      for await (const name of (originals as Dir).keys()) names.push(name);
      // The cache writes and drops its own files meanwhile (parts, its index), so a listed name may already be gone.
      for (const name of names) {
        await originals.removeEntry(name, { recursive: true }).catch((error: unknown) => {
          if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
        });
      }
      count += names.length;
    }
    return count;
  });
  expect(removed, 'originals kept on the device').toBeGreaterThan(0);
}

async function importPhotos(page: Page, count: number): Promise<void> {
  const files = [];
  for (let i = 0; i < count; i++) files.push({ name: `photo-${String(i + 1).padStart(2, '0')}.jpg`, buffer: await generatedJpeg(page, (i * 37) % 360, 480, 320) });
  await importFiles(page, files);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect.poll(() => shownCount(page), { timeout: 120_000 }).toBe(count);
  await expect(page.locator('[role="gridcell"]:not([data-preview-state="current"])')).toHaveCount(0, { timeout: 60_000 });
}

/** The grid's tile size (the view bar's slider): small enough, every tile of fifty is in the page. */
async function thumbSize(page: Page, px: number): Promise<void> {
  await page.getByRole('slider', { name: 'Thumbnail size' }).fill(String(px));
}

/**
 * Scrolls the grid down and up for `ms` with the wheel while the page
 * counts its frames: the gaps between frames, in ms.
 */
async function scrollFrames(page: Page, ms: number): Promise<{ frames: number; p50: number; p95: number; max: number; over50: number }> {
  await page.evaluate(() => {
    const gaps: number[] = [];
    Reflect.set(window, '__frameGaps', gaps);
    let last = performance.now();
    const step = (now: number) => {
      gaps.push(now - last);
      last = now;
      if (Reflect.get(window, '__frameGaps') === gaps) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const grid = page.getByRole('grid').first();
  const box = await grid.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const end = Date.now() + ms;
  let down = true;
  let steps = 0;
  while (Date.now() < end) {
    await page.mouse.wheel(0, down ? 240 : -240);
    await page.waitForTimeout(16);
    if (++steps % 15 === 0) down = !down;
  }
  const gaps = await page.evaluate(() => {
    const kept = (Reflect.get(window, '__frameGaps') as number[]).slice(1);
    Reflect.set(window, '__frameGaps', null);
    return kept;
  });
  const sorted = [...gaps].sort((a, b) => a - b);
  const at = (q: number) => Math.round((sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0) * 10) / 10;
  return { frames: gaps.length, p50: at(0.5), p95: at(0.95), max: at(1), over50: gaps.filter((g) => g > 50).length };
}

/** Selects every photo and applies a preset to them from the grid. */
async function presetOnAll(page: Page, name: string): Promise<void> {
  await tiles(page).first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Presets', exact: true }).click();
  await page.getByRole('menu', { name: 'Presets' }).getByRole('menuitem', { name }).click();
}

/** How many tiles in the page are in each state. */
async function stateCounts(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => {
    const counts: Record<string, number> = { current: 0, updating: 0, 'out-of-date': 0, failed: 0 };
    for (const tile of document.querySelectorAll('[role="gridcell"][data-preview-state]')) {
      const state = tile.getAttribute('data-preview-state') ?? '';
      counts[state] = (counts[state] ?? 0) + 1;
    }
    return counts;
  });
}

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test('a token that runs out sets background previews aside: the tiles stay out of date, the panel says why, and one Reconnect brings them up to date', async ({ page }) => {
  test.setTimeout(240_000);
  await page.clock.install();
  const drive = await routeFakeDrive(page.context());
  await page.addInitScript(gisStubInitScript());
  await signIn(page);
  await importPhotos(page, 6);
  await forgetOriginalsOnDevice(page);
  await tokenRunsOut(page, drive, 'test-token', 'token-2');

  await presetOnAll(page, 'Punchy');
  // Every render is refused for sign-in at once: none waits, and none of the tiles turns for ever.
  await expect(page.locator('[role="gridcell"][data-preview-state="out-of-date"]')).toHaveCount(6, { timeout: 30_000 });
  await expect(page.locator('[role="gridcell"][data-preview-state="updating"]')).toHaveCount(0);
  await expect(page.locator('[role="gridcell"][data-preview-state="failed"]')).toHaveCount(0);
  const mark = tiles(page).first().getByRole('img', { name: 'Preview out of date' });
  await expect(mark).toHaveAttribute('title', 'Out of date. Waiting for you to sign in to Google Drive again.');
  await expect(page.getByRole('banner').getByRole('button', { name: 'Reconnect Google Drive' })).toBeVisible();
  await shot(page, 'grid-waiting-for-sign-in');

  // The header's saving button (its words follow the sync's state, paused here for sign-in).
  await page.getByRole('banner').locator('button[aria-haspopup="dialog"][data-state]').click();
  const panel = page.getByRole('dialog', { name: 'Saving and storage' });
  await expect(panel.getByText('6 previews waiting for Google Drive sign-in: use Reconnect Google Drive to carry on.')).toBeVisible({ timeout: 30_000 });
  await shot(page, 'panel-waiting-for-sign-in');
  await page.keyboard.press('Escape');

  // One Reconnect: every one is rendered, and no tile is left saying anything.
  await page.getByRole('banner').getByRole('button', { name: 'Reconnect Google Drive' }).click();
  await expect(page.locator('[role="gridcell"][data-preview-state="current"]')).toHaveCount(6, { timeout: 120_000 });
  await expect(page.getByRole('img', { name: /^(Updating|Preview out of date)$/ })).toHaveCount(0);
});

test('while previews catch up only the one rendering and the next say Updating, the rest are out of date, and a failure says why', async ({ page, context }) => {
  const count = FIFTY ? 50 : 8;
  test.setTimeout(FIFTY ? 900_000 : 240_000);
  if (FIFTY) await page.setViewportSize({ width: 1600, height: 1000 });
  await routeFakeDrive(context);
  await page.addInitScript(gisStubInitScript());
  await signIn(page);
  await importPhotos(page, count);
  // Every tile in the page, so each one's state can be read.
  if (FIFTY) await thumbSize(page, 96);
  await forgetOriginalsOnDevice(page);

  // Each original takes a moment to arrive, so the queue can be watched; the first one asked for is gone from Drive.
  const asked = new Set<string>();
  let missing: string | null = null;
  await context.route(/alt=media/, async (route: Route) => {
    const id = /\/files\/([^/?]+)/.exec(route.request().url())?.[1] ?? '';
    if (!asked.has(id)) {
      asked.add(id);
      missing ??= id;
    }
    if (id === missing) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 404, message: 'File not found' } }) });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.fallback().catch(() => undefined);
  });

  const started = Date.now();
  await presetOnAll(page, 'Punchy');
  const samples: { ms: number; counts: Record<string, number> }[] = [];
  let shotUpdating = false;
  let shotFailed = false;
  for (;;) {
    const counts = await stateCounts(page);
    samples.push({ ms: Date.now() - started, counts });
    expect(counts['updating'] ?? 0, 'tiles saying Updating at once').toBeLessThanOrEqual(2);
    if (!shotUpdating && (counts['updating'] ?? 0) > 0 && (counts['out-of-date'] ?? 0) > 0) {
      await shot(page, 'grid-updating-and-out-of-date');
      shotUpdating = true;
    }
    if (!shotFailed && (counts['failed'] ?? 0) > 0 && (counts['updating'] ?? 0) > 0) {
      await shot(page, 'grid-failed-while-others-update');
      shotFailed = true;
    }
    if ((counts['updating'] ?? 0) === 0 && (counts['out-of-date'] ?? 0) === 0 && samples.length > 2) break;
    expect(Date.now() - started, 'previews caught up').toBeLessThan(FIFTY ? 600_000 : 180_000);
    await page.waitForTimeout(250);
  }
  const caughtUpMs = Date.now() - started;

  const failed = page.locator('[role="gridcell"][data-preview-state="failed"]');
  await expect(failed).toHaveCount(1);
  const why = failed.getByRole('button', { name: /^Preview not updated: / });
  await expect(why).toHaveAccessibleName('Preview not updated: Its original could not be found in storage.');
  await why.focus();
  await shot(page, 'tile-failed-focused');
  await why.click();
  await expect(page.getByText(/its preview could not be updated to show its edits\. Its original could not be found in storage\./)).toBeVisible();
  await shot(page, 'failed-reason-message');

  if (FIFTY) {
    // Scrolling while previews catch up (tile states changing) against scrolling once they are all current, at a
    // size where the grid scrolls: another preset, so the queue runs again.
    await page.keyboard.press('Escape');
    await thumbSize(page, 260);
    await presetOnAll(page, 'Monochrome');
    await expect.poll(async () => (await stateCounts(page))['out-of-date'] ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
    const during = await scrollFrames(page, 4000);
    const duringCounts = await stateCounts(page);
    await expect
      .poll(async () => page.locator('[role="gridcell"][data-preview-state="updating"], [role="gridcell"][data-preview-state="out-of-date"]').count(), {
        timeout: 600_000,
        intervals: [1000],
      })
      .toBe(0);
    // Off screen tiles are rendered in the background budget; wait for the panel to have nothing left but the failure.
    await page.getByRole('banner').locator('button[aria-haspopup="dialog"][data-state]').click();
    await expect(page.getByRole('dialog', { name: 'Saving and storage' }).getByText(/previews? to update/)).toHaveCount(0, { timeout: 600_000 });
    await page.keyboard.press('Escape');
    const after = await scrollFrames(page, 4000);
    if (SHOTS) {
      const { writeFileSync } = await import('node:fs');
      writeFileSync(`${SHOTS}/fifty-measured.json`, JSON.stringify({ count, caughtUpMs, scrolling: { during, duringCounts, after }, samples }, null, 2));
    }
  }
});
