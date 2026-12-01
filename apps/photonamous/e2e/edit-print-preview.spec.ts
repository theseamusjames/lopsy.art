import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from './test';
import { openGeneratedImage, openHarness, waitForReady } from './harness';

/**
 * Preview a print: a printer profile added from a file, the preview turned
 * on, the canvas changes, the printer's gamut warning greys what it cannot
 * make, and exports are the same bytes as without it.
 *
 * The profile is SYNTHETIC: an invented printer whose prints have half the
 * chroma of sRGB, written by the engine's own tests
 * (`engine/core/tests/support/synthetic_icc.rs`,
 * `the_e2e_fixture_is_the_synthetic_printer`). It is no real printer's.
 */
export const SYNTHETIC_PRINT_PROFILE = fileURLToPath(new URL('./fixtures/synthetic-print.icc', import.meta.url));

const canvas = (page: Page) => page.getByTestId('edit-view').locator('canvas').first();

/** The canvas as the page shows it: its PNG's digest, and how many of its pixels are the warning's middle grey. */
async function look(page: Page): Promise<{ readonly digest: string; readonly grey: number }> {
  const shot = await canvas(page).screenshot();
  return page.evaluate(async (png) => {
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const out = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let grey = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
      if (r >= 126 && r <= 129 && Math.abs(r - g) <= 1 && Math.abs(g - b) <= 1) grey++;
    }
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return { digest: Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join(''), grey };
  }, shot.toString('base64'));
}

async function exportDigest(page: Page, index: number): Promise<string> {
  return page.evaluate(async (n) => {
    const blob = window.__photosHarness?.exports[n]?.blob;
    if (!blob) throw new Error('no export');
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }, index);
}

async function exportOnce(page: Page, count: number): Promise<void> {
  await page.getByRole('button', { name: 'Export' }).click();
  await page.waitForFunction((n) => (window.__photosHarness?.exports.length ?? 0) > n, count);
}

test('a printer profile previews the print on screen, marks what it cannot make, and never reaches an export', async ({ page }) => {
  await openHarness(page);
  // Saturated red fading to a muted blue, with a light grey square: the red is far outside the invented printer's gamut.
  await openGeneratedImage(page, 640, 480, 'image/png', ['#ff1010', '#506070', '#b4b4b4']);
  await waitForReady(page);
  await expect(page.getByTestId('histogram')).toHaveAttribute('data-ready', 'true');
  await exportOnce(page, 0);
  const before = await look(page);
  expect(before.grey).toBe(0);

  const toggle = page.getByTestId('tool-print-preview');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  // With no profile yet, the toggle opens the options.
  await toggle.click();
  const panel = page.getByTestId('print-preview-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('No printer profiles yet');

  // A file that is not a profile is refused with the engine's sentence, and nothing is kept.
  await page.getByTestId('print-profile-input').setInputFiles({ name: 'not-a-profile.icc', mimeType: 'application/vnd.iccprofile', buffer: Buffer.from('not an ICC profile at all') });
  await expect(page.getByRole('alert').getByText(/cannot be used to preview a print\. This file is \d+ bytes, too small to be an ICC profile\./)).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  await page.getByTestId('print-profile-input').setInputFiles(SYNTHETIC_PRINT_PROFILE);
  await expect(page.getByRole('status').getByText(/Added “Synthetic small-gamut printer, RGB, v4 \(test\)”/)).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('combobox', { name: 'Printer and paper' })).toHaveValue(/.+/);

  // The canvas changes: the print is duller than the screen, and nothing is marked yet.
  await expect.poll(async () => (await look(page)).digest, { timeout: 15_000 }).not.toBe(before.digest);
  const previewed = await look(page);
  expect(previewed.grey).toBe(0);

  // The warning: the red the printer cannot make turns grey.
  await page.getByTestId('print-preview-warn').check();
  await expect.poll(async () => (await look(page)).grey, { timeout: 15_000 }).toBeGreaterThan(5000);

  // Each intent previews; from the keyboard too.
  const clip = panel.getByRole('radio', { name: /Clip them/ });
  const fit = panel.getByRole('radio', { name: /Fit them in smoothly/ });
  await fit.focus();
  await page.keyboard.press('ArrowDown');
  await expect(clip).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await look(page)).grey, { timeout: 15_000 }).toBeGreaterThan(5000);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // Exports are the same bytes with the preview and its warning on.
  await exportOnce(page, 1);
  expect(await exportDigest(page, 1)).toBe(await exportDigest(page, 0));
  // And the preview is back on screen after the export drew.
  await expect.poll(async () => (await look(page)).grey, { timeout: 15_000 }).toBeGreaterThan(5000);

  // Off from the keyboard: the screen is the photo again.
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await look(page)).digest, { timeout: 15_000 }).toBe(before.digest);
});
