/**
 * Opens each DNG and ARW sample (and one RAF, to compare) in the Edit view
 * at its default recipe and saves captures named by the sample:
 * `<stem>-picture.png`, the canvas the photo is drawn in (Fit, the working
 * image); `<stem>-edit-view.png`, the whole window; and
 * `<stem>-full-centre.png`, the canvas at 100 % (Full) on the middle of the
 * full-size picture, where the full-size bands meet. A file the app
 * refuses would be captured with the Edit view saying why (`isRefused`;
 * none of today's samples is).
 * A sample marked `isMinusTwo` is also captured with Exposure at −2
 * (`<stem>-minus2-picture.png`), where clipped highlights show their colour.
 * `<stem>-menus.txt` lists what the Profile and White balance menus offer
 * and what Temperature reads (a native menu cannot be captured open), and
 * a file with more than one look to open with (a ProRAW: Camera and
 * Standard) also gets `<stem>-<profile>-picture.png` for each. See
 * raw-review.config.ts for how to run it.
 *
 * Output: RAW_REVIEW_OUT, by default
 * samples/linear-pipeline-review/app-renders/raw-path/ at the top of this
 * checkout (git-ignored, as all of samples/ is).
 */
import { expect, test } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOLD_WORKING_IMAGE, settledPreview, waitForPreview } from './harness';
import { openTool } from './edit-panel';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.RAW_REVIEW_OUT ?? join(here, '../../../samples/linear-pipeline-review/app-renders/raw-path');

interface Sample {
  readonly dir: string | undefined;
  readonly name: string;
  /** The Edit view refuses it: captured with its message. */
  readonly isRefused?: boolean;
  /** Also captured with Exposure at −2 (`<stem>-minus2-picture.png`), to see what clipped highlights become when pulled down. */
  readonly isMinusTwo?: boolean;
}

const arw = process.env.LOPSY_ARW_SAMPLES;
const proraw = process.env.LOPSY_DNG_SAMPLES;
const adobe = process.env.LOPSY_DNG_ADOBE_SAMPLES;
const camera = process.env.LOPSY_DNG_CAMERA_SAMPLES;
const raf = process.env.LOPSY_RAF_SAMPLES;

const SAMPLES: readonly Sample[] = [
  { dir: arw, name: 'ILCE-7M4_DSC06677_FullFrame-Raw-Compressed.ARW', isMinusTwo: true },
  { dir: arw, name: 'ILCE-7M4_DSC06673_FullFrame-Raw-Uncompressed.ARW' },
  { dir: arw, name: 'ILCE-7M4_DSC06674_FullFrame-LossLess-Compressed-Large.ARW' },
  { dir: arw, name: 'ILCE-7M3_DSC0009.ARW' },
  { dir: arw, name: 'ILCE-6000_DSC01542.ARW' },
  { dir: arw, name: 'DSC-RX100M3_DSC00734.ARW' },
  { dir: adobe, name: '5D3-adobe-lossless.dng' },
  { dir: adobe, name: '5D3-adobe-uncompressed.dng' },
  { dir: adobe, name: '5D3-adobe-lossless-rgb.dng' },
  { dir: adobe, name: '5D3-adobe-uncompressed-rgb.dng' },
  { dir: adobe, name: '5D3-adobe-lossy.dng', isMinusTwo: true },
  { dir: adobe, name: '5D3-adobe-lossy-rgb.dng' },
  { dir: proraw, name: 'sample_dng_00.dng' },
  { dir: proraw, name: 'sample_dng_01.dng' },
  { dir: camera, name: 'Leica-Q2.dng' },
  { dir: camera, name: 'Leica-M10-R-compressed.dng' },
  { dir: camera, name: 'Leica-M-Typ240-compressed.dng' },
  { dir: camera, name: 'Leica-M9-8bit-compressed.dng' },
  { dir: raf, name: 'DSCF8078.RAF' },
  { dir: raf, name: 'DSCF6952.RAF' },
];

/** Profiles a file can open with, rendered each: the camera's own look and Standard where both are offered. */
const OPENING_LOOKS = ['Camera', 'Standard'];

for (const sample of SAMPLES) {
  test(sample.name, async ({ page }) => {
    const path = sample.dir ? join(sample.dir, sample.name) : '';
    test.skip(!sample.dir || !existsSync(path), `needs ${sample.name} in its sample directory`);
    mkdirSync(outDir, { recursive: true });
    const stem = sample.name.replace(/\.[^.]+$/, '');
    // The working image is held: the pictures are of it, until Full asks for the full size at the end.
    await page.goto(`/edit-harness.html?${HOLD_WORKING_IMAGE}`);
    await expect(page.getByTestId('harness-file')).toBeAttached();
    await page.getByTestId('harness-file').setInputFiles(path);
    if (sample.isRefused) {
      await expect(page.getByRole('alert')).toContainText('This photo could not be opened', { timeout: 120_000 });
      await page.screenshot({ path: join(outDir, `${stem}-edit-view.png`) });
      return;
    }
    await expect(page.getByTestId('edit-view')).toHaveAttribute('data-status', 'ready', { timeout: 5 * 60_000 });
    // The first preview: the default recipe has rendered and settled.
    await waitForPreview(page, 0, 3 * 60_000);
    await settledPreview(page, 0);
    await page.mouse.move(0, 0);
    await page.getByTestId('edit-canvas').screenshot({ path: join(outDir, `${stem}-picture.png`) });
    await page.screenshot({ path: join(outDir, `${stem}-edit-view.png`) });
    // The profile and the white balance are the Edit panel's Color group.
    await openTool(page, 'White balance');
    const profile = page.getByRole('combobox', { name: 'Profile' });
    const profiles = await profile.locator('option').allTextContents();
    const modes = await page.getByLabel('White balance mode').locator('option').allTextContents();
    const temperature = await page.getByLabel('Temperature value').inputValue();
    writeFileSync(
      join(outDir, `${stem}-menus.txt`),
      [`Profile: ${profiles.join(' · ')} (shown: ${await profile.locator('option:checked').textContent()})`, `White balance: ${modes.join(' · ')}`, `Temperature: ${temperature}`, ''].join('\n'),
    );
    if (OPENING_LOOKS.every((look) => profiles.includes(look))) {
      for (const look of [...OPENING_LOOKS].reverse()) {
        const from = await page.evaluate(() => window.__photosHarness?.previews.length ?? 0);
        await profile.selectOption({ label: look });
        await waitForPreview(page, from, 3 * 60_000);
        await settledPreview(page, from);
        await page.mouse.move(0, 0);
        await page.getByTestId('edit-canvas').screenshot({ path: join(outDir, `${stem}-${look.toLowerCase()}-picture.png`) });
      }
    }
    if (sample.isMinusTwo) {
      const exposure = page.getByLabel('Exposure value');
      for (const value of ['-2', '0']) {
        const from = await page.evaluate(() => window.__photosHarness?.previews.length ?? 0);
        await exposure.fill(value);
        await exposure.press('Enter');
        await waitForPreview(page, from, 3 * 60_000);
        await settledPreview(page, from);
        if (value === '-2') {
          await page.mouse.move(0, 0);
          await page.getByTestId('edit-canvas').screenshot({ path: join(outDir, `${stem}-minus2-picture.png`) });
        }
      }
    }
    // Full: the full-size picture, at 100 % on its middle.
    await page.getByRole('button', { name: 'Full', exact: true }).click();
    await expect(page.getByTestId('zoom-readout')).toHaveValue('100%');
    await expect(page.getByTestId('loading-badge')).toHaveCount(0, { timeout: 5 * 60_000 });
    await page.waitForTimeout(1500);
    await page.mouse.move(0, 0);
    await page.getByTestId('edit-canvas').screenshot({ path: join(outDir, `${stem}-full-centre.png`) });
  });
}
